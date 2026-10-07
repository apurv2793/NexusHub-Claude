# Scheduled jobs audit — Mac and EdgeXpert-419c (2026-10-07)

Read-only sweep (nothing changed by it). **Actions taken the same day with owner approval: see `YUGA-JOBS-BRIEF-2026-10-07.md` → 'Already done'.** Sources: launchd on the Mac, systemd user timers on 419c, 14 days of logs, plus the Manifold Claude edition's own inventory. Raw data: session scratchpad (`mac.json`, `remote.out`, `r3.out`).

## 1. What the Manifold Claude edition needs (confirmed from both sides)

| Needed | Job / service | Health |
|---|---|---|
| Its server (paper mode, :3310) | `com.claude-edition.manifold.server` (Mac) | running |
| Its database + price archive | `~/manifold-claude-data` (`manifold.duckdb`, `bronze.duckdb`) | ok — archive ends **2026-09-30**, no refresh job |
| Live prices | Binance + Bybit public feeds, opened by the server | connected |
| Strategy generation | `com.nexushub.server` (:3200) → Ollama on 419c (`ollama.service`) over Tailscale | up |
| Useful, not required | `com.claude-edition.manifold.recorder` (raw market recordings) | running |

**Not needed by it:** every `com.manifold.*` and `com.kb.*` job on the Mac (~300), all 140 timers on 419c, Laya :8005, koinon/MANAS, the v1.3 servers (:3000/:3002/:3004), `com.nexushub.heads`.

**Interruptions that hit it (and NexusHub):**
- `com.manifold.rest.sleep` (Mac, daily 04:30) forces the Mac to sleep until 07:55 → Claude edition **and NexusHub** stop ~3½ h/day.
- `manifold-maintenance` (419c, Sundays 07:00 UAE) stops YUGA timers and **reboots 419c** → models briefly unavailable.
- Three overlapping keep-awake jobs on the Mac (`caffeinate`, `yuga.caffeinate`, `rest.caffeinate`) fight the forced sleep.

## 2. Mac — 298 launchd jobs (249 last run OK · 46 non-zero · 3 can't run)

**Clear strays (low risk to remove):**

| Job | Why |
|---|---|
| `homebrew.mxcl.ollama` | Program missing (exit 78, dead since Aug 6); duplicates the running Ollama app |
| `com.manifold.platform.api` | Not loaded; duplicate of `com.manifold.forge` on :8200 |
| `com.manifold.tradingview.debug` | Every 5 min: "TradingView.app not installed" |
| 8 exact duplicate pairs (`com.kb.*` = `com.manifold.*`, same command/folder/minute) | dv_chain_ingest, dv_convex_scores, dv_curve_ingest, k7_advisory_digest, p3_smriti_distill, regime_twin, veles.paper; `kb.veles.book` = `kb.veles_book` |
| 3 Claude one-time scheduled tasks (Jun 14, Jul 17, Jul 19) | Already fired; disabled |

**Decide (owner):**

| Job / group | Finding |
|---|---|
| `com.frankenstein.trial-turn` (+ trial-daily, guard-shim) | A "5–7 day, 40–50 turn" model trial still running since **Sep 16**: 168 turns (28 pass / 77 fail / 62 degraded). Each turn loads Qwen3.8 27B + Ornith 35B on 419c, around the clock incl. 02:00–05:00 — **the heaviest outside load on 419c** |
| ~70 `com.kb.*` "KB shadow copy" mirrors | Copies of `com.manifold.*` jobs at the same minute against yuga-sol-kb; several fail on both sides with lock timeouts (exit 75) |
| `com.manifold.orchestrator.watcher` + `.sentinel` | Paused since Jul 30; still ticks every 10 s doing nothing |
| `com.kimi.unity-runner` | Trigger file absent; last activity Aug 15 |
| `com.manifold.fincept.node_sync` | Syncs to EdgeXpert-india (not involved); logs "unreachable", exits 0 |
| `com.manifold.exec.cdao.l03` | A copy sits in `disabled/`, but the live one still runs daily |
| Google keystone plists (empty) | May be deliberate blockers |
| Keep-awake vs forced sleep | Keep which? (see §1) |

**Fix, don't remove (real work, failing):** `com.manifold.yuga.api` (orphan holds :8000 → 4,865 "address in use" respawns; API itself is up), `p5.node_health` (1,713 crashes: missing table — runs from the wrong repo), `feed_health` (SQL error every 15 min), `pm.strategy` (DB lock + missing file), `ssot.refresh` (failing; one run 2 h 21 m), lock timeouts on kronos.report / model.liveness / nalanda.class_tags / feed.macro_verified_union, `ui.selfcheck` timeouts.

## 3. EdgeXpert-419c — 140 user timers (57 healthy · 67 fail every run · 5 mixed · 9 never ran · 2 "succeed" but broken)

Root cause for most failures: 419c is the **standby** box (`MANIFOLD_ROLE=shadow`); its jobs mirror the Mac but are blocked from writing, so they fail by design every day.

**Clear strays (low risk):**

| Job | Why |
|---|---|
| `com.manifold.rest.sleep` | Mac command badly ported: `python3 sleepnow` fails daily at 04:30 |
| `com.manifold.rest.caffeinate` | Mac command badly ported; errors but logged as success |
| `com.manifold.lora.weekly`, `.oracle.batch`, `.dq001`, `.hephaestus.wide` | Disabled, never ran; the Mac retired them |
| `com.manifold.book.heartbeat`, `.feed.coingecko` | Invalid schedule (`0*:00:00`) — never fire |
| `com.manifold.p020.db_sync`, `.manas.t1.global` | Broken command lines (script fed to python; SyntaxError every run) — fix or remove |
| Docker `nexushub-kolibri-download` | Finished download container (NexusHub's own) — remove after Kolibri test |

**Decide (owner):**

| Group | Finding |
|---|---|
| ~55 shadow-blocked mirrors (bodhi, veles, prajna, nalanda, ta, vacuum, quotes.equity, …) | Fail every run; some never succeeded in 120 days. Switch off while 419c is standby, or make them skip cleanly |
| 6 jobs the Mac parked in `disabled-by-orchestrator` | Still run (and fail) on 419c |
| ~33 exec loops the Mac froze (`frozen-pre-revenue/`) | Still run on 419c (celo/cpo.l04 fail daily) |

**Fix:** `experiment.cycle` (circular import, daily), `brahma.cross` (writes 0 rows), `manas.t1_eval` (asks 419c Ollama for `qwen3-koinon-t1`, which lives on the Mac → 404 since Sep 27).

## 4. Inside 02:00–05:00 UAE on 419c

From the Mac: frankenstein trial turns (heavy), proxies/tunnel (light). On 419c: ~15 daily light jobs (drift, audits, calibrations, silver builds) and weekly Sunday/Monday jobs. None loads large models except the frankenstein trial.
