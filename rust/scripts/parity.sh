#!/bin/bash
# Runs a part's parity tests (existing TypeScript HTTP tests) against the Rust engine.
# Usage: rust/scripts/parity.sh 0     (from the repo root)
set -euo pipefail
cd "$(dirname "$0")/../.."
source ~/.cargo/env
cargo build --manifest-path rust/Cargo.toml -p nexushub-engine --features test-vault
case "${1:-0}" in
  0) NEXUSHUB_ENGINE=rust npx tsx --test \
       --test-name-pattern='S1: /api rejects requests without the admin token|S1: no wildcard CORS|O4: health is public JSON|O4: malformed JSON body|Kimi stays off when NEXUSHUB_LOCAL_ONLY' \
       tests/security.test.ts tests/safety.test.ts ;;
  *) echo "no parity list for part $1 yet"; exit 2 ;;
esac
