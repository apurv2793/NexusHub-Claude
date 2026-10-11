// Static pixel-art painter for the Pixel Citadel (the mobile world): a side-on cross-section of the tower,
// one ROOM per building (shared/buildings.ts `floor`), plus the arena outside. Ported from
// web/prototypes/citadel/pixel-world.js and reworked from 6 floors to 7 floors + a basement.
// Everything painted here is looks only. Live state (fire, banners, chests, ships…) is drawn by the engine.

export const GROUND = 640, FH = 112, NF = 7, WALL = 16, SW = 88;
/** Tower interior x range; rooms sit between the two stairwells (RX0…RX1). */
export const TX0 = 200, TX1 = 920, RX0 = TX0 + SW, RX1 = TX1 - SW;
export const AX0 = TX1 + 194, AX1 = AX0 + 600, WW = AX1 + 310, WTOP = -440, WBOT = 800;
export const line = (i) => GROUND - FH * i;
export const TOP = line(NF);
export const MINE = { y0: GROUND + 10, y1: GROUND + 122 };

/** Floors bottom → top (index = floor number). The basement (Mine) is below floor 0. */
export const FLOORS = [
  { key: 'gate', name: 'Gatehouse' },
  { key: 'messenger', name: 'Messenger Post' },
  { key: 'forge', name: 'The Forge' },
  { key: 'armoury', name: 'Armoury' },
  { key: 'workshop', name: 'Workshop' },
  { key: 'guild', name: 'Guild Halls' },
  { key: 'roof', name: 'Oracle Keep' },
];
export const GUILD_FLOOR = 5;

/** Stairs from floor k up to k+1; they alternate sides inside the two stairwells. */
export const stair = (k) => (k % 2 === 0
  ? { bx: TX1 - 12, tx: TX1 - 80, by: line(k), ty: line(k + 1) }
  : { bx: TX0 + 12, tx: TX0 + 80, by: line(k), ty: line(k + 1) });

const room = (id, f, x0, x1) => ({ id, f, x0, x1, y0: line(f + 1) + 8, y1: line(f) });
/** Every building that is a room in the tower (x0…x1 floor span, y0 ceiling, y1 floor). */
export const ROOMS = [
  { id: 'b15', f: -1, x0: TX0, x1: TX1, y0: MINE.y0, y1: MINE.y1 },
  room('b20', 0, RX0, RX1),
  room('b09', 1, RX0, RX0 + 136), room('b10', 1, RX0 + 136, RX0 + 272), room('b11', 1, RX0 + 272, RX0 + 408), room('b12', 1, RX0 + 408, RX1),
  room('b17', 2, RX0, RX0 + 352), room('b18', 2, RX0 + 352, RX1),
  room('b13', 3, RX0, RX0 + 272), room('b16', 3, RX0 + 272, RX1),
  room('b06', 4, RX0, RX0 + 181), room('b07', 4, RX0 + 181, RX0 + 363), room('b08', 4, RX0 + 363, RX1),
  room('b05', 5, RX0, RX0 + 352), room('b04', 5, RX0 + 352, RX1),
  room('b01', 6, RX0, RX0 + 272), room('b19', 6, RX0 + 272, RX1),
];
export const roomOf = (id) => ROOMS.find((r) => r.id === id);

// Live-state anchors (the engine draws on these).
export const FURN = [RX0 + 64, RX0 + 176, RX0 + 288];
export const BANNERS = [RX0 + 44, RX0 + 132, RX0 + 220, RX0 + 308];
export const BANNER_Y = line(GUILD_FLOOR + 1) + 38;
export const BCOL = ['#3b82f6', '#ef4444', '#22c55e', '#eab308'];
export const CHEST_X = (i) => RX0 + 370 + i * 21;
export const BELLOWS_X = (i) => RX0 + 380 + i * 42;
export const RACK_X = (i) => RX0 + 36 + i * 22;
export const LETTER_X = (i) => RX0 + 22 + i * 12;
export const ORB = { x: RX0 + 136, y: TOP - 52 };
export const CLOCK = { x: RX0 + 408, y: TOP - 60, r: 15 };
export const PENDULUM = { x: RX0 + 408, y: line(7) + 40 };
export const HARBOUR = { x: RX0 + 476, y: line(1) - 74, w: 96, h: 46 };
export const PORTCULLIS = { x: (RX0 + RX1) / 2, w: 60, h: 68 };
export const BOARD = { x: AX0 - 62, y: GROUND - 76, w: 68, h: 44 };
export const DUMMIES = [AX1 + 84, AX1 + 144, AX1 + 204];
/** Outdoor buildings: pick boxes [x0, y0, x1, y1] and where their wall sign hangs. */
export const SPOTS = {
  b02: { box: [AX0, GROUND - 170, AX1, GROUND], sign: { cx: (AX0 + AX1) / 2, y: GROUND - 200, maxW: 300 } },
  b03: { box: [BOARD.x - 40, GROUND - 92, BOARD.x + 40, GROUND], sign: { cx: BOARD.x, y: GROUND - 116, maxW: 120 } },
  b14: { box: [AX1 + 40, GROUND - 92, AX1 + 250, GROUND], sign: { cx: DUMMIES[1], y: GROUND - 112, maxW: 190 } },
};
/** Wall torches (stairwells) and room lamps: [x, y]. */
export const TORCHES = Array.from({ length: NF }, (_, i) => [[TX0 + 22, line(i) - 62], [TX1 - 22, line(i) - 62]]).flat();
export const LAMPS = ROOMS.filter((r) => r.id !== 'b17' && r.id !== 'b15').map((r) => [(r.x0 + r.x1) / 2 + ((r.x1 - r.x0) > 300 ? 60 : 0), r.y0 + 38]);
export const MINE_LAMPS = [[TX0 + 150, MINE.y1 - 64], [(TX0 + TX1) / 2, MINE.y1 - 64], [TX1 - 150, MINE.y1 - 64]];

function rng(s) { return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
const tint = (hex, k) => { const n = parseInt(hex.slice(1), 16); const f = (v) => Math.max(0, Math.min(255, Math.round(v * k))); return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`; };
export const FONT = '8px Silkscreen, monospace';

/**
 * Paint the static world once. `nMach` = furnaces to build (one per machine); `art` = Map(id → canvas)
 * of colour-reduced reference images that replace a room's painted dressing as its backdrop.
 */
export function paintWorld({ nMach = 0, art = new Map() } = {}) {
  const R = rng(11);
  const c = document.createElement('canvas'); c.width = WW; c.height = WBOT - WTOP;
  const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.translate(0, -WTOP);
  const rect = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
  const disc = (x, y, r, col) => { g.fillStyle = col; g.beginPath(); g.arc(Math.round(x), Math.round(y), r, 0, Math.PI * 2); g.fill(); };
  const bricks = (x, y, w, h, base, mortar, bw = 16, bh = 8) => { rect(x, y, w, h, mortar); for (let j = 0; j * bh < h; j++) for (let i = -1; i * bw < w; i++) { const bx = x + i * bw + (j % 2 ? bw / 2 : 0); const x0 = Math.max(x, bx + 1), x1 = Math.min(x + w, bx + bw - 1); if (x1 <= x0) continue; const hh = Math.min(bh - 1, y + h - (y + j * bh + 1)); rect(x0, y + j * bh + 1, x1 - x0, hh, tint(base, 0.86 + R() * 0.24)); if (R() < 0.3) rect(x0 + 1, y + j * bh + 1, 2, 1, tint(base, 1.25)); } };
  const planks = (x, y, w, h) => { rect(x, y, w, h, '#4a3020'); for (let j = 0; j < h; j += 3) rect(x, y + j, w, 2, tint('#7a5232', 0.85 + R() * 0.3)); for (let i = x + 20; i < x + w; i += 40 + R() * 20) rect(i, y, 1, h, '#3a2416'); rect(x, y, w, 1, '#9a6c44'); };
  const table = (x, y, w, top = '#6e4a2e') => { rect(x, y, w, 5, top); rect(x, y + 5, w, 1, '#3a2416'); };
  const legs = (x, y, w, fy) => { rect(x + 3, y + 5, 4, fy - y - 5, '#4a3020'); rect(x + w - 7, y + 5, 4, fy - y - 5, '#4a3020'); };

  // ── ground and strata ──
  for (let x = 0; x < WW; x += 2) { const sand = x > AX0 - 10 && x < AX1 + 10; rect(x, GROUND, 2, WBOT - GROUND, sand ? '#a8834e' : '#5a3f2a'); }
  for (let i = 0; i < 2200; i++) { const x = R() * WW, y = GROUND + 8 + R() * (WBOT - GROUND - 8); rect(x, y, 2 + R() * 3, 2, R() < 0.5 ? '#4a3220' : '#6e5038'); }
  for (let x = 0; x < WW; x++) { const sand = x > AX0 - 10 && x < AX1 + 10; if (sand) { rect(x, GROUND, 1, 6, R() < 0.2 ? '#e0c088' : '#c9a66b'); continue; } if (x > TX0 - WALL - 8 && x < TX1 + WALL + 8) continue; rect(x, GROUND, 1, 5, R() < 0.25 ? '#8fbf4f' : '#5f8f3a'); if (R() < 0.35) rect(x, GROUND - 1 - Math.floor(R() * 4), 1, 2, R() < 0.5 ? '#7aab45' : '#5f8f3a'); }

  // ── tower shell: back wall, side walls, foundation ──
  bricks(TX0, TOP + 8, TX1 - TX0, GROUND - TOP - 8, '#3b3548', '#26222f', 20, 10);
  bricks(TX0 - WALL, TOP - 4, WALL, MINE.y1 - TOP + 12, '#6b6578', '#3e3a4a'); bricks(TX1, TOP - 4, WALL, MINE.y1 - TOP + 12, '#6b6578', '#3e3a4a');
  bricks(TX0 - WALL - 6, GROUND - 20, WALL + 6, 20, '#57516a', '#34303f', 24, 8); bricks(TX1, GROUND - 20, WALL + 6, 20, '#57516a', '#34303f', 24, 8);

  // ── basement: the Mine ──
  rect(TX0, GROUND, TX1 - TX0, MINE.y0 - GROUND, '#3a2a1e'); planks(TX0, GROUND, TX1 - TX0, 4);
  bricks(TX0, MINE.y0, TX1 - TX0, MINE.y1 - MINE.y0, '#2e2620', '#1c1612', 22, 11);
  rect(TX0, MINE.y1, TX1 - TX0, 8, '#2a1e16');

  // per-room back-wall tints so neighbouring rooms read as separate places
  const WALLTINT = { b20: '#5a4a6a', b09: '#4a5068', b10: '#5a4a3a', b11: '#3e4f6e', b12: '#2f5260', b17: '#5a3430', b18: '#4e3a30', b13: '#4a4a52', b16: '#3e5242', b06: '#5a4a32', b07: '#4a5236', b08: '#3e3a62', b05: '#4e3a5a', b04: '#5e4a26', b01: '#2e3a5e', b19: '#4e4a42', b15: '#3a2e22' };
  for (const r of ROOMS) { g.globalAlpha = 0.34; rect(r.x0, r.y0, r.x1 - r.x0, r.y1 - r.y0, WALLTINT[r.id] || '#444'); g.globalAlpha = 1; }

  // ── slabs, stairs, stairwell dividers ──
  for (let i = 1; i <= NF; i++) {
    const y = line(i);
    if (i < NF) { const s = stair(i - 1); const h0 = Math.min(s.bx, s.tx) - 4, h1 = Math.max(s.bx, s.tx) + 4; planks(TX0, y, h0 - TX0, 8); planks(h1, y, TX1 - h1, 8); }
  }
  for (let k = 0; k < NF - 1; k++) {
    const s = stair(k), n = 14;
    for (let j = 0; j < n; j++) { const x = s.bx + (s.tx - s.bx) * j / n, y = s.by - (s.by - s.ty) * (j + 1) / n; planks(Math.min(x, x + (s.tx - s.bx) / n) - 2, y, Math.abs(s.tx - s.bx) / n + 6, 4); }
    rect(Math.min(s.bx, s.tx), s.ty + 8, 2, s.by - s.ty - 8, '#3a2416');
  }
  // arched partitions between rooms (and between rooms and stairwells)
  const arch = (x, y0, fy) => { const top = fy - 62; bricks(x - 4, y0, 8, top - y0, '#6b6578', '#3e3a4a', 8, 6); rect(x - 5, top, 10, 3, '#57516a'); rect(x - 4, top + 3, 2, 6, '#57516a'); rect(x + 2, top + 3, 2, 6, '#57516a'); rect(x - 5, fy - 6, 10, 6, '#4a4556'); };
  for (let f = 0; f < NF; f++) {
    const rs = ROOMS.filter((r) => r.f === f); const xs = new Set();
    rs.forEach((r) => { xs.add(r.x0); xs.add(r.x1); });
    xs.forEach((x) => arch(x, line(f + 1) + 8, line(f)));
  }

  // ── art backdrops (owner's reference images) ──
  for (const r of ROOMS) {
    const im = art.get(r.id); if (!im) continue;
    const w = r.x1 - r.x0 - 12, h = r.y1 - r.y0 - 4; const k = Math.max(w / im.width, h / im.height);
    g.save(); g.beginPath(); g.rect(r.x0 + 6, r.y0 + 2, w, h); g.clip(); g.globalAlpha = 0.9;
    g.drawImage(im, Math.round(r.x0 + 6 + (w - im.width * k) / 2), Math.round(r.y0 + 2 + (h - im.height * k) / 2), Math.round(im.width * k), Math.round(im.height * k)); g.restore();
  }
  for (const [id, s] of Object.entries(SPOTS)) {
    const im = art.get(id); if (!im) continue;
    const [x0, , x1] = s.box; const w = x1 - x0, h = id === 'b02' ? 150 : 90; const k = Math.min(w / im.width, h / im.height);
    const dw = Math.round(im.width * k), dh = Math.round(im.height * k);
    g.drawImage(im, Math.round((x0 + x1 - dw) / 2), (id === 'b02' ? GROUND - 60 : GROUND) - dh, dw, dh);
  }

  // ── room dressing (skipped where a reference image is the backdrop) ──
  const D = {
    b20: (r, fy) => { const cx = PORTCULLIS.x; bricks(cx - 40, fy - PORTCULLIS.h - 10, 80, PORTCULLIS.h + 10, '#6b6578', '#3e3a4a', 12, 7); rect(cx - PORTCULLIS.w / 2, fy - PORTCULLIS.h, PORTCULLIS.w, PORTCULLIS.h, '#120e16'); disc(cx, fy - PORTCULLIS.h + 2, PORTCULLIS.w / 2, '#120e16'); rect(cx - 34, fy - PORTCULLIS.h - 12, 68, 3, '#b8913a');
      table(r.x0 + 30, fy - 30, 70); legs(r.x0 + 30, fy - 30, 70, fy); rect(r.x0 + 40, fy - 36, 22, 6, '#d8c9a0'); rect(r.x0 + 42, fy - 35, 18, 1, '#8a7a5a'); g.strokeStyle = '#e3b54a'; g.lineWidth = 1; g.beginPath(); g.arc(r.x0 + 80, fy - 36, 4, 0, 7); g.stroke(); rect(r.x0 + 84, fy - 38, 4, 2, '#e3b54a');
      for (let k = 0; k < 3; k++) { rect(r.x1 - 90 + k * 16, fy - 70, 2, 70, '#6e4a2e'); rect(r.x1 - 91 + k * 16, fy - 76, 4, 7, '#c9d1de'); } rect(r.x1 - 96, fy - 28, 44, 3, '#4a3020');
      for (let k = 0; k < 2; k++) { rect(r.x0 + 140 + k * 260, fy - 74, 12, 30, k ? '#7c3aed' : '#d4a843'); rect(r.x0 + 139 + k * 260, fy - 76, 14, 2, '#3a2416'); } },
    b09: (r, fy) => { for (let row = 0; row < 3; row++) for (let q = 0; q < 6; q++) { rect(r.x0 + 12 + q * 18, fy - 74 + row * 14, 16, 13, '#3e2a1a'); rect(r.x0 + 14 + q * 18, fy - 72 + row * 14, 12, 10, '#24180e'); if (R() < 0.6) rect(r.x0 + 15 + q * 18, fy - 68 + row * 14, 10, 5, R() < 0.5 ? '#e8dcc0' : '#d0b88a'); }
      table(r.x0 + 12, fy - 26, 112); legs(r.x0 + 12, fy - 26, 112, fy); rect(r.x0 + 12, fy - 20, 112, 20, '#5a3a22'); rect(r.x0 + 14, fy - 18, 108, 1, '#7a5232'); },
    b10: (r, fy) => { rect(r.x0 + 14, fy - 30, 64, 14, '#7a5232'); rect(r.x0 + 14, fy - 30, 64, 2, '#9a6c44'); rect(r.x0 + 6, fy - 26, 10, 2, '#4a3020'); for (const wx of [r.x0 + 28, r.x0 + 64]) { disc(wx, fy - 8, 8, '#3a2416'); disc(wx, fy - 8, 6, '#6e4a2e'); disc(wx, fy - 8, 2, '#3a2416'); } g.fillStyle = '#d8c9a0'; g.beginPath(); g.moveTo(r.x0 + 18, fy - 30); g.quadraticCurveTo(r.x0 + 46, fy - 62, r.x0 + 74, fy - 30); g.fill(); rect(r.x0 + 18, fy - 31, 56, 1, '#a89878');
      [[88, 0], [106, 0], [96, 1]].forEach(([dx, row]) => { const x = r.x0 + dx, y = fy - 16 - row * 16; rect(x, y, 16, 16, '#8a6238'); rect(x, y, 16, 1, '#a87a48'); rect(x + 1, y + 7, 14, 1, '#5a3a22'); rect(x + 7, y + 1, 1, 14, '#5a3a22'); }); },
    b11: (r, fy) => { [[r.x0 + 16, '#2e86c1'], [r.x1 - 18, '#d4a843']].forEach(([px, col]) => { rect(px, fy - 76, 2, 76, '#6e4a2e'); rect(px - 1, fy - 78, 4, 3, '#e3b54a'); for (let k = 0; k < 14; k++) rect(px + 2, fy - 74 + k, 16 - (k > 9 ? (k - 9) * 2 : 0), 1, k % 5 === 4 ? tint(col, 0.75) : col); });
      table(r.x0 + 34, fy - 28, 68); rect(r.x0 + 34, fy - 23, 68, 23, '#4a3020'); rect(r.x0 + 38, fy - 20, 60, 1, '#6e4a2e'); rect(r.x0 + 44, fy - 34, 18, 6, '#e8dcc0'); rect(r.x0 + 46, fy - 32, 14, 1, '#8a7a5a'); [r.x0 + 70, r.x0 + 78, r.x0 + 86].forEach((x) => { disc(x, fy - 31, 3, '#c0392b'); rect(x - 1, fy - 32, 1, 1, '#f08070'); }); rect(r.x0 + 92, fy - 35, 4, 7, '#1a1622'); rect(r.x0 + 94, fy - 41, 1, 7, '#efe6cf'); },
    b12: (r, fy) => { const W = HARBOUR; bricks(W.x - W.w / 2 - 6, W.y - 6, W.w + 12, W.h + 12, '#6b6578', '#3e3a4a', 12, 7); const gr = g.createLinearGradient(0, W.y, 0, W.y + W.h); gr.addColorStop(0, '#5d8fc8'); gr.addColorStop(0.55, '#bcd6ee'); gr.addColorStop(0.56, '#2a5a8a'); gr.addColorStop(1, '#173a5c'); g.fillStyle = gr; g.fillRect(W.x - W.w / 2, W.y, W.w, W.h); rect(W.x - 1, W.y, 2, W.h, '#3e3a4a'); rect(W.x - W.w / 2, W.y + 22, W.w, 2, '#3e3a4a');
      planks(r.x0 + 8, fy - 18, r.x1 - r.x0 - 16, 4); for (let k = 0; k < 4; k++) rect(r.x0 + 14 + k * 34, fy - 18, 4, 18, '#4a3020'); g.strokeStyle = '#c9b48a'; g.beginPath(); g.arc(r.x0 + 24, fy - 6, 5, 0, 7); g.stroke(); rect(r.x1 - 30, fy - 30, 3, 12, '#9aa4b8'); rect(r.x1 - 36, fy - 20, 15, 2, '#9aa4b8'); },
    b17: (r, fy) => { for (let i = 0; i < Math.min(3, nMach); i++) { const fx = FURN[i]; bricks(fx - 26, fy - 64, 52, 64, '#6a4a40', '#3a2626', 13, 8); rect(fx - 14, fy - 30, 28, 22, '#140a08'); disc(fx, fy - 30, 14, '#140a08'); rect(fx - 8, r.y0, 16, fy - 64 - r.y0, '#5a4040'); rect(fx + 30, fy - 18, 20, 6, '#55505e'); rect(fx + 34, fy - 12, 12, 12, '#3a3644'); } },
    b18: (r, fy) => { rect(r.x0, fy - 58, r.x1 - r.x0 - 8, 6, '#55505e'); rect(r.x0, fy - 58, r.x1 - r.x0 - 8, 1, '#7a7488'); for (let k = 0; k < 4; k++) rect(r.x0 + 26 + k * 42 + 8, fy - 52, 4, 14, '#55505e'); },
    b13: (r, fy) => { rect(r.x0 + 26, fy - 72, 184, 4, '#6e4a2e'); rect(r.x0 + 26, fy - 22, 184, 4, '#6e4a2e'); rect(r.x0 + 26, fy - 72, 4, 72, '#4a3020'); rect(r.x0 + 206, fy - 72, 4, 72, '#4a3020'); for (let i = 0; i < 8; i++) rect(RACK_X(i) + 2, fy - 70, 2, 3, '#3a2416');
      [[r.x0 + 236, fy - 66, '#c0392b'], [r.x0 + 236, fy - 38, '#2e86c1']].forEach(([x, y, col]) => { disc(x, y, 9, '#7b8496'); disc(x, y, 7, col); disc(x, y, 2, '#e3b54a'); }); },
    b16: (r, fy) => { rect(r.x0 + 16, fy - 62, 110, 3, '#6e4a2e'); const FL = ['#4ade80', '#a78bfa', '#f87171', '#22d3ee', '#fbbf24', '#4ade80', '#f472b6']; FL.forEach((col, k) => { const x = r.x0 + 22 + k * 15, hgt = 8 + (k % 3) * 3; rect(x, fy - 62 - hgt, 8, hgt, '#cfe3ef'); rect(x + 1, fy - 62 - hgt * 0.6, 6, hgt * 0.6, col); rect(x + 2, fy - 62 - hgt - 3, 4, 3, '#cfe3ef'); });
      table(r.x0 + 140, fy - 28, 100); legs(r.x0 + 140, fy - 28, 100, fy); disc(r.x0 + 170, fy - 36, 8, '#cfe3ef'); disc(r.x0 + 170, fy - 35, 6, '#7c3aed'); rect(r.x0 + 176, fy - 48, 22, 2, '#cfe3ef'); rect(r.x0 + 198, fy - 48, 2, 12, '#cfe3ef'); rect(r.x0 + 194, fy - 36, 10, 8, '#cfe3ef');
      disc(r.x0 + 50, fy - 12, 13, '#1c1a20'); rect(r.x0 + 36, fy - 24, 28, 4, '#2a2830'); rect(r.x0 + 39, fy - 23, 22, 2, '#3f9a5a'); rect(r.x0 + 40, fy - 3, 4, 3, '#1c1a20'); rect(r.x0 + 56, fy - 3, 4, 3, '#1c1a20'); },
    b06: (r, fy) => { rect(r.x0 + 18, fy - 74, 74, 48, '#4a3020'); rect(r.x0 + 21, fy - 71, 68, 42, '#a07850'); for (let k = 0; k < 6; k++) { const x = r.x0 + 25 + (k % 3) * 21, y = fy - 68 + Math.floor(k / 3) * 19; rect(x, y, 16, 15, '#efe6cf'); rect(x + 2, y + 4, 12, 1, '#8a7a5a'); rect(x + 2, y + 7, 9, 1, '#8a7a5a'); rect(x + 7, y - 1, 2, 2, '#c0392b'); }
      rect(r.x0 + 104, fy - 14, 62, 4, '#6e4a2e'); rect(r.x0 + 108, fy - 10, 4, 10, '#4a3020'); rect(r.x0 + 158, fy - 10, 4, 10, '#4a3020'); rect(r.x0 + 120, fy - 20, 6, 6, '#1a1622'); rect(r.x0 + 124, fy - 30, 1, 11, '#efe6cf'); },
    b07: (r, fy) => { rect(r.x0 + 46, fy - 74, 90, 36, '#d8c79a'); rect(r.x0 + 46, fy - 74, 90, 2, '#8a6238'); rect(r.x0 + 46, fy - 40, 90, 2, '#8a6238'); for (let k = 0; k < 9; k++) rect(r.x0 + 52 + R() * 76, fy - 70 + R() * 26, 6, 1, '#8a7a5a'); rect(r.x0 + 70, fy - 66, 20, 14, '#9fbf7a'); rect(r.x0 + 100, fy - 60, 18, 12, '#7aa0c8');
      table(r.x0 + 24, fy - 30, 134, '#7a5232'); legs(r.x0 + 24, fy - 30, 134, fy); rect(r.x0 + 28, fy - 33, 126, 3, '#6f9a52'); rect(r.x0 + 70, fy - 33, 26, 3, '#4f7aa8'); rect(r.x0 + 110, fy - 33, 18, 3, '#a8834e'); [['#c0392b', 40], ['#2e86c1', 62], ['#27ae60', 104], ['#e3b54a', 134], ['#8e44ad', 120]].forEach(([col, dx]) => { rect(r.x0 + dx, fy - 39, 3, 6, col); rect(r.x0 + dx - 1, fy - 40, 5, 2, col); }); },
    b08: (r, fy) => { rect(r.x0 + 18, fy - 74, 52, 40, '#141a36'); rect(r.x0 + 18, fy - 74, 52, 2, '#b8913a'); rect(r.x0 + 18, fy - 36, 52, 2, '#b8913a'); for (let k = 0; k < 14; k++) rect(r.x0 + 22 + R() * 44, fy - 70 + R() * 30, 1, 1, '#e8e2c8'); g.strokeStyle = '#6a6aa8'; g.beginPath(); g.moveTo(r.x0 + 26, fy - 62); g.lineTo(r.x0 + 40, fy - 52); g.lineTo(r.x0 + 58, fy - 60); g.stroke();
      rect(r.x0 + 20, fy - 22, 50, 3, '#6e4a2e'); ['#8e44ad', '#2e86c1', '#c0392b', '#27ae60', '#e3b54a'].forEach((col, k) => rect(r.x0 + 24 + k * 8, fy - 34, 6, 12, col)); rect(r.x0 + 20, fy - 19, 3, 19, '#4a3020'); rect(r.x0 + 67, fy - 19, 3, 19, '#4a3020');
      rect(r.x0 + 116, fy - 30, 14, 30, '#4a4556'); rect(r.x0 + 112, fy - 32, 22, 4, '#6b6578'); rect(r.x0 + 112, fy - 3, 22, 3, '#6b6578'); disc(r.x0 + 123, fy - 42, 10, '#3a2f6e'); disc(r.x0 + 123, fy - 42, 8, '#7a6ad8'); rect(r.x0 + 119, fy - 47, 3, 3, '#e6e0ff'); },
    b05: (r, fy) => { rect(r.x0 + 10, fy - 14, r.x1 - r.x0 - 20, 4, '#5a3a22'); for (let k = 0; k < 4; k++) { rect(r.x0 + 24 + k * 84, fy - 12, 40, 12, '#6e4a2e'); rect(r.x0 + 28 + k * 84, fy - 8, 4, 8, '#4a3020'); rect(r.x0 + 56 + k * 84, fy - 8, 4, 8, '#4a3020'); } BANNERS.forEach((bx) => rect(bx - 16, BANNER_Y - 2, 32, 3, '#5a3a22')); },
    b04: (r, fy) => { rect(r.x0 + 58, fy - 76, 76, 40, '#7a1f24'); rect(r.x0 + 58, fy - 76, 76, 2, '#e3b54a'); rect(r.x0 + 58, fy - 38, 76, 2, '#e3b54a'); for (let k = 0; k < 5; k++) rect(r.x0 + 62 + k * 15, fy - 36, 6, 4, '#7a1f24'); rect(r.x0 + 88, fy - 68, 16, 18, '#e3b54a'); rect(r.x0 + 92, fy - 50, 8, 4, '#b8913a'); rect(r.x0 + 86, fy - 70, 20, 3, '#f2d27a'); rect(r.x0 + 10, fy - 4, r.x1 - r.x0 - 20, 4, '#5a3a22'); },
    b01: (r, fy) => { rect(r.x0 + 30, fy - 50, 4, 50, '#6e4a2e'); g.save(); g.translate(r.x0 + 32, fy - 50); g.rotate(-0.6); rect(-6, -40, 12, 44, '#b8913a'); rect(-8, -44, 16, 6, '#e3b54a'); g.restore(); rect(r.x0 + 170, fy - 76, 74, 50, '#1c2440'); for (let k = 0; k < 14; k++) rect(r.x0 + 174 + R() * 66, fy - 72 + R() * 42, 2, 2, '#e8e2c8'); rect(r.x0 + 168, fy - 78, 78, 2, '#b8913a'); rect(r.x0 + 168, fy - 26, 78, 2, '#b8913a');
      table(r.x0 + 84, fy - 26, 60); legs(r.x0 + 84, fy - 26, 60, fy); rect(r.x0 + 92, fy - 33, 26, 7, '#efe6cf'); rect(r.x0 + 94, fy - 31, 22, 1, '#8a7a5a'); rect(r.x0 + 94, fy - 29, 16, 1, '#8a7a5a'); disc(r.x0 + 130, fy - 30, 4, '#22d3ee'); },
    b19: (r, fy) => { const gear = (x, y, rr, col) => { disc(x, y, rr, col); for (let k = 0; k < 10; k++) { const a = k / 10 * Math.PI * 2; rect(x + Math.cos(a) * rr - 2, y + Math.sin(a) * rr - 2, 4, 4, col); } disc(x, y, rr * 0.45, tint(col, 0.6)); disc(x, y, 2, '#2a2420'); };
      gear(r.x0 + 50, fy - 56, 16, '#9a7a3a'); gear(r.x0 + 78, fy - 40, 10, '#b8913a'); gear(r.x0 + 214, fy - 54, 14, '#8a6a32'); rect(PENDULUM.x - 26, PENDULUM.y - 6, 52, 6, '#4a3020'); rect(r.x0 + 100, fy - 10, 60, 10, '#4a3020'); },
    b15: (r, fy) => { for (let x = r.x0 + 70; x < r.x1 - 20; x += 150) { rect(x, r.y0, 8, fy - r.y0, '#6e4a2e'); rect(x - 14, r.y0, 36, 6, '#7a5232'); }
      for (let x = r.x0; x < r.x1; x += 10) rect(x, fy - 3, 6, 3, '#4a3020'); rect(r.x0, fy - 5, r.x1 - r.x0, 1, '#9aa4b8'); rect(r.x0, fy - 3, r.x1 - r.x0, 1, '#7b8496');
      for (let i = 0; i < 60; i++) rect(r.x0 + R() * (r.x1 - r.x0), r.y0 + 6 + R() * (fy - r.y0 - 30), 2, 2, R() < 0.5 ? '#e3b54a' : '#7cc8ff');
      [r.x0 + 260, r.x0 + 420].forEach((cx) => { rect(cx - 22, fy - 26, 44, 16, '#55505e'); rect(cx - 22, fy - 26, 44, 2, '#7b8496'); for (let k = 0; k < 6; k++) disc(cx - 14 + k * 6, fy - 27, 4, k % 2 ? '#8a7a6a' : '#6a5a4a'); disc(cx - 12, fy - 8, 5, '#2a2830'); disc(cx + 12, fy - 8, 5, '#2a2830'); });
      g.save(); g.translate(r.x0 + 560, fy - 4); g.rotate(-0.4); rect(-1, -30, 3, 30, '#6e4a2e'); rect(-9, -33, 18, 3, '#9aa4b8'); g.restore(); },
  };
  for (const r of ROOMS) if (!art.has(r.id) && D[r.id]) D[r.id](r, r.y1);
  // ladder from the gatehouse stairwell down into the mine
  { const lx = TX0 + 44; rect(lx - 10, GROUND - 1, 24, MINE.y0 - GROUND + 2, '#1c1612'); for (let y = GROUND - 40; y < MINE.y1; y += 8) rect(lx - 8, y, 20, 2, '#7a5232'); rect(lx - 9, GROUND - 44, 3, MINE.y1 - GROUND + 44, '#6e4a2e'); rect(lx + 10, GROUND - 44, 3, MINE.y1 - GROUND + 44, '#6e4a2e'); }

  // ── roof: battlements, orb pedestal, clock turret ──
  planks(TX0 - WALL, TOP, TX1 - TX0 + WALL * 2, 8);
  for (let x = TX0 - WALL; x < TX1 + WALL; x += 24) { if (x > CLOCK.x - 44 && x < CLOCK.x + 32) continue; bricks(x, TOP - 22, 14, 22, '#6b6578', '#3e3a4a', 14, 8); }
  bricks(ORB.x - 20, TOP - 30, 40, 30, '#6b6578', '#3e3a4a', 10, 6); rect(ORB.x - 24, TOP - 34, 48, 6, '#b8913a');
  { const cx = CLOCK.x; bricks(cx - 30, TOP - 100, 60, 100, '#6b6578', '#3e3a4a', 12, 7); g.fillStyle = '#4a3a5a'; g.beginPath(); g.moveTo(cx - 36, TOP - 100); g.lineTo(cx, TOP - 140); g.lineTo(cx + 36, TOP - 100); g.fill(); g.fillStyle = '#5e4a72'; g.beginPath(); g.moveTo(cx - 36, TOP - 100); g.lineTo(cx, TOP - 140); g.lineTo(cx - 6, TOP - 100); g.fill(); rect(cx - 1, TOP - 152, 2, 14, '#b8913a'); disc(cx, TOP - 154, 3, '#e3b54a');
    disc(cx, CLOCK.y, CLOCK.r + 3, '#b8913a'); disc(cx, CLOCK.y, CLOCK.r, '#efe6cf'); for (let k = 0; k < 12; k++) { const a = k / 12 * Math.PI * 2; rect(cx + Math.cos(a) * (CLOCK.r - 3) - 1, CLOCK.y + Math.sin(a) * (CLOCK.r - 3) - 1, 2, 2, '#3a2a1a'); } }

  // ── exterior: tower door, banners ──
  rect(TX1, GROUND - 76, WALL, 76, '#140f12'); rect(TX1 + 2, GROUND - 72, WALL - 4, 72, '#2a1c14'); for (let k = 0; k < 5; k++) rect(TX1 + 2, GROUND - 72 + k * 15, WALL - 4, 1, '#47484f');
  [[TX0 - WALL - 14, '#7c3aed'], [TX1 + WALL + 4, '#d4a843']].forEach(([bx, col]) => { const by = line(5) + 10; rect(bx, by, 10, 80, col); for (let k = 0; k < 5; k++) rect(bx + 2, by + 10 + k * 14, 6, 2, tint(col, 1.3)); g.fillStyle = col; g.beginPath(); g.moveTo(bx, by + 80); g.lineTo(bx + 5, by + 72); g.lineTo(bx + 10, by + 80); g.fill(); });

  // ── arena: bleachers with crowd, palisades, banners ──
  for (let r = 0; r < 4; r++) { const y = GROUND - 30 - r * 18; rect(AX0 + 30 + r * 16, y, AX1 - AX0 - 60 - r * 32, 6, '#6e4a2e'); rect(AX0 + 30 + r * 16, y + 6, AX1 - AX0 - 60 - r * 32, 12, '#3a2618'); for (let x = AX0 + 40 + r * 16; x < AX1 - 40 - r * 16; x += 9) if (R() < 0.7) { const cc = ['#c0392b', '#2e86c1', '#e3b54a', '#27ae60', '#8e44ad', '#d0d0d0'][Math.floor(R() * 6)]; rect(x, y - 8, 6, 8, cc); rect(x + 1, y - 13, 4, 5, '#e0b08a'); } }
  rect(AX0 + 20, GROUND - 6, AX1 - AX0 - 40, 6, '#c9a66b');
  [AX0, AX1 - 24].forEach((px) => { for (let k = 0; k < 3; k++) { const x = px + k * 8; rect(x, GROUND - 78 - (k % 2) * 6, 8, 78 + (k % 2) * 6, '#7a5232'); rect(x + 6, GROUND - 78, 2, 78, '#4a3020'); g.fillStyle = '#7a5232'; g.beginPath(); g.moveTo(x, GROUND - 78 - (k % 2) * 6); g.lineTo(x + 4, GROUND - 90 - (k % 2) * 6); g.lineTo(x + 8, GROUND - 78 - (k % 2) * 6); g.fill(); } rect(px - 2, GROUND - 50, 28, 4, '#4a3020'); });
  [AX0 + 140, (AX0 + AX1) / 2, AX1 - 140].forEach((bx, i) => { rect(bx, GROUND - 150, 3, 120, '#4a3020'); rect(bx + 3, GROUND - 148, 22, 34, ['#c0392b', '#d4a843', '#2e86c1'][i]); });
  // quest board at the arena entrance (notices are live, drawn by the engine)
  if (!art.has('b03')) { rect(BOARD.x - 30, BOARD.y, 3, GROUND - BOARD.y, '#4a3020'); rect(BOARD.x + 27, BOARD.y, 3, GROUND - BOARD.y, '#4a3020'); rect(BOARD.x - BOARD.w / 2, BOARD.y, BOARD.w, BOARD.h, '#4a3020'); rect(BOARD.x - BOARD.w / 2 + 3, BOARD.y + 3, BOARD.w - 6, BOARD.h - 6, '#a07850'); g.fillStyle = '#3a2416'; g.beginPath(); g.moveTo(BOARD.x - 40, BOARD.y); g.lineTo(BOARD.x, BOARD.y - 12); g.lineTo(BOARD.x + 40, BOARD.y); g.fill(); }
  // proving grounds: fence + straw dummies
  if (!art.has('b14')) { rect(AX1 + 46, GROUND - 26, 200, 3, '#7a5232'); rect(AX1 + 46, GROUND - 14, 200, 3, '#7a5232'); for (let x = AX1 + 46; x <= AX1 + 246; x += 40) rect(x, GROUND - 32, 4, 32, '#4a3020');
    DUMMIES.forEach((dx) => { rect(dx - 2, GROUND - 60, 4, 60, '#6e4a2e'); rect(dx - 14, GROUND - 52, 28, 4, '#6e4a2e'); rect(dx - 9, GROUND - 56, 18, 26, '#c9a66b'); rect(dx - 9, GROUND - 56, 18, 2, '#e0c088'); rect(dx - 9, GROUND - 44, 18, 2, '#8a6238'); disc(dx, GROUND - 64, 7, '#c9a66b'); disc(dx, GROUND - 64, 3, '#c0392b'); }); }
  // trees
  [[TX1 + 64, 0.8], [AX1 + 290, 1.1], [TX0 - 120, 1], [TX0 - 60, 0.75]].forEach(([tx, s]) => { rect(tx - 4, GROUND - 40 * s, 8, 40 * s, '#4a3020'); for (let k = 0; k < 5; k++) { const w = (44 - k * 8) * s; rect(tx - w / 2, GROUND - 40 * s - k * 14 * s - 16 * s, w, 18 * s, k % 2 ? '#2f5a2a' : '#3b6e30'); rect(tx - w / 2, GROUND - 40 * s - k * 14 * s - 16 * s, w / 3, 18 * s, '#4f8a3a'); } });
  return c;
}

/** Draw `s` with a 1px dark outline (world text: Silkscreen 8px). */
export function outlined(g, s, x, y, col) {
  g.fillStyle = '#0b0a12';
  for (const [a, b] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1]]) g.fillText(s, Math.round(x + a), Math.round(y + b));
  g.fillStyle = col; g.fillText(s, Math.round(x), Math.round(y));
}

const plain = (s) => s.replace(/[’‘]/g, "'");

/**
 * Wall signs "Fantasy · Plain" for every building, pre-rendered unlit so they stay readable at night.
 * names: { [id]: { fantasy, plain } }. One line when it fits the room, else fantasy over plain.
 */
export function paintSigns(names) {
  const c = document.createElement('canvas'); c.width = WW; c.height = WBOT - WTOP;
  const g = c.getContext('2d'); g.translate(0, -WTOP); g.font = FONT; g.textBaseline = 'top'; g.textAlign = 'left';
  const at = [...ROOMS.map((r) => ({ id: r.id, cx: (r.x0 + r.x1) / 2, y: r.y0 + 3, maxW: r.x1 - r.x0 - 14 })), ...Object.entries(SPOTS).map(([id, s]) => ({ id, ...s.sign }))];
  for (const a of at) {
    const n = names[a.id]; if (!n) continue;
    const f = plain(n.fantasy), p = plain(n.plain), sep = ' · ';
    const wf = g.measureText(f).width, wp = g.measureText(p).width, ws = g.measureText(sep).width;
    const one = wf + ws + wp <= a.maxW;
    const w = Math.round((one ? wf + ws + wp : Math.max(wf + ws, wp)) + 10), h = one ? 13 : 23;
    const x0 = Math.round(a.cx - w / 2), y0 = Math.round(a.y);
    g.fillStyle = '#2a1a10'; g.fillRect(x0 - 1, y0 - 1, w + 2, h + 2);
    g.fillStyle = '#5a3a22'; g.fillRect(x0, y0, w, h); g.fillStyle = '#7a5232'; g.fillRect(x0, y0, w, 1);
    g.fillStyle = '#c9b48a'; g.fillRect(x0 + 2, y0 + 2, 1, 1); g.fillRect(x0 + w - 3, y0 + 2, 1, 1);
    if (one) { outlined(g, f, x0 + 5, y0 + 3, '#f0c95a'); outlined(g, sep + p, x0 + 5 + wf, y0 + 3, '#e8e2f4'); }
    else { outlined(g, f + sep.trimEnd(), x0 + 5, y0 + 3, '#f0c95a'); outlined(g, p, x0 + 5, y0 + 13, '#e8e2f4'); }
  }
  return c;
}

/** Legend layer: floor names on the tower's outer wall (toggled with setLegend). */
export function paintLegend() {
  const c = document.createElement('canvas'); c.width = WW; c.height = WBOT - WTOP;
  const g = c.getContext('2d'); g.translate(0, -WTOP); g.font = FONT; g.textBaseline = 'middle'; g.textAlign = 'right';
  FLOORS.forEach((f, i) => outlined(g, f.name.toUpperCase(), TX0 - WALL - 24, line(i) - 52, '#d4a843'));
  outlined(g, 'MINE · BASEMENT', TX0 - WALL - 24, (MINE.y0 + MINE.y1) / 2, '#d4a843');
  return c;
}

export const MTN = (() => { const L = []; [[0.12, 180, '#5a6a8c'], [0.28, 120, '#46557a'], [0.5, 70, '#33405e']].forEach(([f, h, col], li) => { const r = rng(30 + li); const pts = []; for (let x = -200; x <= 3800; x += 40 + r() * 60) pts.push([x, h * (0.5 + r() * 0.6)]); L.push({ f, col, pts }); }); return L; })();
