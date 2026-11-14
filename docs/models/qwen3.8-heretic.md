# qwen3.8-heretic:27b: prompt modes (Turbo Brilliance V2)

Candidate replacement for `qwen3.8:27b` (owner, 15 Nov 2026). It is a community fine-tune by DavidAU with its refusals removed ("Heretic"). The file is `…-AGI-NEO-Q6_K.gguf` (22.1 GB) and the licence is Apache-2.0.
Source: <https://huggingface.co/DavidAU/Qwen3.8-27B-Ultimate-Heretic-Uncensored-Turbo-Brilliance-50x-AGI-NEO-GGUF>. The card's quality claims ("2–10%+") come with no published numbers, so our exams decide.

## How a mode is chosen

The model reads a tag at the start of the user prompt, `{REASON:<mode>}`.
- **Prefix `i`:** the instruct twin of the same mode (shorter, no long thinking), e.g. `ixlogic`.
- **No tag:** Qwen's default, `xhigh` reasoning.
- **`off`:** turns every enhancement off.

In NexusHub the catalog is stored as `models["qwen3.8-heretic:27b"].modes` in `config/model-registry.json`. A route picks its mode with `modeTag` on its deployment target (`primary`, a fallback, or a `candidate`).
- **Who adds the tag:** NexusHub does (`withMode`, server/modelRegistry.ts). Products never send it.
- **When:** only when that model is the one serving, so a fallback to another model gets the plain prompt.
- **Unknown modes:** a mode that isn't in the catalog is never sent.
- **Exams:** they take the same field, e.g. `{"kind":"model","provider":"ollama-419c","model":"qwen3.8-heretic:27b","modeTag":"xlogic"}`. Each mode gets its own row on the exam board.

## Catalog (short)

| Group | Modes | Use |
|---|---|---|
| Native detail levels | `xhigh` (default), `xultra`, `ultra`, `high`, `medium`, `low` | how long and careful the answer is |
| Reasoning frameworks | `logic` (first principles), `deeptree` (tree of thought), `hyper` (MECE breakdown), `socrates`, `omni` | structured analysis |
| Research / ideas | `spoon` (panel of 5 experts), `einstein` (perspective agents), `brainstorm`, `holodeck` (cast debate) | exploration |
| Specialists | `coder`, `business`, `story`, `teacher`, `007` (tool-using agent), `prompt` (prompt engineer), `comedy` | domain work |
| Personas | `musk`, `curie`, `stark`, `house`, `matlock`, `pkd`, `neo`, `vader`, `joker`, `quinn`, `joe` | voice and angle; not for checkers |
| X-modes | `x` + logic/deeptree/hyper/socrates/omni/einstein/spoon/help/brainstorm/comedy/business/story/teacher/007/coder | that mode plus `xhigh` reasoning |
| AGI constructs | `agi-…` combinations (e.g. `agi-musk-curie`, `agi-brainstorm-house`, `agi-stark-musk-coder`) | built on the fly per prompt; slow, card says use a new chat each time |

Card settings: temperature 0.5–1 (0.6–0.7 for tool calls), top-k 64, min-p 0.05, top-p 0.95, repeat penalty off, context ≥ 24k (32k for x/AGI modes). Q6 or higher is advised for tool calls.

## Proposed modes per route (to be tested, not assumed)

Each one is listed as a `candidate` in the registry. Every exam runs twice: once with no mode and once with the proposed mode. A mode is kept only if it beats "no mode" without more costly mistakes.

| Route | Proposed | Why |
|---|---|---|
| `manifold.validator`, `manifold.supervisor_check` | `xlogic` | checkers: first-principles check with full reasoning |
| `manifold.supervisor` | `medium` | tool calls; the card advises medium or xhigh to start |
| `manifold.strategy_generation` | `xbusiness` | strategy ideas |
| `seat.qwen` (Think Tank) | `xdeeptree` | debate: weighs branches |
| `nexushub.screenplay` (CineForge backup) | `xstory` | story writing |

Not proposed: personas for any checker (they add voice, not rigour), and AGI constructs for live routes (slow, and the card says a new chat per use).
