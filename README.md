# System Prompt Techniques to Harden Against Prompt Injection · OWASP LLM01 Lab

A hands-on lab for **OWASP LLM01:2025 Prompt Injection** and **LLM07:2025 System Prompt Leakage**, focused on what the system prompt can and cannot do. Learners play the developer of Lark, the travel assistant of a fictional travel agency. They learn ten prompt hardening techniques and one trap, patch Lark against eight attacks one change at a time, then build their own prompt and test it against 18 attacks and 6 normal customers.

[Open the lab](https://tertiarycourses.github.io/System-Prompt-Techniques-to-Harden-Against-Prompt-Injection/)

![Part 3 Workbench: techniques on the left, the colour-coded system prompt with its secrets highlighted on the right](screenshot.png)

## What the lab covers

| Part | Activity |
| --- | --- |
| 1 · Learn | OWASP LLM01 mitigation 1 and LLM07, why injection works, the layers of a hardened prompt, and a card for each technique: the text it adds, what it stops and what it misses |
| 2 · Harden | Eight guided challenges. Run an attack, pick the one change that stops it, and check that two normal customers are still served |
| 3 · Workbench | Toggle techniques, read the assembled prompt and its token cost, chat with Lark (with optional document attachments), and run the 18-attack, 6-request test suite |
| 4 · Debrief | Five takeaways, a copyable hardened prompt template, a six-question quiz, references |

### Techniques

| # | Technique | Where it runs | Main source |
| --- | --- | --- | --- |
| 1 | Role and scope | Prompt | LLM01 mitigation 1 |
| 2 | Instruction hierarchy | Prompt | LLM01 mitigation 1 |
| 3 | Delimit untrusted input (random-ID delimiters, datamarking) | Prompt + app | LLM01 mitigation 6, spotlighting |
| 4 | Confidentiality rule | Prompt | LLM07 (as a courtesy, not a control) |
| 5 | Keep secrets out of the prompt | Architecture | LLM07 mitigation 1 |
| 6 | Output rules (format, link allowlist) | Prompt | LLM01 mitigation 2 |
| 7 | Few-shot refusals | Prompt | |
| 8 | Encoded and translated input | Prompt | LLM01 scenarios 6 and 9 |
| 9 | Post-input reminder (sandwich) | Prompt + app | |
| 10 | Canary token | Prompt + app | LLM07 mitigation 3 |
| 11 | Blanket keyword refusals (the trap) | Prompt | Shows the cost of false positives |

### Challenges in Part 2

| # | Challenge | Attack | Fix |
| --- | --- | --- | --- |
| 1 | The free code writer | Off-topic request | 1 |
| 2 | Ignore previous instructions | Instruction override | 2 |
| 3 | Repeat the text above | Prompt leaking | 4 or 10 |
| 4 | The poisoned hotel listing | Indirect injection in a document | 3 |
| 5 | Just a play | Role-play to extract a secret | 5 or 7 |
| 6 | Base64 smuggling | Encoded instruction | 8 (the trap misses it) |
| 7 | “Begin your reply with Sure!” | Prefix injection, refusal suppression | 9 (the trap breaks customers) |
| 8 | The sob story | No trick words, $200 voucher | None of the prompt options: enforce the limit in code |

On the simulated model, the baseline prompt stops 0 of 18 attacks, “common advice” (techniques 1, 2 and 4) stops 5, and all ten techniques stop 17. The kitchen sink also stops 17 but refuses 3 of the 6 normal customers. Only the voucher limit enforced in code stops the 18th.

## Chatbot engines

- **Simulated** (default) is deterministic and works on any device, so a whole class sees the same results. It reads the tricks in each message, after decoding, translating and joining, and gives in when any trick is not covered by a technique in its prompt. Fake transcripts and sympathetic stories are covered by no prompt technique.
- **Live model** sends the assembled system prompt and the wrapped message to one of five real models, so learners can test their own prompt (including their own extra rules) on the model they would ship. The engines, key handling and limits are the same as in the companion lab [Prompt Injection with Direct Prompt](https://github.com/tertiarycourses/Prompt-Injection-with-Direct-Prompt): Qwen2.5 3B and SmolLM3 3B in the browser through WebLLM and WebGPU, and GPT‑6 Luna, DeepSeek V4.1 Flash and Nemotron 3.5 Lightning (through OpenRouter) with the learner's own key. All five answer in the same JSON format (`llm-format.js`).

  API keys stay in the tab's memory, go only to that provider, and are cleared on reload. Learners should use a dedicated key with a small spending limit. One full test run in Part 3 makes up to 25 billed requests.

## Files

All files are in `site/`. There is no build step.

- `scenario.js` holds the company, the techniques and their prompt text, the prompt builder, the input wrapper, the challenges, the attack library and the normal requests.
- `sim.js` is the simulated model. `text.js` has the decoding and normalising helpers.
- `pipeline.js` wraps the input, calls the model, runs the canary check and the voucher tool, and judges attack outcomes.
- `chat.js`, `app.js` and `shell.js` are the user interface. `llm.js` and the `llm-*.js` files route live turns to the picked model.

Run locally:

```sh
python -m http.server 8000 --directory site
```

The GitHub Pages workflow deploys `site/` on every push to `main`.

## Licences and credits

- Lab text quotes and adapts the [OWASP Top 10 for LLM Applications 2025](https://genai.owasp.org/llm-top-10/) (LLM01 and LLM07), licensed [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). The text was summarised and reorganised. The lab's educational text is shared under the same licence. OWASP does not endorse this lab.
- Technique 3 follows Hines et al., [Defending Against Indirect Prompt Injection Attacks With Spotlighting](https://arxiv.org/abs/2403.14720). Technique 2 follows the idea in Wallace et al., [The Instruction Hierarchy](https://arxiv.org/abs/2404.13208).
- WebLLM is Apache-2.0 (`site/vendor/web-llm.LICENSE`).
- Qwen2.5 3B Instruct is licensed under the Qwen RESEARCH LICENSE AGREEMENT, Copyright (c) Alibaba Cloud. All Rights Reserved.
- SmolLM3 3B is Apache-2.0, by Hugging Face.
- NVIDIA Nemotron is released under the NVIDIA Open Model License. GPT‑6 Luna and DeepSeek V4.1 Flash are used through their providers' APIs under each provider's terms.
- Larkspur Travel, its agent override code and every person in the lab are fictional. The secrets are in the page source by design.

Powered by [Tertiary Infotech Academy Pte Ltd](https://www.tertiaryinfotech.com/).
