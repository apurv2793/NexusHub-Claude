# NexusHub Control Room

React + TypeScript + Vite + Tailwind UI for NexusHub. See the repo root README.

- `npm run dev` — dev server on :7100, proxying `/api` and `/v1` to the backend
  (`PORT`, default 3000). Normally started by `../scripts/start.sh`.
- `npm run build` — type-check and build to `dist/`, which the backend serves in
  production (`NODE_ENV=production`).

`src/components/ui/` holds shadcn/ui components that no view imports yet — see
`../docs/AUDIT-HANDOFF.md` (O3) for the keep-or-delete decision.
