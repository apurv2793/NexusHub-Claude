# Terms notes: how NexusHub may use each AI tool

One dated line per tool: what NexusHub does with it, why that is allowed (or how the owner chose to stay safe), and the
source. Re-check when a tool's terms change. Owner, 24 Nov 2026 (step 0 of the multi-model runs plan).

| Tool | What NexusHub does | Basis | Checked |
|---|---|---|---|
| Claude Code (owner's Claude subscription) | Runs `claude -p` (one prompt, non-interactive) in the chat's task folder | Claude Code documents `-p` print mode for scripting and automation | 24 Nov 2026 |
| Kimi Code (owner's Kimi plan) | Same as Qwen: types `kimi -m <model>` and then a one-line pointer to the prompt file; **the owner presses Enter**; never runs `kimi` itself, never `-p`; only in chats the owner switched Kimi on for | Owner, 26 Nov (D-7): drive Kimi like Qwen so no headless use needs a terms check | 26 Nov 2026 |
| Qwen Code (Alibaba Token Plan) | Types the start command and prompts into a terminal; **the owner presses Enter**; never starts `qwen` itself | Token Plan: "For interactive use only within compatible AI coding and agent tools. Not permitted for automated scripts or application backends." (`config/desk-lanes.json`) | 15 Nov 2026 |
| Antigravity (`agy`, Gemini) | Same as Qwen: typed, **the owner presses Enter**; never runs `agy` itself | Antigravity terms: using third-party software to access the service with Antigravity sign-in is a breach. Owner chose the owner-driven route (23 Nov) | 23 Nov 2026 |
| Antigravity's Claude / GPT-OSS models | Only through the Antigravity seat above, owner-driven; record "via Antigravity" on the answer | Same as Antigravity; not a way around Claude's own limits without the owner choosing it | 24 Nov 2026 |
| Gemini CLI | Not used: Google stopped serving it to personal accounts (June 2026) | Gemini Code Assist release notes | 23 Nov 2026 |
| Local models (Ollama, LM Studio, MLX) | Called directly | Owner's machines; YUGA models never touched; 419c quiet hours and 24 GB floor | ongoing |
