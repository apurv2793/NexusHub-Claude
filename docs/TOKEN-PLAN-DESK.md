# Token Plan desk

**What it is.** A page in Studio (**Token Plan desk**, `/studio/token-plan`) where you line up jobs for your
Alibaba Model Studio **Token Plan** and collect the answers. NexusHub gets each job ready; **you** run it by hand in
Qwen Code; NexusHub picks up the answer file and keeps track.

## The rule it is built around

The Token Plan (Standard, 25,000 credits a month) says: *"For interactive use only within compatible AI coding and
agent tools. Not permitted for automated scripts or application backends."*

NexusHub is an application backend, so it **never** uses the Token Plan itself:

- it has no key, provider or route for the Token Plan and never calls an Alibaba address for it;
- it never opens `~/.qwen/settings.json` (where your key lives) or any other Qwen Code settings or key file;
- it never starts `qwen`, in the background or otherwise, and never uses `qwen -p` (the non-interactive mode);
- there is no "run all" button: each task is one job, started by you, in your own terminal.

All NexusHub does is (1) **prepare** a task, (2) **hand it to you**, (3) **collect** the `RESULT.md` your Qwen Code
session writes. `tests/token-plan-desk.test.ts` checks the code for these rules on every test run.

## How you use it

1. **New task.** Give it a title, say what Qwen Code should do, pick a suggested model, and add files if you like
   (upload them, or give full paths of files on this Mac; settings and key folders such as `~/.qwen` are refused).
   NexusHub makes a folder `data/token-plan/<task id>/` with a `TASK.md` (your request plus "save your final answer
   to RESULT.md in this folder") and copies of your files.
2. **Copy command.** Paste it into Terminal. It looks like this (the folder is in quotes because the path has a
   space in it):

   ```bash
   cd '/Users/apurv2793/Claude only/NexusHub/data/token-plan/tp-…' && qwen -m token-plan/qwen3.8-max -i "$(cat TASK.md)"
   ```

   `-i` opens Qwen Code **interactively** with the task as the first message, so you stay in charge as usual.
   `-m token-plan/<model>` picks the model by your Token Plan provider's id in Qwen Code (`<provider>/<model>`).
   Prefer a Qwen Code window you already have open? **Copy prompt** gives you the whole task text to paste.
3. **I've handed it off.** Optional: tells the desk you started it.
4. **The answer.** When Qwen Code asks to save `RESULT.md`, allow it. The desk notices within 10 seconds and shows
   the answer (the first 256 KB; the full file stays in the folder). A task that is no longer needed can be
   **Abandoned**; its folder is kept.

**Usage panel.** Requests and tokens this month for the Token Plan, counted from Qwen Code's own session files
(`GET /api/v1/usage/qwen-code?days=31`, docs/QWEN-CODE.md). Credits per request depend on the model, so the panel
shows only "25,000 credits / month (Standard)"; the exact credits are in the Token Plan console.

## For NexusHub services

A service that wants a second opinion (for example a debate) can create a task through the admin API; it then waits
for you like any other task:

| Endpoint (admin) | What it does |
|---|---|
| `GET /api/v1/desk/lanes` | Lanes and their models (`config/desk-lanes.json`) |
| `GET /api/v1/desk/tasks?lane=token-plan` | Tasks, newest first, each with `folder`, `taskText` and `command` |
| `POST /api/v1/desk/tasks` | `{ title, prompt, model?, lane?, files?: [{ name, contentBase64 }], filePaths?: [abs path], createdBy?: { kind: "service", name, ref? } }` |
| `GET /api/v1/desk/tasks/:id` | One task |
| `POST /api/v1/desk/tasks/:id/handed-off` | You started it |
| `POST /api/v1/desk/tasks/:id/abandon` | Stop waiting (folder kept) |
| `GET /api/v1/desk/tasks/:id/result` | `RESULT.md` as it is on disk now (404 until it exists) |

Statuses: `ready` → `handed_off` → `done`, or `abandoned`. A `ready` task can go straight to `done` if you forget to
press the button. Listing or opening tasks is what checks for `RESULT.md`; there is no background watcher. Limits:
title 200 characters, prompt 100,000 characters, 10 files (uploads 512 KB each, copied files 5 MB each),
`RESULT.md` stored up to 256 KB. A symlinked `RESULT.md` is ignored.

## Models

The suggested models are a list in `config/desk-lanes.json` (`qwen3.8-max`, `qwen4-max-preview`, `deepseek-v4-pro`,
`glm-5.3`), not in the code. Edit that list when the Token Plan's model line-up changes; no deploy of code is needed,
just a restart. The model is only a suggestion written into the command; you can switch with `/model` inside Qwen Code.

## Later: a Kimi CLI lane

Every task has a `lane` (`token-plan` today). A `kimi-cli` lane is one more entry in `config/desk-lanes.json` with
its own `command` (for example `kimi …`), `modelPrefix`, `models` and `rule`; task folders then go to
`data/kimi-cli/<task id>/`. The same hand-off rule applies: NexusHub prepares and collects, you run it. The Studio
page shows the Token Plan lane only; a Kimi page or a lane switch comes with that lane.
