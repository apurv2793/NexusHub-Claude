# Qwen Code ⇄ NexusHub

**What it does.** NexusHub now has an OpenAI-style front door, so Qwen Code (the coding agent in your terminal) can
work on your own local models instead of the cloud. Qwen Code talks to NexusHub as if it were an OpenAI server;
NexusHub hands each request, unchanged, to the model you picked and hands the answer straight back. Every call is
written to NexusHub's timing log (which model, which machine, how long, whether it worked, how many tokens). The
prompt and the answer are **never** stored or logged: that is your private code.

| Endpoint | What it is |
|---|---|
| `POST /v1/chat/completions` | OpenAI chat completions, passed through as is: `tools`, `tool_choice` and `stream: true` (the answer arrives piece by piece) all work. Requests up to 10 MB. |
| `GET /v1/models` | With a `local.chat` key: the three models below, OpenAI style. Other callers see the same list as before. |
| `GET /api/v1/usage/qwen-code` | (admin) Your Qwen Code usage per day and model, read from `~/.qwen` (see the end). |

Service `local.chat` (in `config/model-registry.json`): local models only, 2 calls at a time (a third waits up to
30 s, then "busy"), 10-minute limit per call. The `model` you send picks one of these, and a picked model never
switches to another one:

| `model` | Runs on | Good for |
|---|---|---|
| `poolside/laguna-s-2.1` | Mac, LM Studio | **Agent work with tools** (best choice) |
| `ornith-1.5:35b` | 419c, Ollama | Agent work with tools; deeper reasoning |
| `qwen3.8:27b` | 419c, Ollama | Plain chat only, see the warning |

Any other name gets an error that lists these three. A cloud provider can never be reached through this door: the
code refuses it even if the registry were edited to list one.

**Warning, Qwen 3.8 and tools.** Ollama's built-in reader for Qwen's `<tool_call>` replies can crash and answer
HTTP 500 (the reason NexusHub's own Qwen calls use raw mode, `promptFormat: chatml-raw` in
`server/modelRegistry.ts` and `server/services/brain.ts`). This door is a plain pass-through, so that fix does not
apply here. For tool-heavy agent sessions use Laguna or Ornith.

**Context size.** Ollama on 419c serves every model with a 32,768-token window (`OLLAMA_CONTEXT_LENGTH`,
docs/MODEL-PORTFOLIO.md). A long Qwen Code session can outgrow it, so tell Qwen Code the size (below) and it
compacts the history in time. Laguna's window is whatever LM Studio loads it with.

## 1. The key (owner, once, after the deploy)

On the NexusHub Mac, from the repo folder. The key goes straight into the file and is never shown:

```bash
umask 077 && curl -s -X POST http://127.0.0.1:3200/api/v1/services/local.chat/keys \
  -H 'Content-Type: application/json' -d '{"caller":"qwen-code"}' \
  | python3 -c 'import json,sys; print(json.load(sys.stdin)["apiKey"])' > data/service-keys/local.chat.key \
  && chmod 600 data/service-keys/local.chat.key
```

`scripts/rotate-service-key.py local.chat qwen-code` swaps it for a new one later (then open a new terminal, so
the line below reads the new key).

Qwen Code 1.0.0-preview.1 does **not** fill in a `${NAME}` written in its settings (found when this was first set up,
16 Nov 2026): it sends those letters as the key and NexusHub refuses them. So the key itself goes in `apiKey` below.
`~/.qwen/settings.json` is readable only by you (`chmod 600 ~/.qwen/settings.json`), and NexusHub never opens it.
Copy the key from the file into your clipboard without showing it, then paste it in place of `PASTE-THE-KEY-HERE`:

```bash
pbcopy < "/Users/apurv2793/Claude only/NexusHub/data/service-keys/local.chat.key"
```

After a rotation (`scripts/rotate-service-key.py local.chat qwen-code`), paste the new key the same way.

## 2. Add NexusHub as a provider in Qwen Code (owner)

In `~/.qwen/settings.json`, add a `nexushub` entry under `providers` (keep the entries already there):

```json
{
  "providers": {
    "nexushub": {
      "protocol": "openai",
      "baseUrl": "http://127.0.0.1:3200/v1",
      "apiKey": "PASTE-THE-KEY-HERE",
      "displayName": "NexusHub (local models)",
      "model": "poolside/laguna-s-2.1",
      "models": [
        { "model": "poolside/laguna-s-2.1", "displayName": "Laguna S 2.1 (Mac)", "capabilities": { "tools": true } },
        { "model": "ornith-1.5:35b", "displayName": "Ornith 1.5 (419c)", "contextWindow": 32768, "capabilities": { "tools": true } },
        { "model": "qwen3.8:27b", "displayName": "Qwen 3.8 (419c, chat only)", "contextWindow": 32768, "capabilities": { "tools": false } }
      ]
    }
  }
}
```

The field names come from Qwen Code 1.0.0-preview.1's own settings rules (`providers.<id>` with `protocol`,
`baseUrl`, `apiKey`, `model`, `models[]`). Restart Qwen Code, then pick a NexusHub model with `/model`. Qwen Code
names models `<provider>/<model>` (for example `nexushub/poolside/laguna-s-2.1`), which should also work with `-m`.
If a long answer gets cut off, raise the provider's `streamIdleTimeoutMs`. A first answer can take a while when
a model has to load.

## 3. The Token Plan rule

Your Qwen Code **Token Plan** (Token Plan Standard, 25,000 credits a month) is for your own interactive use of
Qwen Code. NexusHub never calls the Token Plan: it has no provider, key or route for it, this door reaches local
models only, and the usage view only reads what Qwen Code itself wrote on disk. (NexusHub has no Alibaba provider at
all: the old Model Studio trial was removed by the owner, 20 Nov.)
To line up jobs for it, use the Studio **Token Plan desk** (docs/TOKEN-PLAN-DESK.md): NexusHub writes the task and
collects the answer file, you run it by hand.

## 4. Where to see usage

- **Calls through NexusHub:** one line per call in `data/service-timings.jsonl` (service `local.chat`: model,
  machine, time, outcome, stream or not, `usage` token counts when the model reported them). The Studio **Live**
  screen and `GET /api/v1/metrics/live` count them per service. For a streamed answer the token counts are there
  only when the caller asks for them (`stream_options.include_usage`); otherwise they read `null`.
- **Qwen Code's own usage (all providers, Token Plan included):**
  `curl -s http://127.0.0.1:3200/api/v1/usage/qwen-code` (on the NexusHub Mac)
  gives requests and input/output tokens per UAE day and model for the last 30 days, plus the plan's monthly
  credits. It reads only the numbers and model names in `~/.qwen/projects/*/<session>.jsonl`; it never opens
  `settings.json` or `oauth_creds.json` and never returns message text. Credits per request vary by model, so the
  exact credit count is in the Token Plan console. `inputTokens` is the figure Qwen Code recorded;
  `cachedInputTokens` is the part it marked as served from cache.

Tests: `tests/local-chat.test.ts` (offline; stand-in models and a fake `~/.qwen`).
