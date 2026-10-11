// The 20 buildings: one per NexusHub screen (docs/CITADEL-MODULES.md Part B). Both worlds read this list:
// 3D places each at `hex` (axial q,r; spaced out ×2 on 2026-10-11, owner: one empty tile between neighbours); Pixel puts each in a room on `floor`. Names are always shown as
// "fantasy · plain" (honesty rule 6). `ready` = the interior works in this build; otherwise the building
// shows its placard and "opens in <phase>" with a link to its Studio twin.

export type Phase = 'P1' | 'P2' | 'P3' | 'P4';
export type PixelFloor = 'basement' | 'gate' | 'messenger' | 'forge' | 'armoury' | 'workshop' | 'guild' | 'roof' | 'arena';

export interface Building {
  id: string; // 'b01' … 'b20' (also the art slot name: /citadel/art/<id>.webp|.glb)
  fantasy: string;
  plain: string;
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
  /** Old-UI features that live here (from the merge plan). */
  was: string[];
  /** Interior works in this build (P0: the prototype's working panels). */
  ready?: boolean;
}

export const BUILDINGS: Building[] = [
  { id: 'b01', fantasy: 'Oracle Keep', plain: 'Home', phase: 'P1', hex: [[0, 0]], floor: 'roof',
    outside: 'Orb glow = system health; banner names any offline machine',
    inside: 'Status, setup, ask the panel, needs you, running now, last answers',
    twin: { label: 'Studio · Home', href: '/studio' }, was: ['Home (Studio)', 'Top status bar (Control Room)', 'Advisor voice (new)'], ready: true },
  { id: 'b02', fantasy: 'Arena', plain: 'Live debate', phase: 'P1', hex: [[8, -4]], floor: 'arena',
    outside: 'Heroes duel; crowd = rounds done; “!” when agents ask you',
    inside: 'Turns, model that answered, round agreement + source, votes; start, pause, stop, answer',
    twin: { label: 'Studio · Debate detail', href: '/studio/runs' }, was: ['Debate detail (Studio)', 'Run · watch live (Control Room)', 'Start · pause · stop (Studio + legacy)', 'Needs you (Studio)'], ready: true },
  { id: 'b03', fantasy: 'Quest Board', plain: 'Debates list', phase: 'P1', hex: [[2, 0]], floor: 'arena',
    outside: 'Pinned notices: red = needs you, blue = running',
    inside: 'Tabs with counts, search, open, delete',
    twin: { label: 'Studio · Debates', href: '/studio/runs' }, was: ['Debates list (Studio)', 'Build · workflow list (Control Room)'] },
  { id: 'b04', fantasy: 'Trophy Hall', plain: 'Answers', phase: 'P1', hex: [[-4, 4]], floor: 'guild',
    outside: 'A chest per finished debate; glows 24 h when new',
    inside: 'Verdict + source, answer, measured analytics, rate, export, copy, publish, save as panel',
    twin: { label: 'Studio · Debate detail', href: '/studio/runs' }, was: ['Answer / verdict (Studio)', 'Export report · rate (legacy + Studio)', 'Analytics charts (legacy)'], ready: true },
  { id: 'b05', fantasy: 'Guild Halls', plain: 'Panels', phase: 'P2', hex: [[-8, 6], [-6, 6], [-4, 6], [-2, 6]], floor: 'guild',
    outside: 'A hall per panel, banner in its colour, heroes idle inside',
    inside: 'What it’s for, agents and seats, track record, versions, start a debate',
    twin: { label: 'Studio · Panels', href: '/studio/library' }, was: ['Panels (Studio)'], ready: true },
  { id: 'b06', fantasy: 'Recruiting Hall', plain: 'Panel editor', phase: 'P2', hex: [[-4, -2]], floor: 'workshop',
    outside: 'Notice of the last panel changed; scaffolding while a draft is unsaved',
    inside: 'Settings · Agents · Example · Contract; create, quick draft, advisor, edit, copy, evolve',
    twin: { label: 'Control Room · Design', href: '/' }, was: ['Design · panel editor (Control Room)'] },
  { id: 'b07', fantasy: 'War Table', plain: 'Visual flow editor', phase: 'P2', hex: [[-6, -2]], floor: 'workshop',
    outside: 'Pieces on the map table mirror the panel last opened',
    inside: 'Pieces, round lanes, speaking order, typed arrows, auto-arrange, zoom; run or save',
    twin: { label: 'Control Room · Canvas', href: '/' }, was: ['Canvas (Control Room + legacy)'] },
  { id: 'b08', fantasy: 'Seer’s Tower', plain: 'Advisor', phase: 'P2', hex: [[-2, -2]], floor: 'workshop',
    outside: 'Crystal pulses while the advisor works',
    inside: 'Design from a goal, improve, tests, API review; accept, reject, open in editor',
    twin: { label: 'Control Room · Advisor', href: '/' }, was: ['Advisor dock (Control Room)'] },
  { id: 'b09', fantasy: 'Courier Station', plain: 'Request queue', phase: 'P3', hex: [[-8, 2]], floor: 'messenger',
    outside: 'A courier on the road per running request',
    inside: 'Requests with status; dispatch; cancel',
    twin: { label: 'Studio · Debates', href: '/studio/runs' }, was: ['Queue (legacy)'] },
  { id: 'b10', fantasy: 'Caravan Yard', plain: 'Batches', phase: 'P3', hex: [[-10, 4]], floor: 'messenger',
    outside: 'Caravans; cargo loaded = tasks done',
    inside: 'Create, start, pause, reset, delete; task progress',
    twin: { label: 'Studio · Debates', href: '/studio/runs' }, was: ['Batches (legacy)'] },
  { id: 'b11', fantasy: 'Embassy', plain: 'Services', phase: 'P3', hex: [[-6, 4]], floor: 'messenger',
    outside: 'A flag per product; a desk per service',
    inside: 'Served by, rules, use, recent calls, how to call, caller keys, training download',
    twin: { label: 'Studio · Services', href: '/studio/services' }, was: ['Services (Studio)'] },
  { id: 'b12', fantasy: 'Harbour', plain: 'Published APIs', phase: 'P3', hex: [[2, 4]], floor: 'messenger',
    outside: 'A ship per API; sails up = accepting calls',
    inside: 'Publish, on/off, limits, rotate key, delete, contract tests, how to call',
    twin: { label: 'Studio · APIs', href: '/studio/apis' }, was: ['APIs (Studio)', 'Publish (Control Room)'] },
  { id: 'b13', fantasy: 'Armoury', plain: 'Models & seats', phase: 'P4', hex: [[-2, -6]], floor: 'armoury',
    outside: 'A weapon per model; lit = loaded; lock = reserved',
    inside: 'Model register, seat board, role locks, trained layers',
    twin: { label: 'Studio · Models', href: '/studio/models' }, was: ['Models (Studio)'] },
  { id: 'b14', fantasy: 'Proving Grounds', plain: 'Exam board', phase: 'P4', hex: [[6, -8]], floor: 'arena',
    outside: 'A training dummy per exam; struck while one runs',
    inside: 'Exam cards with results per model; run an exam',
    twin: { label: 'Studio · Exam board', href: '/studio/models' }, was: ['Exam board (Studio)'] },
  { id: 'b15', fantasy: 'Mine', plain: 'Model catalog', phase: 'P4', hex: [[4, -8]], floor: 'basement',
    outside: 'An ore cart per candidate model',
    inside: 'Candidates, fit per machine, install command, “as of” dates',
    twin: { label: 'Control Room · Models', href: '/' }, was: ['Repository · catalog (Control Room)'] },
  { id: 'b16', fantasy: 'Alchemist’s Lab', plain: 'Training & versions', phase: 'P4', hex: [[-4, -4]], floor: 'armoury',
    outside: 'Flasks bubble while a shadow test runs',
    inside: 'Trained versions, shadow results, deployments; promote, roll back',
    twin: { label: 'Studio · Models', href: '/studio/models' }, was: ['Training & versions (new)'] },
  { id: 'b17', fantasy: 'Smithies', plain: 'Machines & load', phase: 'P4', hex: [[2, -6], [4, -6], [0, -6]], floor: 'forge',
    outside: 'A forge per machine; fire = real memory load',
    inside: 'Machines, ping, benchmark, load, calls per model; free GPU, unload',
    twin: { label: 'Studio · Fleet', href: '/studio/fleet' }, was: ['Fleet · machines (Studio)', 'Memory & load · free GPU (legacy)'], ready: true },
  { id: 'b18', fantasy: 'Bellows House', plain: 'Model providers', phase: 'P4', hex: [[2, -4]], floor: 'forge',
    outside: 'A bellows per provider; pumping = online',
    inside: 'Add, edit, test, remove, check all',
    twin: { label: 'Studio · Fleet', href: '/studio/fleet' }, was: ['Model providers (Studio)'] },
  { id: 'b19', fantasy: 'Clock Tower', plain: 'Calendar', phase: 'P4', hex: [[-2, 2]], floor: 'roof',
    outside: 'Clock shows time to the next booking; bell before a window',
    inside: 'Who is up now, bookings, recurring windows',
    twin: { label: 'Calendar (API)', href: '/api/v1/calendar' }, was: ['Calendar (new)'] },
  { id: 'b20', fantasy: 'Gatehouse', plain: 'Settings', phase: 'P4', hex: [[0, 8]], floor: 'gate',
    outside: 'Gate open = signed in',
    inside: 'Sign in/out, version, saving health, sound, 3D↔Pixel, list view',
    twin: { label: 'Studio · Settings', href: '/studio/settings' }, was: ['Settings (Studio)'] },
];

export const buildingById = (id: string) => BUILDINGS.find((b) => b.id === id);

/** Art slot URLs, in priority order: a real model, then a painted cut-out. None = KayKit stand-in or placard. */
export const artSlots = (id: string) => [`/citadel/art/${id}.glb`, `/citadel/art/${id}.webp`];
