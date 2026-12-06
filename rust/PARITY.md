# Rust ↔ TypeScript parity

Design: `docs/superpowers/specs/2026-12-06-rust-standalone-app-design.md` · Part 0 plan: `docs/superpowers/plans/2026-12-06-rust-part0-safe-foundation.md`

## Last TypeScript main synced
`b9c7ec8` — 419c and Inkling in chats: slow link tolerated, Inkling live with Mac guards (#272) — 6 Dec 2026

## How to run
`rust/scripts/parity.sh 0` (builds the engine with `test-vault`, runs the part's tests with `NEXUSHUB_ENGINE=rust`).
Rust's own tests: `cargo test --manifest-path rust/Cargo.toml -p nexushub-engine --features test-vault`.

## Tests passing on Rust (`NEXUSHUB_ENGINE=rust`)

| Part | Parity tests (TypeScript, by name) | On Rust | Rust unit tests |
|---|---|---|---|
| 0 Safe foundation | security: `S1: /api rejects requests without the admin token`, `S1: no wildcard CORS on /api; /v1 keeps it`, `O4: health is public JSON; unknown /api and /v1 paths are JSON 404`, `O4: malformed JSON body returns a JSON 400`; safety: `Kimi stays off when NEXUSHUB_LOCAL_ONLY is missing` | 5/5 pass (TS 5/5) | 27 pass |
| 1 Models and machines | spec §4; plus Part 0 leftovers below | — | — |
| 2 Chats and recipes | spec §4 | — | — |
| 3 Product services | spec §4 | — | — |
| 4 Exams, Wall, guides, rest | remaining HTTP tests | — | — |

TypeScript-only (import server internals or read TS source; covered by `cargo test` instead): 19 files plus `static.test.ts`.

## Known gaps (Part 0)
- Health lacks `brain`, `referee`, `phoneAlert` (Parts 1/4). Adds `engine: "rust"` and `audit {ok, problem}`.
- Moved to Part 1 (need `/api/v1/providers` or service keys): `S1: /api accepts the token (Bearer)…`, `S1: cookie login works…`,
  all of `sit.test.ts`, `rotate-key.test.ts`.
- `S1: refuses to boot on a network interface without a token` always runs the TypeScript server (it spawns tsx itself).
  Rust is stricter: it refuses any non-loopback HOST, token or not (config tests).
- Stricter than TypeScript by design: a token is always required (TS allows open access on loopback without one); wrong
  Host header → 403; cross-site Origin on /api → 403; CSP on every response (blocks external fonts/scripts in screens).
- React screens on the Rust engine: most pages show errors/empty until their endpoints are ported.
