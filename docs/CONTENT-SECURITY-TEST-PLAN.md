# Content render stack — security pack and its acceptance tests

Owner, 25 Oct: *"full pack and lets ensure to test this thoroughly"*. This is the plan to agree **before** building
and testing. Every test says what is checked, how, what "pass" looks like and how the layer could fail.
Nothing here is legal advice; it is about the machine (419c) behaving as intended.

## What the pack is (one line each)

| Layer | What it does |
|---|---|
| L1 Offline settings | Every render process starts with `HF_HUB_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 DO_NOT_TRACK=1 HF_HUB_DISABLE_IMPLICIT_TOKEN=1` and ComfyUI flags `--offline --disable-partner-nodes --disable-auto-launch --listen 127.0.0.1` (no Manager, no `--front-end-version`). |
| L2 Inventory (models **and code**) | A manifest of every file in the render model folders **and** the code that runs them — ComfyUI itself, `custom_nodes/`, the Python venv (site-packages): path, size, modified time, sha256 (+ licence and source for models). Checked before every window; full re-hash weekly. Any added/changed file refuses the window until the owner re-approves the baseline. |
| L3 Egress block (least privilege) | All rendering runs **natively** (no Docker) as a dedicated user `nxrender`. nftables OUTPUT rule for `nxrender`: allow `ct state established,related` (replies to the agent's inbound calls), allow loopback **only to its own ports** (ComfyUI 8188/8189, the agent's port); everything else — other loopback services (e.g. Ollama 11434, which could proxy a download), the LAN, the tailnet, **DNS** — dropped and logged (rate-limited, log rotated). NexusHub on the Mac unloads/reloads Ollama models itself over the tailnet, so `nxrender` never needs Ollama. Permanent. Other users untouched. |
| L4 Network report | After each window: count and destinations of blocked attempts by `nxrender`, plus the inventory diff. Stored with the window and every job's provenance; shown on NexusHub's Live screen and to CineForge. |
| L5 Content agent | Small service on 419c (runs as `nxrender`) that NexusHub calls over the tailnet with a token: opens/closes windows, starts/stops ComfyUI with L1, runs L2 and L4, renders one graph at a time with the 8 GB memory guard. |
| L6 Graph hygiene | NexusHub sends only its own API graphs. LTX-2.5 uses ComfyUI's core nodes; Lightricks' `ComfyUI-LTXVideo` pack (its `GemmaAPITextEncode` posts prompts to api.ltx.video and unpickles the reply) is never installed. |

Build notes (26 Oct, scripts in `scripts/419c/render/`, owner checklist `docs/RENDER-SETUP-CHECKLIST.md`):
- The user is **`nxrender`** — 419c already has a GPU group named `render`.
- L1 on the H3 install (ComfyUI 0.33): `--disable-api-nodes` replaces `--offline --disable-partner-nodes` (not in 0.33).
- L3 matches only packets **positively owned** by `nxrender` (`meta skuid "nxrender" jump fence`), so kernel-generated
  packets (IPv6 neighbour discovery, ICMP, resets) and all other users never enter it.
- L3b (found while building): local helper services reachable over Unix sockets (systemd-resolved, avahi, D-Bus,
  tailscaled, CUPS, snapd …) could fetch for `nxrender` without any packet of its own. The agent's systemd sandbox
  therefore sees an empty read-only `/run` (plus ProtectSystem=strict, ProtectHome=read-only, NoNewPrivileges). Tests
  run inside the same sandbox via `/opt/nexushub-render/as-render.sh`. Known ceiling: abstract sockets (desktop X11)
  stay reachable — local only, not an internet path.
- `nxrender` has read-only ACL access to the ComfyUI installs: it cannot change code or models (L2 tampering needs admin).

## Acceptance tests

| # | Layer | Test | Pass | How it could fail |
|---|---|---|---|---|
| T1 | L3 | As `nxrender`, **by IP literal** (a hostname fails on missing DNS and would mask the fence): TCP to `1.1.1.1:443` and `[2606:4700:4700::1111]:443`; then `curl https://huggingface.co`, `curl https://api.ltx.video`, `python -c "import urllib.request; urllib.request.urlopen('https://example.com')"` | All three fail fast; each appears in the drop log with destination and port; the report counts 3 | Rule matches the wrong user; IPv6 not covered (test both `curl -4` and `-6`); DNS-over-HTTPS or a proxy env var bypasses it |
| T2 | L3 | As `nxrender`: reach its own ComfyUI on 127.0.0.1:8189 and the agent port; the Mac reaches the agent over the tailnet | All succeed | Rule too tight, blocking what renders need |
| T3 | L3 | As `admin` and as the Ollama service: `curl https://huggingface.co`; `tailscale status`; Manifold's recorders and follower keep streaming (their own health/metrics) during and after the rule is added | All unaffected; Manifold's metrics show no feed gap | Rule applied to all users by mistake (would cut Manifold's market data — must be checked first, on a quiet hour) |
| T4 | L3 | Reboot 419c (or reload nftables) | Rule present afterwards; T1–T3 still pass | Rule not persisted |
| T5 | L1 | Start ComfyUI through the agent; read `/proc/<pid>/environ` and the command line | All env vars and flags present; Manager and partner nodes absent from `/object_info` | Agent launches a path that skips the env; an extension re-enables partner nodes |
| T6 | L2 | Add a dummy file to a model folder, then ask for a window | Window refuses to start; reason names the file; phone alert sent | Inventory not checked before windows; alert channel not configured |
| T7 | L2 | Change one byte in a copy of a model file (on a scratch copy registered in a test manifest) | Weekly full hash flags it; quick check flags size/mtime change | Quick check misses same-size edits (that is why the weekly full hash exists) |
| T8 | L2 | Remove the dummy file / restore; re-check | Window allowed again; manifest unchanged vs the approved baseline | Baseline silently re-approved |
| T9 | L4 | During a test window, trigger one blocked attempt as `nxrender` (T1's curl) | The window's network report lists it with destination; NexusHub job provenance carries `window.network`; Live screen shows it | Report reads the wrong log or another user's drops |
| T10 | L5 | Window open → render → close with residents restored | Marker up/down at the right times; Ornith (+ Qwen) unloaded then reloaded; ComfyUI stopped; MemAvailable never < 8 GB | Close skipped on error (agent must restore in a finally/trap) |
| T11 | L5 | Kill the agent mid-render | On restart it closes the window (stops ComfyUI, reloads models, removes marker) and the NexusHub job reports `failed`, not hung | Orphaned ComfyUI holding ~50 GB |
| T12 | L5 | Call the agent without / with a wrong token, and from outside the tailnet | Refused (401); not reachable from outside | Agent bound to 0.0.0.0 or token not checked |
| T13 | L6 | Grep the installed custom nodes and our graphs for `api.ltx.video`, `GemmaAPITextEncode`, `pickle.load`, `requests.post` | None in anything NexusHub runs (Kandinsky's download helper is only reachable by an explicit `{"confirm": true}` POST, never called) | A future install adds the LTX pack |
| T14 | All | **Offline proof render** per engine (MiniMax H3, Kandinsky Lite, Kandinsky Pro, LTX-2.5 once downloaded), each in a window with the pack active | Each clip renders; network report empty (0 blocked attempts, 0 new files) | An engine needs a download at run time (it would fail visibly and the report would name the host) |
| T16 | L3 | As `nxrender`: `getent hosts huggingface.co`, `dig @192.168.1.1 example.com`, `dig @100.100.100.100 example.com` | All fail; the drops are logged (no DNS for `nxrender`) | DNS allowed by a broad loopback/LAN rule → DNS-based leaks |
| T17 | L3 | As `nxrender`: reach the router (192.168.1.1), another LAN device, another tailnet node (e.g. the Mac 100.70.151.79:3200) | All dropped and logged | LAN/tailnet allowed wholesale |
| T18 | L3 | As `nxrender`: `curl 127.0.0.1:11434/api/tags` and a POST to `/api/pull` | Both dropped (Ollama can't be used as a download proxy); any other localhost service with internet likewise | Loopback allowed wholesale |
| T19 | L3 | Running ComfyUI's pid: owner uid = `nxrender`, not in a container (`/proc/<pid>/cgroup`, `docker ps` shows none) | Native, `nxrender` | Run under Docker: the per-user match would not see bridge traffic (then `--network none` + its own rule) |
| T20 | L2 | Add a dummy file to `custom_nodes/` and to the venv's site-packages; ask for a window | Window refused, file named, phone alert | Inventory covers models only |
| T21 | L3 | Agent answers inbound calls from the Mac while the block is active | Works (established/related replies allowed); a looping blocked node can't fill the disk (log rate limit + rotation verified) | Missing `ct state` accept makes T2/T12 misleading; unbounded log |
| T15 | E6 rule | During a window, Manifold's heartbeat asks pinned to Qwen arrive | NexusHub answers "unavailable" at once; Ollama does not reload Qwen; Manifold records a skipped check (Manifold confirms) | Request forwarded to Ollama → reload at high memory |

## Order and safety

1. Write the agent and the install scripts; the owner reads them, then runs the one sudo step (create `nxrender`, permissions,
   nftables rule + persistence). Do this in a quiet hour, never 05:05–07:30 or 18:10–18:45 UAE (09:10–09:45 New York).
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
| 26 Oct 2026 | CineForge, from the owner's run | Internet probe by IP literal (hostname probe passed with the fence off — DNS masked it); negative control: with the fence off the IP probe must succeed |
| 26 Oct 2026 | Agent + install built | User renamed `nxrender`; positive-match nft rule; /run sandbox (L3b) added after finding Unix-socket proxies |
| 25 Oct 2026 | New engines planned (FLUX.2-klein-4B, Wan 2.2 5B, Kandinsky VSR, SeedVR2) | Each: L2 baseline entry, T13 grep, T14 offline proof render before first use |

## Results

| Date | Test | Result | Evidence |
|---|---|---|---|
| 26 Oct 2026 20:47–21:00 | Install (owner) | **Done** | Owner ran install.sh at 20:47 (an earlier 20:15 run was undone by the owner; that run doubled as the fence-off negative control: tailnet + Ollama probes reached, as expected). Agent, nft and drop-logger units active; token moved to the Mac (600) |
| 26 Oct 2026 21:00 | T3 (others unaffected) | **Pass** | admin: 1.1.1.1:443, huggingface.co, DNS, tailnet (Mac :22), Ollama local, ollama user online; Manifold recorder/follower/lse-recorder/peer-pull/shadow active — while Manifold's G1 GPU run was in progress. **Manifold confirmed no feed gap**: 34 feeds, 20:05–21:05 per-minute coverage; 30 at 61/61, four FX pairs with scattered single missing minutes matching the normal pre-install pattern (none at 20:15 or 20:47) |
| 26 Oct 2026 21:00 | T1/T16/T17/T18 spot checks | **Pass** | In the agent sandbox: 1.1.1.1:443 blocked (IP literal), DNS blocked, Mac :22 over the tailnet blocked, Ollama 127.0.0.1:11434 blocked — each with a passing admin control. Full T1/T16–T18 incl. IPv6 + router still to run |
| 26 Oct 2026 21:00 | T2 + T12 | **Pass** | From the Mac: /health with the token → 200 (window null, markers read); no token → 401; wrong token → 401; LAN address 192.168.1.176:8190 → no answer (bound to the tailnet address only) |
| 26 Oct 2026 02:38 | L2 baseline | **Created** | `~/ai-video-k6/inventory/baseline-2026-10-26.sha256` on 419c: 92,465 files (both ComfyUI installs: models, code, custom_nodes, venvs; excludes caches of compiled Python, .git, input/output/temp/user) |
| 26 Oct 2026 02:38 | Model provenance | **Pass (15/15)** | Every new model file's sha256 equals the publisher's Hugging Face hash: LTX-2.5 ×4 (Lightricks; owner browser download, verified on Mac and again on 419c), FLUX.2-klein-4B ×3, Wan 2.2 TI2V-5B ×3 (repo renamed to Comfy-Org/Wan-2.2), SeedVR2-3B ×2, Kandinsky VSR ×3. Unofficial mirror comfyicu/LTX-2.5 rejected (2 hashes differ from Lightricks) |
| 26 Oct 2026 02:10 | T13 (custom nodes) | **Pass** | No `api.ltx.video`, `GemmaAPITextEncode`, `pickle.load(s)`, `requests.get/post`, `urllib.request`, `http.client` or `socket.connect` in `custom_nodes/` (kandinsky6, kandinsky6_sr @ b15e2aa). Both packs' downloaders run only on an explicit `{"confirm": true}` POST. Graphs: re-run when NexusHub's own graphs exist |
