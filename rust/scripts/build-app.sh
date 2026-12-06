#!/bin/bash
# Builds NexusHub-Rust.app: React screens (from this checkout's web/), Leptos screens, signed (ad-hoc) bundle.
# Never builds into web/dist (the live app serves that on main).
set -euo pipefail
cd "$(dirname "$0")/../.."
source ~/.cargo/env
npm --prefix web run -s build -- --outDir "$PWD/rust/target/react-dist" --emptyOutDir
(cd rust/ui && trunk build --release --public-url /r/)
(cd rust/app && cargo tauri build --bundles app)
APP=rust/target/release/bundle/macos/NexusHub-Rust.app
codesign --verify --deep --strict "$APP" && codesign -dv "$APP" 2>&1 | grep -E 'Signature|flags'
echo "Built $APP"
