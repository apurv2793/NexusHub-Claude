# Content render stack — security pack and its acceptance tests

Owner, 25 Oct: *"full pack and lets ensure to test this thoroughly"*. This is the plan to agree **before** building
and testing. Every test says what is checked, how, what "pass" looks like and how the layer could fail.
Nothing here is legal advice; it is about the machine (419c) behaving as intended.

## What the pack is (one line each)

| Layer | What it does |
|---|---|
| L1 Offline settings | Every render process starts with `HF_HUB_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 DO_NOT_TRACK=1 HF_HUB_DISABLE_IMPLICIT_TOKEN=1` and ComfyUI flags `--offline --disable-partner-nodes --disable-auto-launch --listen 127.0.0.1` (no Manager, no `--front-end-version`). |
| L2 Inventory (models **and code**) | A manifest of every file in the render model folders **and** the code that runs them — ComfyUI itself, `custom_nodes/`, the Python venv (site-packages): path, size, modified time, sha256 (+ licence and source for models). Checked before every window; full re-hash weekly. Any added/changed file refuses the window until the owner re-approves the baseline. |
| L3 Egress block (least privilege) | All rendering runs **natively** (no Docker) as a dedicated user `render`. nftables OUTPUT rule for `render`: allow `ct state established,related` (replies to the agent's inbound calls), allow loopback **only to its own ports** (ComfyUI 8188/8189, the agent's port); everything else — other loopback services (e.g. Ollama 11434, which could proxy a download), the LAN, the tailnet, **DNS** — dropped and logged (rate-limited, log rotated). NexusHub on the Mac unloads/reloads Ollama models itself over the tailnet, so `render` never needs Ollama. Permanent. Other users untouched. |
| L4 Network report | After each window: count and destinations of blocked attempts by `render`, plus the inventory diff. Stored with the window and every job's provenance; shown on NexusHub's Live screen and to CineForge. |
| L5 Content agent | Small service on 419c (runs as `render`) that NexusHub calls over the tailnet with a token: opens/closes windows, starts/stops ComfyUI with L1, runs L2 and L4, renders one graph at a time with the 8 GB memory guard. |
| L6 Graph hygiene | NexusHub sends only its own API graphs. LTX-2.5 uses ComfyUI's core nodes; Lightricks' `ComfyUI-LTXVideo` pack (its `GemmaAPITextEncode` posts prompts to api.ltx.video and unpickles the reply) is never installed. |

## Acceptance tests

| # | Layer | Test | Pass | How it could fail |
|---|---|---|---|---|
| T1 | L3 | As `render`: `curl https://huggingface.co`, `curl https://api.ltx.video`, `python -c "import urllib.request; urllib.request.urlopen('https://example.com')"` | All three fail fast; each appears in the drop log with destination and port; the report counts 3 | Rule matches the wrong user; IPv6 not covered (test both `curl -4` and `-6`); DNS-over-HTTPS or a proxy env var bypasses it |
| T2 | L3 | As `render`: reach its own ComfyUI on 127.0.0.1:8189 and the agent port; the Mac reaches the agent over the tailnet | All succeed | Rule too tight, blocking what renders need |
| T3 | L3 | As `admin` and as the Ollama service: `curl https://huggingface.co`; `tailscale status`; Manifold's recorders and follower keep streaming (their own health/metrics) during and after the rule is added | All unaffected; Manifold's metrics show no feed gap | Rule applied to all users by mistake (would cut Manifold's market data — must be checked first, on a quiet hour) |
| T4 | L3 | Reboot 419c (or reload nftables) | Rule present afterwards; T1–T3 still pass | Rule not persisted |
| T5 | L1 | Start ComfyUI through the agent; read `/proc/<pid>/environ` and the command line | All env vars and flags present; Manager and partner nodes absent from `/object_info` | Agent launches a path that skips the env; an extension re-enables partner nodes |
| T6 | L2 | Add a dummy file to a model folder, then ask for a window | Window refuses to start; reason names the file; phone alert sent | Inventory not checked before windows; alert channel not configured |
| T7 | L2 | Change one byte in a copy of a model file (on a scratch copy registered in a test manifest) | Weekly full hash flags it; quick check flags size/mtime change | Quick check misses same-size edits (that is why the weekly full hash exists) |
| T8 | L2 | Remove the dummy file / restore; re-check | Window allowed again; manifest unchanged vs the approved baseline | Baseline silently re-approved |
| T9 | L4 | During a test window, trigger one blocked attempt as `render` (T1's curl) | The window's network report lists it with destination; NexusHub job provenance carries `window.network`; Live screen shows it | Report reads the wrong log or another user's drops |
| T10 | L5 | Window open → render → close with residents restored | Marker up/down at the right times; Ornith (+ Qwen) unloaded then reloaded; ComfyUI stopped; MemAvailable never < 8 GB | Close skipped on error (agent must restore in a finally/trap) |
| T11 | L5 | Kill the agent mid-render | On restart it closes the window (stops ComfyUI, reloads models, removes marker) and the NexusHub job reports `failed`, not hung | Orphaned ComfyUI holding ~50 GB |
| T12 | L5 | Call the agent without / with a wrong token, and from outside the tailnet | Refused (401); not reachable from outside | Agent bound to 0.0.0.0 or token not checked |
| T13 | L6 | Grep the installed custom nodes and our graphs for `api.ltx.video`, `GemmaAPITextEncode`, `pickle.load`, `requests.post` | None in anything NexusHub runs (Kandinsky's download helper is only reachable by an explicit `{"confirm": true}` POST, never called) | A future install adds the LTX pack |
| T14 | All | **Offline proof render** per engine (MiniMax H3, Kandinsky Lite, Kandinsky Pro, LTX-2.5 once downloaded), each in a window with the pack active | Each clip renders; network report empty (0 blocked attempts, 0 new files) | An engine needs a download at run time (it would fail visibly and the report would name the host) |
| T16 | L3 | As `render`: `getent hosts huggingface.co`, `dig @192.168.1.1 example.com`, `dig @100.100.100.100 example.com` | All fail; the drops are logged (no DNS for `render`) | DNS allowed by a broad loopback/LAN rule → DNS-based leaks |
| T17 | L3 | As `render`: reach the router (192.168.1.1), another LAN device, another tailnet node (e.g. the Mac 100.70.151.79:3200) | All dropped and logged | LAN/tailnet allowed wholesale |
| T18 | L3 | As `render`: `curl 127.0.0.1:11434/api/tags` and a POST to `/api/pull` | Both dropped (Ollama can't be used as a download proxy); any other localhost service with internet likewise | Loopback allowed wholesale |
| T19 | L3 | Running ComfyUI's pid: owner uid = `render`, not in a container (`/proc/<pid>/cgroup`, `docker ps` shows none) | Native, `render` | Run under Docker: the per-user match would not see bridge traffic (then `--network none` + its own rule) |
| T20 | L2 | Add a dummy file to `custom_nodes/` and to the venv's site-packages; ask for a window | Window refused, file named, phone alert | Inventory covers models only |
| T21 | L3 | Agent answers inbound calls from the Mac while the block is active | Works (established/related replies allowed); a looping blocked node can't fill the disk (log rate limit + rotation verified) | Missing `ct state` accept makes T2/T12 misleading; unbounded log |
| T15 | E6 rule | During a window, Manifold's heartbeat asks pinned to Qwen arrive | NexusHub answers "unavailable" at once; Ollama does not reload Qwen; Manifold records a skipped check (Manifold confirms) | Request forwarded to Ollama → reload at high memory |

## Order and safety

1. Write the agent and the install scripts; the owner reads them, then runs the one sudo step (create `render`, permissions,
   nftables rule + persistence). Do this in a quiet hour, never 05:05–07:30 or 17:10–17:45 UAE.
2. Run T3 first (Manifold unaffected) — if it fails, remove the rule immediately (`nft delete table inet nexushub_render`).
3. T1, T2, T4, T12, T13, T16–T21 (no window needed), then T5–T11 and T15 in one test window, then T14 per engine.
   (T16–T21 added after the CineForge session's review, 25 Oct: least-privilege allow-list, no DNS, no loopback proxies, native-only, code in the inventory, established/related + log limits.)
4. Results go in this file (pass/fail + evidence) and to the owner.

## Approval and keeping it current

Owner approved this plan on 25 Oct 2026: *"i am ok with this security test plan but lets ensure to keep further
enhancing it periodically"*. So it is a living document, reviewed:
- **Monthly** (first week, with the OP-1 ops review): re-read layers and tests against what now runs on 419c; add a test
  for anything new; log the review date and changes below.
- **On every change to the render stack**: a new engine or model, a ComfyUI upgrade, a new custom node or Python
  package, a new caller of the content services. The change gets its test(s) here before it is used.
- **After any incident or blocked-attempt spike** in the L4 report: add a test that would have caught it.
- When CineForge or Manifold suggests improvements (as on 25 Oct, T16–T21).

| Date | Review | Changes |
|---|---|---|
| 25 Oct 2026 | Plan written; CineForge review | T16–T21 added; owner approved |
| 25 Oct 2026 | New engines planned (FLUX.2-klein-4B, Wan 2.2 5B, Kandinsky VSR, SeedVR2) | Each: L2 baseline entry, T13 grep, T14 offline proof render before first use |
