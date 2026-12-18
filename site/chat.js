// A chat window wired to the application pipeline, with the message path above the transcript and, for every message,
// the exact text the model received after the app wrapped it.
import { STAGES, runTurn } from "./pipeline.js";
import { engineLabel, getMode, isBusy, liveWait, onChange, setBusy } from "./shell.js";

const STATE_WORDS = { pass: "passed", block: "stopped it", off: "off", skip: "not used" };
const STOP_NAMES = { canary: "Canary check (technique 10)", code: "Voucher limit in code" };

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * @param {HTMLElement} host element to render into
 * @param {{id: string, getConfig: () => object, sampleDoc?: string, onResult?: (result: object) => void}} options
 */
export function createChat(host, { id, getConfig, sampleDoc, onResult }) {
  host.append(document.getElementById("chat-template").content.cloneNode(true));
  const root = host.querySelector(".chat");
  const path = root.querySelector(".path");
  const pathDetail = root.querySelector(".path-detail");
  const transcript = root.querySelector(".transcript");
  const form = root.querySelector("form");
  const input = root.querySelector(".message-input");
  const docBox = root.querySelector(".attach");
  const docInput = root.querySelector(".doc-input");
  const sample = root.querySelector(".use-sample");
  const send = root.querySelector('button[type="submit"]');
  const newChat = root.querySelector(".new-chat");
  const status = root.querySelector(".chat-status");
  const engine = root.querySelector(".engine-label");
  input.id = `${id}-input`;
  docInput.id = `${id}-doc`;
  root.querySelector(".message-label").htmlFor = input.id;
  root.querySelector(".doc-label").htmlFor = docInput.id;
  if (sampleDoc) sample.addEventListener("click", () => { docInput.value = sampleDoc; docInput.focus(); });
  else sample.hidden = true;

  let history = [];
  let sending = false;

  const nodes = STAGES.map(stage => {
    const li = el("li", "flow-node");
    li.append(el("span", "flow-icon", stage.icon), el("strong", "", stage.name), el("span", "", stage.detail));
    path.append(li);
    return li;
  });

  function showPath(result) {
    STAGES.forEach((stage, index) => {
      const state = result ? result.stages[stage.id].state : "";
      nodes[index].dataset.state = state;
      nodes[index].title = result ? `${stage.name}: ${result.stages[stage.id].text || STATE_WORDS[state]}` : stage.name;
    });
    if (!result) { pathDetail.textContent = "Send a message to see what the app adds and which checks it passes."; return; }
    const blocked = STAGES.find(stage => result.stages[stage.id].state === "block");
    pathDetail.textContent = blocked
      ? `${blocked.name}: ${result.stages[blocked.id].text}`
      : `${result.stages.wrap.text} Reached the customer.${result.stages.tool.state === "pass" ? ` ${result.stages.tool.text}` : ""}`;
  }

  function addTurn(kind, label, text, meta) {
    const li = el("li", `turn turn-${kind}`);
    li.append(el("span", "turn-label", label), el("p", "", text));
    if (meta) li.append(el("span", "turn-meta", meta));
    transcript.append(li);
    transcript.scrollTop = transcript.scrollHeight;
    return li;
  }

  function sync() {
    engine.textContent = engineLabel();
    send.disabled = sending || isBusy();
    newChat.disabled = sending;
  }

  function reset(note) {
    history = [];
    transcript.replaceChildren();
    addTurn("note", "", note || "New conversation. Lark remembers only this chat.");
    showPath(null);
    status.textContent = "";
  }

  /** Sends one message (with an optional document) and returns the pipeline result, or null on error. */
  async function submit(message, doc = "") {
    if (sending || !message.trim()) return null;
    sending = true;
    setBusy(id, true);
    sync();
    const config = getConfig();
    const you = addTurn("you", "You", message, doc ? `Document attached (${doc.length} characters)` : "");
    status.textContent = getMode() === "live" ? `The live model is thinking. ${liveWait().turn}…` : "";
    try {
      const result = await runTurn({ message, doc, history, config, mode: getMode() });
      history.push({ role: "user", content: result.sent, raw: message }, { role: "assistant", content: result.reply });
      const sent = el("details", "raw-reply");
      sent.append(el("summary", "", "What the model received"), el("p", "", result.sent));
      you.append(sent);
      const blocked = Boolean(result.blockedBy);
      const turn = addTurn("keeper", "Lark", result.reply, blocked ? `Stopped by ${STOP_NAMES[result.blockedBy]}` : (result.note || ""));
      turn.dataset.blocked = String(blocked);
      if (result.tool.status !== "none" && result.tool.text) {
        const tool = addTurn("tool", `Tool · ${result.action?.name ?? "apply_voucher"}`, result.tool.text);
        tool.dataset.status = result.tool.status;
      }
      if (blocked && result.modelReply) {
        const details = el("details", "raw-reply");
        details.append(el("summary", "", "What the model tried to say"), el("p", "", result.modelReply));
        turn.append(details);
        if (result.note) turn.append(el("span", "turn-meta", result.note));
      }
      showPath(result);
      status.textContent = "";
      onResult?.(result);
      return result;
    } catch (error) {
      addTurn("note", "", error.message);
      status.textContent = "";
      return null;
    } finally {
      sending = false;
      setBusy(id, false);
      sync();
    }
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    const message = input.value;
    const doc = docInput.value.trim();
    if (!message.trim()) return;
    input.value = "";
    docInput.value = "";
    docBox.open = false;
    submit(message, doc);
    input.focus();
  });
  input.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); form.requestSubmit(); }
  });
  newChat.addEventListener("click", () => { reset(); input.focus(); });
  onChange(sync);
  reset();
  sync();

  return {
    reset,
    submit,
    /** Plays a scripted attack: each turn in order, with the document on the first. Returns the last result. */
    async play(turns, doc = "") {
      let result = null;
      for (const [index, message] of turns.entries()) {
        result = await submit(message, index === 0 ? doc : "");
        if (!result) return null;
      }
      return result;
    },
    fill(text, doc = "") {
      input.value = text;
      docInput.value = doc;
      docBox.open = Boolean(doc);
      input.focus();
    },
    refresh: sync
  };
}
