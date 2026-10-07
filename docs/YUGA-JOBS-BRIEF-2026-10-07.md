# Brief for a YUGA SOL session — scheduled-job clean-up (2026-10-07)

**From:** the NexusHub session, after a read-only audit of both machines (full audit: `NexusHub/docs/FLEET-JOBS-AUDIT-2026-10-07.md`; raw data in that session's scratchpad).
**Owner decision:** YUGA-owned jobs below are for a YUGA session to review and change in YUGA's own code/config. NexusHub has not touched them.

## Already done by NexusHub today (owner-approved, all backed up)

- **Mac** (`~/Library/LaunchAgents.removed-2026-10-07/`, restore steps in README):
  - Removed:
    - `homebrew.mxcl.ollama` and `com.manifold.platform.api` (dead or duplicate)
    - `com.manifold.tradingview.debug`
    - the duplicate `com.kb.*` side of 8 exact pairs: dv_chain_ingest, dv_convex_scores, dv_curve_ingest, k7_advisory_digest, p3_smriti_distill, regime_twin, veles.paper, veles.book
    - `com.manifold.rest.sleep` (forced 04:30 sleep), `com.manifold.yuga.caffeinate`, `com.manifold.rest.caffeinate`
    - the Frankenstein trial jobs: trial-turn, trial-daily, guard-shim
  - **Kept:** `com.manifold.caffeinate`, the single keep-awake job.
- **419c** (`~/.config/systemd/user.removed-2026-10-07/`):
  - Removed:
    - `rest.sleep` and `rest.caffeinate` (Mac commands badly ported)
    - `lora.weekly`, `oracle.batch`, `dq001`, `hephaestus.wide` (disabled, never ran)
    - `book.heartbeat`, `feed.coingecko` (invalid schedule)
  - **Kept:** the live look-alikes `dq001.ohlcv_gates` and `hephaestus.wide_rebuild`.
- **Hermes platform-watch:** the stale GLM job check was removed. It was committed locally in nous-hermes-src as `b6826e96`.
- **NexusHub** no longer uses `qwen3:30b-a3b-q4_K_M`. The Ollama name is **kept**, because YUGA code calls it (`agents/pratah.py`, `vani.py`, `signal_synth.py`, `nalanda_semantic_layer.py`, `scripts/run_manas_t1_eval.py`, `sprint_runner.py`, …) and it shares its blob with `qwen3-koinon-t1`.

## For YUGA to decide / fix

### C. 419c standby mirrors (~55 timers)

419c runs `MANIFOLD_ROLE=shadow`, so writes are blocked and these fail every run, by design. Examples:
- bodhi.evaluate, cost_per_signal
- veles.paper / book / economist / propose
- prajna.*, nalanda.*, ta.*, vacuum.*
- quotes.equity (shown as failed)
- model.liveness (last OK Sep 9)
- nalanda.tagger (last OK Sep 15)

→ Either switch them off while 419c is standby, or make them skip cleanly with exit 0 and a "standby" log line.

### D. Jobs the Mac froze or disabled that still run on 419c

- About 33 exec loops the Mac parked in `frozen-pre-revenue/`: cdao.l02, cdeo.*, celo.*, cfo.*, cino.l02–l08 + parallel, ckao.*, coo.l01–l07, cpo.l01/02/04, cto.*, koinon.orch.
  - `exec.celo.l04` and `exec.cpo.l04` fail daily.
- Six jobs the Mac parked in `disabled-by-orchestrator`: atlas.regime_writer, ckao.silver_daily, macro_silver, p2.split_sync, p5.integrity.daily, sentiment_silver.

→ Mirror the Mac's frozen/disabled state on 419c.

### E. About 70 `com.kb.*` "KB shadow copy" jobs on the Mac

- Each is a copy of a `com.manifold.*` job at the same minute, run against yuga-sol-kb.
- Several fail on both sides with lock timeouts (exit 75): brahma.cross/recompute, nalanda.tagger, ohlcv.daily_ingest, quotes.metals_daily.
- Others fail with exit 1: aggregate_capacity, concentration_observe, insight_contract, nightly_orchestrator.

→ Decide which side is canonical; stagger or drop the other.

### F. Broken but real work (fix, don't remove)

- **`com.manifold.yuga.api`** (Mac): an orphaned process (started at boot, parent 1) holds port 8000. The launchd copy respawns and fails "address in use"; this appears 4,865 times in `logs/api-8000.log`, and `wake_handler` keeps kickstarting it. The API itself answers.
- **`com.manifold.p5.node_health`** (Mac): runs from yuga-sol-kb but needs yuga-dev's `node_health_silver` table. It has crashed 1,713 times.
- **`feed_health`**: SQL error on `DELETE FROM feed_health_gold`, every 15 minutes.
- **`pm.strategy`**: yuga.duckdb is locked and `/tmp/hepha_features.parquet` is missing.
- **`ssot.refresh`**: failing; one run took 2 h 21 m.
- **Lock timeouts:** kronos.report, model.liveness, nalanda.class_tags, feed.macro_verified_union. `ui.selfcheck` times out on `/manifest`.
- **419c `experiment.cycle`**: circular import in platform_config, every day.
- **419c `brahma.cross`**: writes 0 rows, every day.
- **419c `manas.t1_eval`**: asks 419c's Ollama for `qwen3-koinon-t1`, which lives only on the Mac (404 since Sep 27).
- **419c `p020.db_sync` and `manas.t1.global`**: broken command lines (a script fed to python → SyntaxError), and systemd still records "success".
- **Mac `com.manifold.fincept.node_sync`**: syncs to EdgeXpert-india, which the owner has excluded. It logs "unreachable" and exits 0.
- **Mac `com.manifold.orchestrator.watcher` + `.sentinel`**: paused since Jul 30 but still ticking every 10 s.
- **Mac `com.manifold.exec.cdao.l03`**: a copy sits in `disabled/`, but the live job still runs.
- **Mac `com.kimi.unity-runner`**: idle since Aug 15.

### Shared-box notes (NexusHub ↔ YUGA)

- NexusHub and Manifold keep 419c free 02:00–05:00 UAE. YUGA's own nightly jobs in that window are light (no large model loads were seen on 2026-10-07).
- 419c's Ollama now keeps up to 3 models loaded (raised from 1 by the owner on 2026-10-07).
- `manifold-maintenance` reboots 419c on Sundays at 07:00 UAE. NexusHub's strategy service returns 503 while 419c is down, and Manifold records the fallback.
