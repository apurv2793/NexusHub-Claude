# NexusHub Control Room

React + TypeScript + Vite + Tailwind UI for NexusHub. See the repo root README.

- `npm run dev` — dev server on :7100, proxying `/api` and `/v1` to the backend
  (`PORT`, default 3000). Normally started by `../scripts/start.sh`.
- `npm run build` — type-check and build to `dist/`, which the backend serves in
  production (`NODE_ENV=production`).

Two UIs live here: the Control Room (`src/App.tsx`, at `/`) and Studio
(`src/studio/`, at `/studio`, loaded on demand). Studio is built on the shadcn/ui
components in `src/components/ui/` (kept by owner decision). Those components were
generated for Tailwind v4 and converted to the v3 syntax this project uses — a
static test guards against v4-only classes creeping back.
