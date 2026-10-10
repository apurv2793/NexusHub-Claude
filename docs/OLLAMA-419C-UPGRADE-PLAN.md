# Plan — upgrading Ollama on EdgeXpert-419c (0.32.13 → 0.35.x)

**Status:** plan only (owner asked for a proper plan, 2026-10-07). Nothing changes until the owner picks a time and says go.

## 1. Why (and why not yet)

- **Reason:** newer "decision models" (e.g. Clef-flash, Nimble, Tev1) need Ollama ≥ 0.35 for the decision endpoint. Newer releases also bring fixes and model-format support that later scouting picks may need.
- **Not urgent:** the **Mac already runs Ollama 0.35.1**, so any model that needs the new version can be tested there first, with no 419c change. Upgrade 419c only once a model that needs ≥ 0.35 has earned a place on 419c through our exams.

## 2. What runs on 419c's Ollama today (who is affected)

| Caller | Uses | During the upgrade restart (~1–2 min) |
|---|---|---|
| **Manifold v1.3 (live)** on the Mac (`manifold_core_v1.3`, launchd at boot) | Ornith + Qwen3.8 directly, about 1 call/min, around the clock | Calls fail for ~1–2 min (HTTP errors), then recover |
| **NexusHub** (seats, `manifold.strategy_generation`, exams) | Ornith, Qwen3.8(-fixed), Nemotron | Strategy service returns 503 briefly; Manifold Claude edition records the failure; debates fall back to Mac seats (logged) |
| **YUGA timers on 419c** | `manas.t1_eval` asks for koinon (404 today anyway); other jobs are light | Negligible |
| **Mac proxies** (e.g. `qwen38-merge-proxy`) | Pass-through to 419c | Brief errors |

## 3. Facts (read-only check, 2026-10-07)

- Installed via the official tarball/script: `/usr/local/bin/ollama` plus `/usr/local/lib/ollama` (dated Aug 15), run by systemd as user `ollama`.
- Settings live in **drop-in files**, which an upgrade does not overwrite: `context.conf` (`OLLAMA_CONTEXT_LENGTH=32768` since 2026-10-08; was 262144, backup `~/context.conf.bak-20261008`), `keepalive.conf` (`OLLAMA_KEEP_ALIVE=-1`, 2026-10-08), `host.conf` (`0.0.0.0:11434`), `maxloaded.conf` (`OLLAMA_MAX_LOADED_MODELS=3`, raised from 1 on 2026-10-07).
- Models: `/usr/share/ollama/.ollama/models`, 62 GB. The upgrade doesn't touch these files.
  - ornith-1.5:35b
  - qwen3.8:27b and qwen3.8-fixed:27b (same weights)
  - nemotron-3.5-lightning:30b
  - nomic-embed-text

## 4. Steps (owner-approved time, outside 02:00–05:00 UAE, not Sunday 07:00 when 419c reboots)

1. **Baseline:** note the version, `ollama list`, loaded models and free memory. Keep the latest exam scores for Ornith, Qwen3.8-fixed and Nemotron (strategy + referee) as the comparison.
2. **Backup for rollback:** `sudo tar -czf ~/ollama-0.32.13-backup.tgz /usr/local/bin/ollama /usr/local/lib/ollama /etc/systemd/system/ollama.service /etc/systemd/system/ollama.service.d`.
3. **Pause NexusHub's use of 419c** (provider off, so NexusHub uses its Mac fallbacks, logged). Tell the Manifold session the window time.
4. **Upgrade** with the official installer, pinned to a specific version (not "latest"): `curl -fsSL https://ollama.com/install.sh | OLLAMA_VERSION=0.35.x sh`. It replaces the binary and libraries and restarts the service.
5. **Check settings survived:** `systemctl show ollama -p Environment` must still show context 32768, keep-alive -1, host 0.0.0.0:11434, max loaded 3.
6. **Smoke test:**
   - `ollama --version`, `ollama list` (same 5 models)
   - one short generate per model
   - a NexusHub provider check
   - one call through `manifold.strategy_generation`
   - confirm v1.3's calls return 200 in the log
7. **Re-run exams** (strategy + referee) on Ornith, Qwen3.8-fixed and Nemotron. Scores and speed should match the baseline within noise. Re-measure memory with 3 models loaded (newer versions estimate memory differently).
8. **Re-enable** NexusHub's 419c provider. Record the result in `AUDIT-HANDOFF.md`.

**Expected downtime:** about 1–2 minutes for the restart, plus model reloads on first use (6–12 s each).

## 5. Rollback (if any check in 5–7 fails)

`sudo systemctl stop ollama && sudo tar -xzf ~/ollama-0.32.13-backup.tgz -C / && sudo systemctl daemon-reload && sudo systemctl start ollama`, then repeat step 6. Models and settings are untouched either way.

## 6. Decision for the owner

1. Upgrade only after a model that needs ≥ 0.35 wins a place in our exams (test it on the Mac first) — **recommended**; or
2. Upgrade proactively at a chosen time (suggest a weekday morning, e.g. 10:00 UAE), following §4.
