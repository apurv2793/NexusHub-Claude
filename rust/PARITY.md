# Rust ↔ TypeScript parity

Design: `docs/superpowers/specs/2026-12-06-rust-standalone-app-design.md`

## Last TypeScript main synced
`b9c7ec8` — 419c and Inkling in chats: slow link tolerated, Inkling live with Mac guards (#272) — 6 Dec 2026

## Tests passing on Rust (`NEXUSHUB_ENGINE=rust`)

| Part | Target tests | Passing on Rust |
|---|---|---|
| 0 Safe foundation | security, safety, rotate-key, static, sit (to confirm in plan) | — (not started) |
| 1 Models and machines | see spec §4 | — |
| 2 Chats and recipes | see spec §4 | — |
| 3 Product services | see spec §4 | — |
| 4 Exams, Wall, guides, rest | remaining HTTP tests | — |

TypeScript-only (import server internals; covered by `cargo test` instead): 19 files, listed in the Part 0 plan.

## Known gaps
- None yet: no Rust code.
