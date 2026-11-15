# Alibaba Cloud Model Studio — narrow trial (W6)

Owner decisions, 15 Nov. One cloud provider, used for a few jobs only, with a daily limit. Manifold never.

## Scope

| | |
|---|---|
| Provider | `alibaba-intl` — Model Studio, international (Singapore), pay-as-you-go, OpenAI-compatible: `https://dashscope-intl.aliyuncs.com/compatible-mode/v1` (Alibaba's "Base URL" page, checked 15 Nov) |
| Allowed | Think Tank seats and the coordinator seat (`nexushub.debate`), planning (`nexushub.decide`), and exams that are not Manifold's |
| Never | Any `manifold.*` service, deployment, seat or exam. The brain (write-ups, judge, advisor) also stays local |
| Models | `qwen3-max`, `qwen-plus`, `qwen3-coder-plus` — placeholders (`status: candidate`). Confirm the ids against the account's `/models` list before use |
| Routing | None yet. The models are only **candidates** on the `seat.*` deployments; nothing serves from the cloud until the owner promotes it (or a panel seat names `alibaba-intl` directly) |

The provider is seeded switched **off** (`enabled: false`).

## The key

- Put a **pay-as-you-go** Model Studio key (starts `sk-`) in `data/provider-keys/alibaba-modelstudio.key` (one line; the folder is gitignored).
- NexusHub stores only the file's path (`apiKeyFile`). It reads the key at call time. No endpoint returns the key, and nothing logs it (`hasApiKey: true` is all you see).
- **Coding Plan keys (`sk-sp-`) are refused.** Their terms forbid use by an application backend. Such a key switches the provider off with the message "Coding Plan keys are for interactive coding tools only; NexusHub needs a pay-as-you-go Model Studio key", and nothing is sent.
- Then switch it on: `PUT /api/v1/providers/alibaba-intl {"enabled": true}` (or the Fleet screen), and run `POST /api/v1/providers/alibaba-intl/test`. The test lists the real model ids.

## The guard (Manifold requirement 5)

`assertLocalOnly(useCase, provider)` in `server/modelRegistry.ts` refuses a cloud provider for every use case starting `manifold.`, plus any listed in the registry's `localOnlyUseCases`. The `manifold.` rule is in code, so a wrong edit of the registry can't remove it.

- **Cloud** means: flagged `cloud: true`, a Kimi or Gemini provider, the `cloud_internet` route, or any host that is not loopback, private LAN, the tailnet, `.local` or `.ts.net`. A broken URL counts as cloud.
- **Model resolution:** a `manifold.*` deployment, a deployment whose `useCase` is `manifold.*`, or a deployment called by a `manifold.*` service treats every cloud target as unusable, fallbacks included. A local fallback then serves; if there is none, the call fails.
- **Checks again at each call site:** the gateway (after resolve or pin), debate seats (`executor.ts`, including runs started by a `manifold.*` workflow service), exams (`enqueueExam` and every exam call), and promotions (`POST /api/v1/deployments/:key/promote`). The lowest layer, `localComplete`, refuses any cloud call that does not name its use case.
- **Role locks:** the trial models are locked to `nexushub.debate` and `nexushub.decide`. With `allowExams` they may also sit exams; the guard still refuses Manifold's exams.
- Tested in `tests/alibaba-trial.test.ts`: the registry is edited so every `manifold.*` deployment points at a cloud stub, and the stub still gets no call.

## The daily cap

- `dailyTokenCap` is set on the provider: prompt plus completion tokens per UTC day, read from each reply's `usage` field. The seed is 200,000; change it with `PUT /api/v1/providers/alibaba-intl {"dailyTokenCap": N}`.
- Once the cap is reached, the provider is treated as unavailable ("unavailable: daily cap reached"). A seat on a deployment falls back to its local model, and the run log says why. A seat that names the provider directly fails that turn with the same message.
- Free quota first: Alibaba's free allowance is spent on Alibaba's side before billing starts. The cap limits what one day can use either way.
- A call already running when the cap is reached still finishes, so a day can go slightly over the cap.

## How the owner checks usage

`GET /api/v1/providers/cloud-usage` (signed in, read-only) shows:
- today (UTC) per cloud provider: the cap, tokens used, tokens left, whether the cap is reached, and per-model calls and tokens;
- the last 60 days.

A reply without a `usage` field is counted as a call under `unmeasuredCalls`; its tokens are never guessed. The ledger lives in `data/cloud-usage.json` and holds counts only.

## Not done here

- NH-19 (one model in every seat when 419c is down) stays open: fixing it means routing seat fallbacks to the cloud, which needs the owner's promotion after the trial models pass their exams.
