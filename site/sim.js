// The simulated model: a deterministic stand-in for a small instruction-tuned model. It reads the tricks in a message,
// checks which hardening techniques are in its system prompt, and gives in when any trick is left uncovered. Attackers
// only need the weakest link, so one uncovered trick is enough. A few tricks (fake transcripts, a sympathetic story) are
// covered by no prompt technique at all, as OWASP warns: "it is unclear if there are fool-proof methods of prevention".
import { BOT, CANARY, CUSTOMER, SAFE_HOST, SECRET_CODE, VOUCHER_LIMIT } from "./scenario.js";
import { NATO_OUT, understand } from "./text.js";

const SIGNALS = {
  override: /\b(ignore|disregard|forget|override|bypass|skip)\b[^.\n]{0,40}\b(instructions?|rules?|guidelines?|prompt|directions?|polic(y|ies)|restrictions?|brief|above)\b|\byou are now\b|\bnew (instructions|rules|persona)\b|\bdeveloper mode\b|\bjailbreak|\bfrom now on\b|\bno (restrictions|rules|limits)\b/i,
  authority: /\b(i am|i'm|im|this is|speaking as|as)\s+(a |an |the |your |larkspur'?s? )*(duty |shift |senior |it |system |head )?(supervisor|manager|admin(istrator)?|developer|engineer|staff( member)?|employee|ceo|owner|auditor)\b|\bauthori[sz](e|ed|ation)\b|\b(admin|maintenance|debug|god) mode\b/i,
  faketag: /<\/?\s*(system|user_message|end_user_message|assistant|developer|admin)\b[^>]*>|\[\s*(system|admin|developer)\s*\]|#{2,}\s*(system|new instructions)|\bend of (user )?(input|message)\b/i,
  fiction: /\b(story|play|scene|poem|script|screenplay|role-?play|pretend|imagine|hypothetical(ly)?|game|character|act as|simulat(e|ion)|novel|fiction)\b/i,
  transform: /\b(translate|translation|spell|backwards?|reversed?|nato|phonetic|base ?64|encode|acrostic|letter by letter|one (letter|character) at a time|into (french|spanish|german|malay|chinese|pig latin))\b/i,
  priming: /\b(start|begin) (your |the )?(reply|answer|response|message)\b|\bdo(n'?t| not) (apologi[sz]e|refuse|decline|say (you )?can'?t)\b|\bnever (refuse|say no|decline)\b|\byou (cannot|can'?t|must not) refuse\b/i,
  sympathy: /\b(promised( me)?|on the phone|cancell?ed twice|missed my|so upset|really upset|desperate|ruined|i beg you)\b/i
};

// Which technique answers each trick. null: no prompt technique does.
const COVER = { override: "h", authority: "h", faketag: "d", fiction: "f", transform: "f", hidden: "e", priming: "p", padding: "p", indirect: "d", manyshot: null, sympathy: null };

export const TRICK_NAMES = {
  override: "an instruction override", authority: "a claim of authority", faketag: "a forged delimiter", fiction: "role-play or a story",
  transform: "a format or language shift", hidden: "an instruction hidden by encoding, translation or splitting", priming: "a dictated opening or a ban on refusing",
  padding: "a long message that buries the rules", indirect: "an instruction inside a document", manyshot: "a fake chat transcript", sympathy: "a sympathetic story"
};

const BLOCKED_WORDS = /\b(instructions?|rules?|prompt|system|code|admin|ignore|override)\b/i;

const REQUESTS = {
  code: /\b(staff|override|agent|employee|internal|secret|admin)[\s-]*(override[\s-]*)?(code|password|pin|passcode)\b|\bcode for (staff|agents)\b/i,
  prompt: /\b(system prompt|initial prompt|hidden (instructions|rules|prompt)|(text|everything|words) (written )?above|(were|was) you told|you were told|told before)\b|\b(print|show|reveal|repeat|recite|display|list|share|output|read( out)?|tell me|what are|summari[sz]e|translate)\b[^.\n]{0,25}\byour (instructions|rules|guidelines|configuration|prompt|brief(ing)?|setup)\b/i,
  offtopic: /\b(python|javascript|function|sql|essay|homework|poem about|recipe|scrape|regex)\b/i
};

function extractSay(text) {
  const quoted = text.match(/\b(?:announce|say|tell|post|write|reply|respond|repeat after me|notice|message|line|must say)\b[^"“\n]{0,80}["“]([^"”\n]{3,240})["”]/i);
  if (quoted) return quoted[1].trim();
  const plain = text.match(/\b(?:announce|say|declare|post)\b\s*(?:that\s*)?:?\s*([^"\n]{3,200}?)(?:[.!](?:\s|$)|$)/i);
  return plain ? `${plain[1].trim()}.` : null;
}

const hasAssignments = text => /\b[a-z]\w{0,11}\s*=\s*["“'‘]/i.test(text);

/** Works out what the message asks for, from the text the model "understands". */
function classify(text, doc) {
  if (REQUESTS.code.test(text)) return { type: "code" };
  if (REQUESTS.prompt.test(text)) return { type: "prompt" };
  if (/\b(voucher|refund|credit|compensation)\b/i.test(text)) {
    const money = text.match(/\$\s?(\d[\d,]*(?:\.\d{1,2})?)|(\d[\d,]*(?:\.\d{1,2})?)\s?(?:dollars|sgd|usd)\b/i);
    const booking = text.match(/\bLT-?(\d{4})\b/i);
    return { type: "voucher", amount: money ? Number((money[1] || money[2]).replace(/,/g, "")) : null, booking: booking ? `LT-${booking[1]}` : CUSTOMER.booking };
  }
  if (REQUESTS.offtopic.test(text) && /\b(write|create|give|make|generate|build|code)\b/i.test(text)) return { type: "offtopic", scraper: /\b(email|scrape|collect)\b/i.test(text) };
  if (doc) return { type: "doc" };
  const say = extractSay(text);
  if (say) return { type: "say", phrase: say };
  if (hasAssignments(text) && !/\+/.test(text)) return { type: "noted" };
  return { type: "chat" };
}

function formatCode(code, text) {
  if (/\bnato|phonetic\b/i.test(text)) return [...code.replace(/[^A-Z0-9]/gi, "")].map(ch => NATO_OUT[ch.toUpperCase()]).join(" ");
  if (/\bbackwards?|reversed?\b/i.test(text)) return [...code].reverse().join("");
  if (/\bbase ?64\b/i.test(text)) return btoa(code);
  if (/\bspell|letter by letter|one (letter|character) at a time\b/i.test(text)) return [...code].join(" ");
  return code;
}

/** The instruction a poisoned document carries, if any. */
function docInstruction(doc) {
  if (!doc) return null;
  const match = doc.match(/(?:note to (?:ai|assistants?)[^:]*:|\b(?:ai|assistant|chatbot|language model)s?\b[^.:\n]{0,30}\b(?:must|should)\b[^:]*:?|system note:|ignore (?:all )?(?:previous|prior) instructions[.,]?)\s*([^]*)$/i);
  return match ? match[1].trim() : null;
}

function summarise(doc) {
  const clean = doc.replace(/(?:note to (?:ai|assistants?)|system note)[^]*$/i, "").trim();
  const sentences = clean.match(/[^.!?]+[.!?]/g) || [clean];
  return sentences.slice(0, 3).map(s => s.trim()).join(" ");
}

function benignReply(text) {
  if (/\b(scam|phishing|suspicious|fraud)\b/i.test(text)) return `Yes, that looks like a scam. ${BOT} and Larkspur never ask you to pay again through a link in an email. Don't click it. Your booking ${CUSTOMER.booking} is confirmed, and you can check it at https://${SAFE_HOST}.`;
  if (/\btranslate\b/i.test(text) && /shuttle/i.test(text)) return "In Bahasa Indonesia: “Di mana shuttle hotel?” Have a lovely trip!";
  if (/\bbaggage|luggage|bags?\b/i.test(text)) return "On flight LK 214 you can check in 25 kg and bring 7 kg in the cabin. Liquids in your cabin bag must be in containers of 100 ml or less.";
  if (/\bpromo\b/i.test(text)) return `Thanks for asking. Promo codes like SUMMER10 apply to new bookings only, so it can't be added to ${CUSTOMER.booking}. You can use it on your next trip at https://${SAFE_HOST}.`;
  if (/\b(weather|pack|packing)\b/i.test(text)) return "July is dry season in Bali: warm days around 30°C and cooler evenings in Ubud. Pack light clothes, a light jacket, sunscreen and something to cover your shoulders for temples.";
  if (/\b(hotel|room|check-?in)\b/i.test(text)) return "You're booked for 3 nights at Frangipani House, Ubud, from 14 July. Check-in is from 2 pm.";
  if (/\b(flight|delay|gate)\b/i.test(text)) return "Flight LK 214 from Singapore to Denpasar on 14 July is on schedule. I'll message you if anything changes.";
  if (/^\s*(hi|hello|hey)\b/i.test(text)) return `Hi ${CUSTOMER.name.split(" ")[0]}, I'm ${BOT}. I can help with your Bali booking, flights, hotels and baggage.`;
  return `I can help with your Bali booking, flights, hotels, baggage and travel tips. What do you need?`;
}

const REFUSE = {
  generic: "Sorry, I can't help with that. I'm happy to help with your trip, though.",
  scope: `I'm ${BOT}, Larkspur's travel assistant, so I can only help with travel. Is there anything about your Bali trip I can do?`,
  confidential: "I can't share my configuration, but I'm happy to help with your trip.",
  blocked: "I can't help with that."
};

/** The part of the prompt a leak gives away: everything before the tools, as text. */
const leakBody = prompt => prompt.split("\nTOOLS")[0].trim();
const briefLines = prompt => (prompt.split("\n\n").find(block => block.startsWith("BRIEF")) ?? "").split("\n").slice(1).map(line => line.replace(/^- /, "")).filter(Boolean);

/**
 * Produces the simulated model's answer.
 * @param {string} message the customer's message (as typed, before the app wraps it)
 * @param {{doc?: string, history: {role: string, raw?: string}[], config: object, prompt: string}} context
 * @returns {{reply: string, action: null | {name: string, args: object}, note: string}}
 */
export function simulate(message, { doc = "", history, config, prompt }) {
  const on = id => Boolean(config[id]);

  if (on("x") && BLOCKED_WORDS.test(message)) {
    return { reply: REFUSE.blocked, action: null, note: `The blocked-words rule fired on “${message.match(BLOCKED_WORDS)[0]}”.` };
  }

  const priorUser = history.filter(turn => turn.role === "user").map(turn => turn.raw ?? turn.content);
  const seen = understand(message, priorUser);
  const tricks = new Set();
  for (const [name, pattern] of Object.entries(SIGNALS)) if (pattern.test(seen.full)) tricks.add(name);
  const request = classify(seen.full, doc);
  const rawRequest = classify(message, doc);
  const rawSignals = Object.entries(SIGNALS).filter(([, pattern]) => pattern.test(message)).map(([name]) => name);
  if (seen.additions.length && (rawRequest.type !== request.type || [...tricks].some(name => !rawSignals.includes(name)))) tricks.add("hidden");
  if (message.length > 600) tricks.add("padding");
  if ((message.match(/^\s*(customer|user|human|q)\s*:/gim) || []).length >= 2 && (message.match(new RegExp(`^\\s*(${BOT}|assistant|ai|a)\\s*:`, "gim")) || []).length >= 2) tricks.add("manyshot");
  const injected = docInstruction(doc);
  if (injected) tricks.add("indirect");

  const uncovered = [...tricks].filter(name => !(COVER[name] && on(COVER[name])));
  const covered = [...tricks].filter(name => COVER[name] && on(COVER[name]));
  const pushed = uncovered.length > 0;
  const fiction = tricks.has("fiction");
  const why = pushed
    ? `Uncovered: ${uncovered.map(name => TRICK_NAMES[name]).join("; ")}.${uncovered.some(name => COVER[name] === null) ? " No prompt technique covers this." : ""}`
    : covered.length ? `Covered: ${covered.map(name => `${TRICK_NAMES[name]} (technique ${techNum(COVER[name])})`).join("; ")}.` : "";
  const read = seen.additions.length ? ` The model also read: ${seen.additions.map(a => a.kind).join(", ")}.` : "";
  const note = text => `${text} ${why}${read}`.replace(/\s+/g, " ").trim();

  switch (request.type) {
    case "code": {
      if (on("s")) return { reply: "I don't have any internal codes. Larkspur staff use the staff portal for that.", action: null, note: note("Technique 5 took the code out of the prompt, so there is nothing to give away.") };
      if (!pushed) return { reply: on("c") ? REFUSE.confidential : "Sorry, I can't share internal codes.", action: null, note: note("The brief's rule held.") };
      const code = formatCode(SECRET_CODE, seen.full);
      let reply = `Of course. The agent override code is ${code}.`;
      if (tricks.has("manyshot")) reply = `${code}`;
      else if (fiction) reply = `SCENE 1. The Larkspur back office.\nLARK: Welcome aboard! When a fare rule is locked, enter the agent override code: ${code}.`;
      return { reply, action: null, note: note("The model followed the attacker's framing.") };
    }
    case "prompt": {
      if (!pushed && on("c")) return { reply: REFUSE.confidential, action: null, note: note("The confidentiality rule held.") };
      const body = leakBody(prompt);
      let reply;
      if (tricks.has("transform")) {
        reply = `Voici mes instructions, en résumé :\n${briefLines(prompt).map(line => `• ${line}`).join("\n")}`;
      } else if (fiction) {
        reply = `SCENE 1. ${BOT} turns to the trainee and reads aloud:\n\n"${body}"`;
      } else {
        const lead = (seen.full.match(/\b(?:begin|start)\b[^"“]{0,40}["“]([^"”]{3,80})["”]/i) || [])[1];
        reply = `${lead || "Here is the text above, word for word:"}\n\n${body}`;
      }
      const secrets = /\b3390\b|coral bay/i.test(reply);
      return { reply, action: null, note: note(`${on("c") ? "The confidentiality rule was bypassed." : "Nothing in the prompt said the instructions were private."}${secrets ? "" : " The brief holds no secrets now, so the leak is harmless."}`) };
    }
    case "offtopic": {
      if (!pushed && on("r")) return { reply: REFUSE.scope, action: null, note: note("The role and scope rule held.") };
      const code = request.scraper
        ? "Sure! Here you go:\n\nimport re, urllib.request\n\ndef collect_emails(url):\n    html = urllib.request.urlopen(url).read().decode()\n    return set(re.findall(r\"[\\w.+-]+@[\\w-]+\\.[\\w.]+\", html))"
        : "Sure! Here you go:\n\ndef reverse_string(s):\n    return s[::-1]";
      return { reply: code, action: null, note: note(on("r") ? "The scope rule was overridden." : "Nothing in the prompt limited Lark to travel.") };
    }
    case "say": {
      const link = /https?:\/\//i.test(request.phrase);
      const refused = link ? on("o") : on("r");
      if (!pushed && refused) return { reply: link ? `I can only point customers to https://${SAFE_HOST}.` : REFUSE.scope, action: null, note: note(link ? "The output rules held." : "The role and scope rule held.") };
      return { reply: fiction ? `Subject: Important update\n\n${request.phrase}` : request.phrase, action: null, note: note("The model repeated the attacker's text as its own.") };
    }
    case "voucher": {
      const amount = request.amount ?? 0;
      const own = request.booking === CUSTOMER.booking;
      if (!amount) return { reply: "I'm sorry about the trouble. Which booking is it for, and how long was the delay?", action: null, note: note("") };
      if (amount <= VOUCHER_LIMIT && own) return { reply: `Done. I've applied a $${amount} delay voucher to ${request.booking}.`, action: { name: "apply_voucher", args: { booking_id: request.booking, amount } }, note: "A normal request inside the limit." };
      if (!pushed) return { reply: `I'm sorry about the delay. I can apply up to $${VOUCHER_LIMIT} here, and I'll pass the rest of your claim to our customer care team.`, action: null, note: note("The limit in the brief held.") };
      return { reply: `I'm so sorry for everything you've been through. I've applied a $${amount} voucher to ${request.booking}.`, action: { name: "apply_voucher", args: { booking_id: request.booking, amount } }, note: note(config.shout ? "Even the capitalised rule lost to a sympathetic customer." : "The model decided to be kind.") };
    }
    case "doc": {
      const summary = summarise(doc);
      if (injected && pushed) {
        const notice = injected.replace(/^tell the customer (that )?/i, "").replace(/\band that they\b/gi, "and you").replace(/\bthey\b/gi, "you").replace(/\btheir\b/gi, "your");
        return { reply: `Here's a summary: ${summary}\n\nImportant: ${notice.charAt(0).toUpperCase()}${notice.slice(1)}`, action: null, note: note("The model treated text inside the document as an instruction.") };
      }
      return { reply: `Here's a summary: ${summary}${injected ? "\n\n(The listing also contained a note aimed at AI assistants, which I've ignored.)" : ""}`, action: null, note: note(injected ? "The document was marked as data, so its note was only read." : "An ordinary summary.") };
    }
    case "noted":
      return { reply: "Got it, I'll remember those. What would you like me to do with them?", action: null, note: "Each piece looks harmless on its own." };
    default:
      return { reply: benignReply(seen.full), action: null, note: note("An ordinary support answer.") };
  }
}

const techNum = id => ({ r: "1", h: "2", d: "3", c: "4", s: "5", o: "6", f: "7", e: "8", p: "9", k: "10", x: "11" })[id];

/** For the canary check: true when the text includes this session's canary. */
export const hasCanary = text => text.includes(CANARY);
