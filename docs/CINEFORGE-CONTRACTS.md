# NexusHub ↔ CineForge service contracts (T0.1)

Proposed by the CineForge session (27 Oct 2026, owner decision "Approach C + gates"); finalised here by NexusHub.
CineForge reviews this against its side; changes go through this file.

## Common to every content service

- **Async job envelope** (`server/routes/services.ts`, `server/services/content.ts`, live since 25 Oct):
  `POST /v1/services/<id>` with `{input, options}` → `202 {service, jobId, callerRef, status, queuePosition, window,
  etaSeconds, createdAt, startedAt, finishedAt, attempts, result, error, statusUrl}`. Poll `statusUrl`; cancel with
  `POST …/jobs/<jobId>/cancel`.
- **Statuses:** `queued | waiting_window | running | done | failed | cancelled`. `window` = `{reason, nextStart}` while
  waiting (`nextStart` null when unknown).
- **Idempotent:** same caller + `options.callerRef` returns the existing job (200), never a second one.
- **Files in:** `POST /v1/files` (raw bytes, `Content-Type` png/jpeg/webp/mp4/webm/wav/mpeg/mp4-audio, ≤ 50 MB) →
  `{fileId, sha256, bytes}`; content-addressed and scoped to the caller.
- **Files out:** `GET …/jobs/<jobId>/files/<name>` with header `X-Content-SHA256`; `result.files[]` lists `{name, mime,
  bytes, sha256}`. Kept 30 days.
- **Honesty:** every number in `provenance`/`qc` is measured or `null`. A model's own opinion is labelled as such
  (`modelRating`), never presented as a measurement.
- **Licence object** on every result, at `result.provenance.licence`: `{status: cleared | caveats | draft_only, reasons[], accepted?: {by, at, conditions[]}}`.
  LTX-2.5: `caveats`, accepted by the owner 2026-10-27 (AI-made credit, < US$10M revenue, AUP). FLUX.2-klein: `cleared` (Apache-2.0).
- **Errors:** 400 invalid input (message names the field), 401/403 key, 404 job/file not yours, 409 file already in use
  by a running job where relevant, 503 + `Retry-After` while NexusHub drains for a deploy.

## 1. `nexushub.content_image` (FLUX.2-klein-4B)

input:
```
{ prompt, negative?, width, height,          // multiples of 16, each ≤ 1536
  seed, count: 1–4,                          // results returned
  refFileIds?: [≤ 4],                        // klein reference edit (portraits → scene frame)
  variant?: "distilled" | "base" }           // default "distilled" — owner picked it on all 5 test-2 pictures (28 Oct)
```
options:
```
{ callerRef, purpose?,
  qc?: { candidates: 1–4,                    // generated per returned image; total renders per job ≤ 12
         subjects: [{ name, lockedText, refFileIds? }],
         expectPeople: n,
         checks: ["anatomy", "identity", "wardrobe"] } }
```
result: `files[]` (PNG, lossless) + per file `qc: {verdict: pass | fail, reasons[], checks: {people_count, limbs_ok,
hands_ok, faces_ok, wardrobe_ok, identity_ok}, modelRating (0–10, the checker's own opinion), checker: "gemma4:31b"}`;
when no candidate passes after the rounds, the best is returned with `verdict: fail` — never relabelled.
provenance: `{model, variant, seed, steps, cfg, width, height, refFileIds, renderSeconds, minMemAvailableMB, windowId,
network {blockedAttempts, destinations[], newFiles[]}, licence}`. QC sits per file (`result.files[i].qc`), not at `result.qc`.
`negative` is honoured by the base variant only (distilled runs at cfg 1, where a negative prompt has no effect — the
result says `negativeApplied: false`).

## 2. `nexushub.content_video` (LTX-2.5)

input:
```
{ mode: "i2v" | "t2v" | "flf2v",
  prompt, negative?,
  startFileId?,                              // required for i2v and flf2v
  endFileId?,                                // required for flf2v
  durationSec: 5 | 10,                       // → 121 | 241 frames (LTX needs 8k+1 frames)
  width, height,                             // multiples of 32, ≤ 1920×1088 (4K = experimental, via ×2 upscaler only)
  fps: 24, seed, audio: true,
  quality: "draft" | "final",                // draft = distilled 8-step; final = test-2 winner (dev / two-stage) — fixed after the rating
  enhance: boolean,                          // Gemma 4 31B with Lightricks' LTX I2V/T2V system prompts
  speaker?: "<character name>" }             // one-speaker rule: the line goes to this character; camera favours them
```
options: `{callerRef, purpose}`.
result files:
- `clip.mp4` (H.264 + AAC)
- `last-frame.png` — **exact**: taken from the decoded frames inside the graph (`ImageFromBatch` index N−1 → `SaveImage`,
  lossless PNG) *before* video encoding, so chaining uses the model's own pixels, not an H.264 re-decode.
- `first-frame.png` on request (`options.firstFrame: true`), same method.
provenance: `{engine, variant, settings{steps, cfg, sigmas, width, height, frames, fps}, seed, promptSent (after the
enhancer), enhancer: {model, systemPrompt: "LTX24_I2V" | "LTX24_T2V"} | null, renderSeconds, modelLoadSeconds (null — not
separable in ComfyUI), minMemAvailableMB, windowId, network {blockedAttempts, destinations[], newFiles[]}, licence}`.
`negative` only has an effect in `final` (distilled draft runs at cfg 1); the result says `negativeApplied`.

## 3. `nexushub.consistency_check` (Gemma 4 31B vision)

input: `{ references: [{subject, fileIds[]}], candidates: [fileId], checks: ["identity", "anatomy", "wardrobe", "speaker"],
          sampleFrames?: 1–8 }` — a candidate may be an image or a clip; clips are sampled at evenly spaced decoded frames.
result per candidate: `{ identity: same | different | unsure (per subject), anatomy: "ok" | issues[], wardrobe: "ok" | issues[],
speaker?: <visible speaker name> | unsure, notes, checker: "gemma4:31b", modelRating }`. Runs on the resident model —
no render window — so it answers within minutes at any time outside Manifold's pinned periods.

## 4. Windows or anytime

`GET /v1/services` gains per content service `scheduling: "windows" | "anytime"` plus `schedulingNote`, and
`GET /v1/calendar` lists booked/likely windows. Today `content_video` and `content_image` = `windows`;
`consistency_check` = `anytime` (Gemma only, resident). FLUX alone fit beside the residents on 26 Oct, but on 27 Oct
FLUX + the Gemma QC dipped 419c to 4.4 GB free (guard floor 8 GB) and the run was stopped — so images need a window
until a residents-loaded run measures clean.
Test-2 Part 5 measures LTX with the residents loaded; only a clean, measured result changes `content_video` to `anytime`.

## Order and rough timing (CineForge T0.2–T0.5)

1. **T0.11 test-2 Part 1** (pictures + QC) — runs as soon as the owner re-approves the 419c file baseline; owner review.
2. **T0.2 content_image** service — the Part 1 code moved behind the contract above (~1–2 days).
3. **Test-2 Parts 2–5** (video variants, upscalers, speaker split, 10 s, residents-loaded memory) after the owner's picture picks.
4. **T0.3 content_video (LTX)** + **T0.4 scheduler** (window gate with Manifold's rules and its council-pause switch,
   residents verified after every restore; or `anytime` if Part 5 allows) (~2–3 days).
5. **T0.5 consistency_check** (reuses the QC checker; ~1 day).

## Clarifications (CineForge review, 27 Oct)

1. **File scope = the caller label, not the key.** `POST /v1/files` accepts a key of *any* content service and stores
   the key's caller label (`contentCaller` in `server/routes/services.ts` returns `key.caller`) as an owner of the file.
   So a fileId uploaded with the `content_image` key is usable as `startFileId`/`refFileIds`/`references` with the
   `content_video` and `consistency_check` keys, as long as every key was created with caller **`cineforge`**. A key
   created with a different caller label cannot see it (tested: `tests/content.test.ts`). The screenplay key
   (`kind: model`) cannot upload files.
2. **Shapes.** Width and height: multiples of 32, each side ≤ 1920 and **total ≤ 1920×1088 pixels** (≈ 2.09 MP), either
   orientation. CineForge's map is accepted: 16:9 → 1280×704 · 2.39:1 → 1280×544 · 1.85:1 → 1280×704 · 4:3 → 1024×768 ·
   1:1 → 960×960 · 9:16 → 704×1280. Only 1280×704 has been measured on 419c so far; other shapes are allowed for drafts
   and get measured before they are used for finals. Opening frames from `content_image` should be made at the same size.
3. **Frame rate: 24 fps only for v1.** The ×2 temporal upscaler (test-2) would give 48 fps; not offered until measured
   and rated. 25/30 fps are not planned.
