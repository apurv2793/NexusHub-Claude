# Model time benchmark: `manifold.strategy_generation`

Generated 2026-10-11 13:42 by `scripts/model-latency.py` (last 30 days). Every number comes from the timing log; "—" = not enough data. A model gets its own benchmark after 10 answered calls.

| Model | Calls | Answered | Timed out | Other failures | Average | Typical (median) | Slow (90%) | Slowest | Benchmark |
|---|---|---|---|---|---|---|---|---|---|
| `gemma4:31b` | 2 | 2 | 0 | 0 | 2.7 min | 2.7 min | 3.3 min | 3.5 min | needs 8 more answered calls |
| `ornith-1.5:35b` | 3 | 3 | 0 | 0 | 1.7 min | 43.8 s | 3.5 min | 4.1 min | needs 7 more answered calls |
| `qwen3.8:27b` | 2 | 2 | 0 | 0 | 7.5 s | 7.5 s | 9.3 s | 9.7 s | needs 8 more answered calls |

## Nights

| Night (UTC) | Model | Answered | Timed out | Average |
|---|---|---|---|---|
| 2026-10-07 | `ornith-1.5:35b` | 1 | 0 | 43.8 s |
| 2026-10-08 | `ornith-1.5:35b` | 1 | 0 | 14.5 s |
| 2026-10-11 | `gemma4:31b` | 2 | 0 | 2.7 min |
| 2026-10-11 | `ornith-1.5:35b` | 1 | 0 | 4.1 min |
| 2026-10-11 | `qwen3.8:27b` | 2 | 0 | 7.5 s |

Notes: the service deadline is in `config/model-registry.json` (services → `deadlineSeconds`). Rows before the timing log started come from kept call records and include answered calls only.
