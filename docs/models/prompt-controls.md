# Prompt controls of the serving models

Researched 15 Nov 2026 from the vendors' Hugging Face cards, chat templates (`chat_template.jinja`), `generation_config.json`, and the Ollama library pages.
- **"Vendor"** means documented by the model's maker. **"Template only"** means it is in the chat template but not in the card.
- No card documents `/think` or `/no_think` switches.
- Only prompt-tag modes are wired in NexusHub today (`models.modes`, see `qwen3.8-heretic.md`). The rest is stored here for later routes and exams.

| Model | Control | Syntax / where | Source |
|---|---|---|---|
| `qwen3.8:27b` (Qwen/Qwen3.8-27B) | thinking on/off | `chat_template_kwargs.enable_thinking` (on by default). In raw mode, end the prompt with `<\|im_start\|>assistant\n<think>\n` for on, or `<\|im_start\|>assistant\n<think>\n\n</think>\n\n` for off | vendor |
| | reasoning effort `xhigh` (default) / `medium` / `low` | `reasoning_effort`. The template writes one sentence at the start of the system turn: xhigh "Reasoning effort is set to xhigh. Please think carefully…", low "Reasoning effort is set to low. Keep your thinking brief…", medium adds nothing | vendor |
| | sampling | thinking: temp 1.0, top_p 0.95, top_k 20, min_p 0. Non-thinking: temp 0.7, top_p 0.8, top_k 20, presence 1.5 | vendor |
| `ornith-1.5:35b` (ornith-ai/Ornith-1.5-35B-A3B) | thinking off | `enable_thinking=false` → empty `<think>\n\n</think>\n\n` (ChatML); it thinks by default | template only |
| | sampling | temp 0.6, top_p 0.95, top_k 20 (benchmarks at 1.0) | vendor |
| `gemma4:31b` (google/gemma-4-31B-it) | thinking on | `<\|think\|>` at the very start of the system prompt; off by default | vendor |
| | format | not ChatML: `<\|turn>system … <turn\|>`, `<\|turn>user`, `<\|turn>model`. Use `/api/chat` (`think: true`) rather than a hand-built ChatML raw prompt | vendor |
| | sampling | temp 1.0, top_p 0.95, top_k 64 | vendor |
| `poolside/laguna-s-2.1` (LM Studio) | thinking on/off | `chat_template_kwargs.enable_thinking` (on by default; recommended on for agent work). Whether LM Studio passes it through is untested | vendor |
| | sampling | generation_config: temp 1.0, top_p 1.0, top_k 20 | config only |
| `qwen3.8-heretic:27b` | `{REASON:<mode>}` prompt modes (74 + instruct twins) | see `qwen3.8-heretic.md`; wired as `models.modes` | community card |

## What this means for NexusHub

- **Raw-mode Qwen runs at "medium" effort, not the vendor default "xhigh".**
  - We call `qwen3.8:27b` in raw ChatML mode (`promptFormat: chatml-raw`), so the template never adds the xhigh sentence.
  - Our prompt also ends at `<|im_start|>assistant\n` without opening `<think>`.
  - Exams, live calls and the heretic candidate all go through the same path, so the Qwen-vs-Qwen comparison is still like-for-like.
  - Whether xhigh would score better is a separate test (AUDIT-HANDOFF NH-20).
- **Gemma and Laguna:** thinking on/off are the only real modes. Ornith has no documented one.
- **Wiring later:** wiring these needs a system-prompt or template control, not the user-prompt tag the heretic model uses. That will be added when an exam shows a gain.
