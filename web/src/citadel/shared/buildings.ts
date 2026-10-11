// The 20 buildings: one per NexusHub screen (docs/CITADEL-MODULES.md Part B). Both worlds read this list:
// 3D places each at `hex` (axial q,r; spaced out ×2 on 2026-10-11, owner: one empty tile between neighbours); Pixel puts each in a room on `floor`. Names are always shown as
// "fantasy · plain" (honesty rule 6). `ready` = the interior works in this build; otherwise the building
// shows its placard and "opens in <phase>" with a link to its Studio twin.

export type Phase = 'P1' | 'P2' | 'P3' | 'P4';
/** Neighbourhoods by use (owner 2026-10-11: "easier usage placement"): daily ones nearest the castle. */
export type District = 'heart' | 'debate' | 'builders' | 'trade' | 'forge' | 'civic';

export const DISTRICTS: Record<District, { name: string; plain: string; use: string }> = {
  heart: { name: 'The Keep', plain: 'Home', use: 'every visit' },
  debate: { name: 'Arena Quarter', plain: 'Debates and answers', use: 'daily' },
  builders: { name: 'Guild Quarter', plain: 'Panels and their design', use: 'weekly' },
  trade: { name: 'Harbour Quarter', plain: 'Services, APIs, queue, batches', use: 'weekly' },
  forge: { name: 'Forge Quarter', plain: 'Models, exams, training, machines', use: 'weekly' },
  civic: { name: 'Gate Quarter', plain: 'Calendar and settings', use: 'rarely' },
};

export type PixelFloor = 'basement' | 'gate' | 'messenger' | 'forge' | 'armoury' | 'workshop' | 'guild' | 'roof' | 'arena';

export interface Building {
  id: string; // 'b01' … 'b20' (also the art slot name: /citadel/art/<id>.webp|.glb)
  fantasy: string;
  plain: string;
  district: District;
  phase: Phase;
  /** What the outside shows, from live data. */
  outside: string;
  /** What the interior does (full spec: CITADEL-MODULES.md). */
  inside: string;
  /** 3D placement, axial hex coordinates. Several hexes = one building per entity (guild halls, smithies). */
  hex: Array<[number, number]>;
  floor: PixelFloor;
  /** Studio / Control Room screen to cross-check against (D6). */
  twin: { label: string; href: string };
  /** Every /api/v1 call this building's interior uses ("METHOD /path", ":x" = any segment). The coverage test
   *  checks that every call the old screens made lives in some building, and that each exists on the server. */
  endpoints: string[];
  /** Old-UI features that live here (from the merge plan). */
  was: string[];
  /** Interior works in this build (P0: the prototype's working panels). */
  ready?: boolean;
}

export const BUILDINGS: Building[] = [
  { id: 'b01', fantasy: 'Oracle Keep', plain: 'Home', district: 'heart', phase: 'P1', hex: [[0, 0]], floor: 'roof',
    outside: 'Orb glow = system health; banner names any offline machine',
    inside: 'Status, setup, ask the panel, needs you, running now, last answers',
    twin: { label: 'Studio · Home', href: '/studio' }, endpoints: ['GET /system/health', 'GET /system/monitor', 'GET /providers', 'GET /workflows', 'POST /templates/:id/instantiate', 'POST /workflows/:id/respond'],
    was: ['Home (Studio)', 'Top status bar (Control Room)', 'Advisor voice (new)'], ready: true },
  { id: 'b02', fantasy: 'Arena', plain: 'Live debate', district: 'debate', phase: 'P1', hex: [[11, 0]], floor: 'arena',
    outside: 'Heroes duel; crowd = rounds done; “!” when agents ask you',
    inside: 'Turns, model that answered, round agreement + source, votes; start, pause, stop, answer',
    twin: { label: 'Studio · Debate detail', href: '/studio/runs' }, endpoints: ['GET /workflows/:id', 'GET /workflows/:id/stream', 'POST /workflows/:id/start', 'POST /workflows/:id/pause', 'POST /workflows/:id/cancel', 'POST /workflows/:id/respond'],
    was: ['Debate detail (Studio)', 'Run · watch live (Control Room)', 'Start · pause · stop (Studio + legacy)', 'Needs you (Studio)'], ready: true },
  { id: 'b03', fantasy: 'Quest Board', plain: 'Debates list', district: 'debate', phase: 'P1', hex: [[4, -1]], floor: 'arena',
    outside: 'Pinned notices: red = needs you, blue = running',
    inside: 'Tabs with counts, search, open, delete',
    twin: { label: 'Studio · Debates', href: '/studio/runs' }, endpoints: ['GET /workflows', 'DELETE /workflows/:id'],
    was: ['Debates list (Studio)', 'Build · workflow list (Control Room)'] },
  { id: 'b04', fantasy: 'Trophy Hall', plain: 'Answers', district: 'debate', phase: 'P1', hex: [[7, 1]], floor: 'guild',
    outside: 'A chest per finished debate; glows 24 h when new',
    inside: 'Verdict + source, answer, measured analytics, rate, export, copy, publish, save as panel',
    twin: { label: 'Studio · Debate detail', href: '/studio/runs' }, endpoints: ['GET /workflows/:id', 'POST /workflows/:id/rating', 'POST /published-apis', 'POST /workflows/:id/promote-to-template'],
    was: ['Answer / verdict (Studio)', 'Export report · rate (legacy + Studio)', 'Analytics charts (legacy)'], ready: true },
  { id: 'b05', fantasy: 'Guild Halls', plain: 'Panels', district: 'builders', phase: 'P2', hex: [[-2, -2], [-5, -2], [-8, -2], [-11, -2]], floor: 'guild',
    outside: 'A hall per panel, banner in its colour, heroes idle inside',
    inside: 'What it’s for, agents and seats, track record, versions, start a debate',
    twin: { label: 'Studio · Panels', href: '/studio/library' }, endpoints: ['GET /templates', 'GET /templates/:id', 'POST /templates/:id/instantiate'],
    was: ['Panels (Studio)'], ready: true },
  { id: 'b06', fantasy: 'Recruiting Hall', plain: 'Panel editor', district: 'builders', phase: 'P2', hex: [[-4, 2]], floor: 'workshop',
    outside: 'Notice of the last panel changed; scaffolding while a draft is unsaved',
    inside: 'Settings · Agents · Example · Contract; create, quick draft, advisor, edit, copy, evolve',
    twin: { label: 'Control Room · Design', href: '/' }, endpoints: ['POST /templates', 'PUT /templates/:id', 'DELETE /templates/:id', 'POST /templates/generate-from-prompt', 'POST /advisor/refine-template'],
    was: ['Design · panel editor (Control Room)'] },
  { id: 'b07', fantasy: 'War Table', plain: 'Visual flow editor', district: 'builders', phase: 'P2', hex: [[-7, 2]], floor: 'workshop',
    outside: 'Pieces on the map table mirror the panel last opened',
    inside: 'Pieces, round lanes, speaking order, typed arrows, auto-arrange, zoom; run or save',
    twin: { label: 'Control Room · Canvas', href: '/' }, endpoints: ['GET /providers', 'POST /workflows', 'PUT /templates/:id'],
    was: ['Canvas (Control Room + legacy)'] },
  { id: 'b08', fantasy: 'Seer’s Tower', plain: 'Advisor', district: 'builders', phase: 'P2', hex: [[-10, 2]], floor: 'workshop',
    outside: 'Crystal pulses while the advisor works',
    inside: 'Design from a goal, improve, tests, API review; accept, reject, open in editor',
    twin: { label: 'Control Room · Advisor', href: '/' }, endpoints: ['POST /advisor/design', 'POST /advisor/refine', 'POST /advisor/refine-template', 'POST /advisor/testgen', 'POST /advisor/publish-review', 'GET /advisor/sessions', 'GET /advisor/sessions/:id', 'POST /advisor/sessions/:id/suggestions/:sid/accept', 'POST /advisor/sessions/:id/suggestions/:sid/reject'],
    was: ['Advisor dock (Control Room)'] },
  { id: 'b09', fantasy: 'Courier Station', plain: 'Request queue', district: 'trade', phase: 'P3', hex: [[-2, 10]], floor: 'messenger',
    outside: 'A courier on the road per running request',
    inside: 'Requests with status; dispatch; cancel',
    twin: { label: 'Studio · Debates', href: '/studio/runs' }, endpoints: ['GET /orchestrator/requests', 'POST /orchestrator/dispatch', 'POST /orchestrator/requests/:id/cancel'],
    was: ['Queue (legacy)'] },
  { id: 'b10', fantasy: 'Caravan Yard', plain: 'Batches', district: 'trade', phase: 'P3', hex: [[7, 4]], floor: 'messenger',
    outside: 'Caravans; cargo loaded = tasks done',
    inside: 'Create, start, pause, reset, delete; task progress',
    twin: { label: 'Studio · Debates', href: '/studio/runs' }, endpoints: ['GET /orchestrator/batches', 'POST /orchestrator/batches', 'DELETE /orchestrator/batches/:id', 'POST /orchestrator/batches/:id/start', 'POST /orchestrator/batches/:id/pause', 'POST /orchestrator/batches/:id/reset'],
    was: ['Batches (legacy)'] },
  { id: 'b11', fantasy: 'Embassy', plain: 'Services', district: 'trade', phase: 'P3', hex: [[4, 4]], floor: 'messenger',
    outside: 'A flag per product; a desk per service',
    inside: 'Served by, rules, use, recent calls, how to call, caller keys, training download',
    twin: { label: 'Studio · Services', href: '/studio/services' }, endpoints: ['GET /services/overview', 'GET /services/:id/calls/stats', 'GET /services/keys', 'POST /services/:id/keys', 'DELETE /services/keys/:id', 'GET /services/:id/training-export'],
    was: ['Services (Studio)'] },
  { id: 'b12', fantasy: 'Harbour', plain: 'Published APIs', district: 'trade', phase: 'P3', hex: [[1, 9]], floor: 'messenger',
    outside: 'A ship per API; sails up = accepting calls',
    inside: 'Publish, on/off, limits, rotate key, delete, contract tests, how to call',
    twin: { label: 'Studio · APIs', href: '/studio/apis' }, endpoints: ['GET /published-apis', 'POST /published-apis', 'PUT /published-apis/:id', 'DELETE /published-apis/:id', 'POST /published-apis/:id/rotate-key', 'GET /published-apis/:id/contract-tests', 'POST /published-apis/:id/contract-tests/run', 'GET /published-apis/:id/openapi.json'],
    was: ['APIs (Studio)', 'Publish (Control Room)'] },
  { id: 'b13', fantasy: 'Armoury', plain: 'Models & seats', district: 'forge', phase: 'P4', hex: [[8, -12]], floor: 'armoury',
    outside: 'A weapon per model; lit = loaded; lock = reserved',
    inside: 'Model register, seat board, role locks, trained layers',
    twin: { label: 'Studio · Models', href: '/studio/models' }, endpoints: ['GET /model-register', 'GET /model-platform', 'GET /deployments'],
    was: ['Models (Studio)'] },
  { id: 'b14', fantasy: 'Proving Grounds', plain: 'Exam board', district: 'forge', phase: 'P4', hex: [[11, -6]], floor: 'arena',
    outside: 'A training dummy per exam; struck while one runs',
    inside: 'Exam cards with results per model; run an exam',
    twin: { label: 'Studio · Exam board', href: '/studio/models' }, endpoints: ['GET /exams', 'POST /exams/:useCase/runs', 'GET /exams/runs/:id'],
    was: ['Exam board (Studio)'] },
  { id: 'b15', fantasy: 'Mine', plain: 'Model catalog', district: 'forge', phase: 'P4', hex: [[10, -20]], floor: 'basement',
    outside: 'An ore cart per candidate model',
    inside: 'Candidates, fit per machine, install command, “as of” dates',
    twin: { label: 'Control Room · Models', href: '/' }, endpoints: ['GET /catalog/models'],
    was: ['Repository · catalog (Control Room)'] },
  { id: 'b16', fantasy: 'Alchemist’s Lab', plain: 'Training & versions', district: 'forge', phase: 'P4', hex: [[2, -12]], floor: 'armoury',
    outside: 'Flasks bubble while a shadow test runs',
    inside: 'Trained versions, shadow results, deployments; promote, roll back',
    twin: { label: 'Studio · Models', href: '/studio/models' }, endpoints: ['GET /training/versions', 'GET /training/shadow', 'GET /deployments', 'POST /deployments/:key/promote', 'POST /deployments/:key/rollback'],
    was: ['Training & versions (new)'] },
  { id: 'b17', fantasy: 'Smithies', plain: 'Machines & load', district: 'forge', phase: 'P4', hex: [[0, -8], [-3, -8], [-6, -8]], floor: 'forge',
    outside: 'A forge per machine; fire = real memory load',
    inside: 'Machines, ping, benchmark, load, calls per model; free GPU, unload',
    twin: { label: 'Studio · Fleet', href: '/studio/fleet' }, endpoints: ['GET /tailscale/nodes', 'POST /tailscale/nodes', 'DELETE /tailscale/nodes/:id', 'POST /tailscale/nodes/:id/refresh', 'POST /tailscale/nodes/:id/ping', 'POST /tailscale/nodes/:id/benchmark', 'POST /tailscale/nodes/:id/purge-vram', 'GET /fleet/load', 'POST /system/providers/:id/unload', 'POST /system/benchmark'],
    was: ['Fleet · machines (Studio)', 'Memory & load · free GPU (legacy)'], ready: true },
  { id: 'b18', fantasy: 'Bellows House', plain: 'Model providers', district: 'forge', phase: 'P4', hex: [[3, -9]], floor: 'forge',
    outside: 'A bellows per provider; pumping = online',
    inside: 'Add, edit, test, remove, check all',
    twin: { label: 'Studio · Fleet', href: '/studio/fleet' }, endpoints: ['GET /providers', 'POST /providers', 'PUT /providers/:id', 'DELETE /providers/:id', 'POST /providers/:id/test', 'POST /providers/refresh-all'],
    was: ['Model providers (Studio)'] },
  { id: 'b19', fantasy: 'Clock Tower', plain: 'Calendar', district: 'civic', phase: 'P4', hex: [[-5, 7]], floor: 'roof',
    outside: 'Clock shows time to the next booking; bell before a window',
    inside: 'Who is up now, bookings, recurring windows',
    twin: { label: 'Calendar (API)', href: '/api/v1/calendar' }, endpoints: ['GET /calendar'],
    was: ['Calendar (new)'] },
  { id: 'b20', fantasy: 'Gatehouse', plain: 'Settings', district: 'civic', phase: 'P4', hex: [[-6, 12]], floor: 'gate',
    outside: 'Gate open = signed in',
    inside: 'Sign in/out, version, saving health, sound, 3D↔Pixel, list view',
    twin: { label: 'Studio · Settings', href: '/studio/settings' }, endpoints: ['GET /auth/status', 'POST /auth/login', 'POST /auth/logout', 'GET /system/health'],
    was: ['Settings (Studio)'] },
];

export const buildingById = (id: string) => BUILDINGS.find((b) => b.id === id);

/** Art slot URLs, in priority order: a real model, then a painted cut-out. None = KayKit stand-in or placard. */
export const artSlots = (id: string) => [`/citadel/art/${id}.glb`, `/citadel/art/${id}.webp`];
