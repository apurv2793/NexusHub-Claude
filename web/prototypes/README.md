# Prototypes

Each folder here is a front end served at `http://localhost:3200/proto/<folder>/` against the real API
(`/proto` lists them). Folders starting with `_` are shared, not prototypes.

- `_shared/nx.js`: the data layer every prototype uses (`window.nx`).
- `_shared/sample/fixtures.js`: sample data from the real server, secrets removed. Load it before
  `nx.js` to run a prototype with no server (e.g. in Claude Design); leave it out to go live.
- `starter/`: the smallest working prototype. Copy it to begin.

Contract (every screen, endpoint and rule): `docs/FRONTEND-API.md`. Plan: `docs/UI-MERGE-PLAN.md`.
