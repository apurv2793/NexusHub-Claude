// Static pixel-art painter for the Pixel Citadel (side-on cross-section tower + arena).
export const GROUND = 640, FH = 112, TX0 = 96, TX1 = 512, WALL = 16, AX0 = 680, AX1 = 1300, WW = 1440, WTOP = -300, WBOT = 780;
export const line = i => GROUND - FH * i;
export const FLOORS = [
  { key: 'gate', name: 'Gatehouse', sub: 'SETTINGS · SIGN-IN' },
  { key: 'messenger', name: 'Messenger Post', sub: 'APIS · QUEUE · BATCHES' },
  { key: 'forge', name: 'The Forge', sub: 'MACHINES · MODELS · GPU' },
  { key: 'workshop', name: 'Workshop', sub: 'PANEL EDITOR · CANVAS' },
  { key: 'guild', name: 'Guild Halls', sub: 'PANELS · TROPHIES' },
  { key: 'roof', name: 'Oracle Observatory', sub: 'HOME · STATUS · ADVISOR' }];
export const stair = k => k % 2 === 0 ? { bx: 474, tx: 396, by: line(k), ty: line(k + 1) } : { bx: 134, tx: 212, by: line(k), ty: line(k + 1) };
export const FURN = [168, 272, 376];
export const BANNERS = [150, 240, 330, 420];
export const BCOL = ['#3b82f6', '#ef4444', '#22c55e', '#eab308'];

function rng(s) { return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
const R = rng(11);
const tint = (hex, k) => { const n = parseInt(hex.slice(1), 16); const f = v => Math.max(0, Math.min(255, Math.round(v * k))); return `rgb(${f(n >> 16 & 255)},${f(n >> 8 & 255)},${f(n & 255)})`; };

export function paintWorld() {
  const c = document.createElement('canvas'); c.width = WW; c.height = WBOT - WTOP; const g = c.getContext('2d'); g.imageSmoothingEnabled = false; g.translate(0, -WTOP);
  const rect = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); };
  const bricks = (x, y, w, h, base, mortar, bw = 16, bh = 8) => { rect(x, y, w, h, mortar); for (let j = 0; j * bh < h; j++) for (let i = -1; i * bw < w; i++) { const bx = x + i * bw + (j % 2 ? bw / 2 : 0); const x0 = Math.max(x, bx + 1), x1 = Math.min(x + w, bx + bw - 1); if (x1 <= x0) continue; const hh = Math.min(bh - 1, y + h - (y + j * bh + 1)); rect(x0, y + j * bh + 1, x1 - x0, hh, tint(base, 0.86 + R() * 0.24)); if (R() < 0.3) rect(x0 + 1, y + j * bh + 1, 2, 1, tint(base, 1.25)); } };
  const planks = (x, y, w, h) => { rect(x, y, w, h, '#4a3020'); for (let j = 0; j < h; j += 3) rect(x, y + j, w, 2, tint('#7a5232', 0.85 + R() * 0.3)); for (let i = x + 20; i < x + w; i += 40 + R() * 20) rect(i, y, 1, h, '#3a2416'); rect(x, y, w, 1, '#9a6c44'); };
  // ground
  for (let x = 0; x < WW; x += 2) { const sand = x > AX0 - 10 && x < AX1 + 10; rect(x, GROUND, 2, 140, sand ? '#a8834e' : '#5a3f2a'); }
  for (let i = 0; i < 1400; i++) { const x = R() * WW, y = GROUND + 8 + R() * 130; rect(x, y, 2 + R() * 3, 2, R() < .5 ? '#4a3220' : '#6e5038'); }
  for (let x = 0; x < WW; x++) { const sand = x > AX0 - 10 && x < AX1 + 10; if (sand) { rect(x, GROUND, 1, 6, R() < .2 ? '#e0c088' : '#c9a66b'); continue; } rect(x, GROUND, 1, 5, R() < .25 ? '#8fbf4f' : '#5f8f3a'); if (R() < .35) rect(x, GROUND - 1 - Math.floor(R() * 4), 1, 2, R() < .5 ? '#7aab45' : '#5f8f3a'); }
  // tower foundation + walls
  const top = line(6);
  bricks(TX0, top + 8, TX1 - TX0, GROUND - top - 8, '#3b3548', '#26222f', 20, 10);
  bricks(TX0 - WALL, top - 4, WALL, GROUND - top + 4, '#6b6578', '#3e3a4a'); bricks(TX1, top - 4, WALL, GROUND - top + 4, '#6b6578', '#3e3a4a');
  rect(TX0 - WALL - 6, GROUND - 24, TX1 - TX0 + WALL * 2 + 12, 24, '#4a4556'); bricks(TX0 - WALL - 6, GROUND - 24, TX1 - TX0 + WALL * 2 + 12, 24, '#57516a', '#34303f', 24, 8);
  // per-floor rooms
  for (let i = 0; i < 6; i++) {
    const y0 = line(i + 1) + 8, y1 = line(i);
    // windows on back wall
    [[200, 0], [300, 1], [404, 2]].forEach(([wx, k]) => { if (i === 2 && k !== 1) return; const wy = y0 + 22; rect(wx - 12, wy - 2, 24, 40, '#2a2633'); rect(wx - 10, wy, 20, 36, '#18213a'); g.fillStyle = '#18213a'; g.beginPath(); g.arc(wx, wy, 10, Math.PI, 0); g.fill(); rect(wx - 1, wy - 8, 2, 44, '#2a2633'); rect(wx - 10, wy + 16, 20, 2, '#2a2633'); });
    // floor slab below this room (except ground)
    if (i > 0) { const s = stair(i - 1); const hole = [Math.min(s.bx, s.tx) - 4, Math.max(s.bx, s.tx) + 4]; planks(TX0, y1, hole[0] - TX0, 8); planks(hole[1], y1, TX1 - hole[1], 8); }
    // stairs up from this floor
    if (i < 5) { const s = stair(i); const n = 14; for (let k = 0; k < n; k++) { const x = s.bx + (s.tx - s.bx) * k / n, y = s.by - (s.by - s.ty) * (k + 1) / n; planks(Math.min(x, x + (s.tx - s.bx) / n) - 2, y, Math.abs(s.tx - s.bx) / n + 6, 4); } const sx = s.bx + (s.tx - s.bx) * .5; rect(Math.min(s.bx, s.tx), s.ty + 8, 2, s.by - s.ty - 8, '#3a2416'); }
    // props
    const fy = y1;
    if (i === 0) { rect(150, fy - 28, 46, 6, '#6e4a2e'); rect(154, fy - 22, 4, 22, '#4a3020'); rect(188, fy - 22, 4, 22, '#4a3020'); rect(158, fy - 34, 18, 6, '#d8c9a0'); rect(160, fy - 33, 14, 1, '#8a7a5a'); rect(182, fy - 38, 3, 10, '#efe0b0'); rect(250, fy - 60, 30, 46, '#2a2633'); for (let k = 0; k < 6; k++) rect(252 + k * 5, fy - 58, 2, 44, '#55505e'); }
    if (i === 1) { for (let r = 0; r < 4; r++) for (let q = 0; q < 6; q++) { rect(150 + q * 18, fy - 92 + r * 18, 16, 16, '#3e2a1a'); rect(152 + q * 18, fy - 90 + r * 18, 12, 12, '#24180e'); if (R() < .6) rect(153 + q * 18, fy - 84 + r * 18, 10, 6, R() < .5 ? '#e8dcc0' : '#d0b88a'); } rect(330, fy - 40, 60, 6, '#6e4a2e'); rect(334, fy - 34, 4, 34, '#4a3020'); rect(382, fy - 34, 4, 34, '#4a3020'); rect(340, fy - 48, 14, 8, '#e8dcc0'); rect(358, fy - 46, 10, 6, '#c0392b'); }
    if (i === 2) FURN.forEach(fx => { rect(fx - 26, fy - 64, 52, 64, '#4a3a3a'); bricks(fx - 26, fy - 64, 52, 64, '#6a4a40', '#3a2626', 13, 8); rect(fx - 14, fy - 30, 28, 22, '#140a08'); g.fillStyle = '#140a08'; g.beginPath(); g.arc(fx, fy - 30, 14, Math.PI, 0); g.fill(); rect(fx - 8, fy - 112 + 8, 16, 48, '#5a4040'); rect(fx + 30, fy - 18, 20, 6, '#55505e'); rect(fx + 34, fy - 12, 12, 12, '#3a3644'); });
    if (i === 3) { rect(220, fy - 34, 120, 8, '#7a5232'); rect(226, fy - 26, 6, 26, '#4a3020'); rect(328, fy - 26, 6, 26, '#4a3020'); rect(230, fy - 38, 100, 4, '#d8c79a'); for (let k = 0; k < 8; k++) rect(236 + R() * 86, fy - 38, 4, 3, ['#c0392b', '#2e86c1', '#27ae60'][k % 3]); rect(380, fy - 90, 60, 4, '#5a3a22'); for (let k = 0; k < 5; k++) rect(386 + k * 11, fy - 86, 2, 20, '#9aa4b8'); rect(140, fy - 70, 4, 70, '#6e4a2e'); rect(176, fy - 70, 4, 70, '#6e4a2e'); for (let k = 0; k < 4; k++) rect(140, fy - 70 + k * 18, 40, 3, '#6e4a2e'); }
    if (i === 4) { rect(140, fy - 14, 320, 4, '#5a3a22'); for (let k = 0; k < 4; k++) { rect(160 + k * 84, fy - 12, 40, 12, '#6e4a2e'); rect(164 + k * 84, fy - 8, 4, 8, '#4a3020'); rect(192 + k * 84, fy - 8, 4, 8, '#4a3020'); } }
    if (i === 5) { rect(160, fy - 50, 4, 50, '#6e4a2e'); g.save(); g.translate(162, fy - 50); g.rotate(-0.6); rect(-6, -40, 12, 44, '#b8913a'); rect(-8, -44, 16, 6, '#e3b54a'); g.restore(); rect(360, fy - 80, 70, 54, '#1c2440'); for (let k = 0; k < 14; k++) rect(364 + R() * 62, fy - 76 + R() * 46, 2, 2, '#e8e2c8'); rect(358, fy - 82, 74, 2, '#b8913a'); rect(358, fy - 28, 74, 2, '#b8913a'); }
  }
  // roof: battlements + dome + pedestal
  planks(TX0 - WALL, top, TX1 - TX0 + WALL * 2, 8);
  for (let x = TX0 - WALL; x < TX1 + WALL; x += 24) bricks(x, top - 22, 14, 22, '#6b6578', '#3e3a4a', 14, 8);
  rect(284, top - 30, 40, 30, '#57516a'); bricks(284, top - 30, 40, 30, '#6b6578', '#3e3a4a', 10, 6); rect(280, top - 34, 48, 6, '#b8913a');
  // exterior banners on tower + door
  rect(TX1, GROUND - 76, WALL, 76, '#140f12'); rect(TX1 + 2, GROUND - 72, WALL - 4, 72, '#2a1c14'); for (let k = 0; k < 5; k++) rect(TX1 + 2, GROUND - 72 + k * 15, WALL - 4, 1, '#47484f');
  [[TX0 - WALL - 14, '#7c3aed'], [TX1 + WALL + 4, '#d4a843']].forEach(([bx, col]) => { rect(bx, line(4) + 10, 10, 80, col); for (let k = 0; k < 5; k++) rect(bx + 2, line(4) + 20 + k * 14, 6, 2, tint(col, 1.3)); g.fillStyle = col; g.beginPath(); g.moveTo(bx, line(4) + 90); g.lineTo(bx + 5, line(4) + 82); g.lineTo(bx + 10, line(4) + 90); g.fill(); });
  // arena: bleachers, palisades
  for (let r = 0; r < 4; r++) { const y = GROUND - 30 - r * 18; rect(AX0 + 30 + r * 16, y, AX1 - AX0 - 60 - r * 32, 6, '#6e4a2e'); rect(AX0 + 30 + r * 16, y + 6, AX1 - AX0 - 60 - r * 32, 12, '#3a2618'); for (let x = AX0 + 40 + r * 16; x < AX1 - 40 - r * 16; x += 9) if (R() < .7) { const cc = ['#c0392b', '#2e86c1', '#e3b54a', '#27ae60', '#8e44ad', '#d0d0d0'][Math.floor(R() * 6)]; rect(x, y - 8, 6, 8, cc); rect(x + 1, y - 13, 4, 5, '#e0b08a'); } }
  rect(AX0 + 20, GROUND - 6, AX1 - AX0 - 40, 6, '#c9a66b');
  [AX0, AX1 - 24].forEach(px => { for (let k = 0; k < 3; k++) { const x = px + k * 8; rect(x, GROUND - 78 - (k % 2) * 6, 8, 78 + (k % 2) * 6, '#7a5232'); rect(x + 6, GROUND - 78, 2, 78, '#4a3020'); g.fillStyle = '#7a5232'; g.beginPath(); g.moveTo(x, GROUND - 78 - (k % 2) * 6); g.lineTo(x + 4, GROUND - 90 - (k % 2) * 6); g.lineTo(x + 8, GROUND - 78 - (k % 2) * 6); g.fill(); } rect(px - 2, GROUND - 50, 28, 4, '#4a3020'); });
  [AX0 + 140, (AX0 + AX1) / 2, AX1 - 140].forEach((bx, i) => { rect(bx, GROUND - 150, 3, 120, '#4a3020'); rect(bx + 3, GROUND - 148, 22, 34, ['#c0392b', '#d4a843', '#2e86c1'][i]); });
  // trees between tower and arena
  [[575, 1], [630, .8], [1360, 1.1]].forEach(([tx, s]) => { rect(tx - 4, GROUND - 40 * s, 8, 40 * s, '#4a3020'); for (let k = 0; k < 5; k++) { const w = (44 - k * 8) * s; rect(tx - w / 2, GROUND - 40 * s - k * 14 * s - 16 * s, w, 18 * s, k % 2 ? '#2f5a2a' : '#3b6e30'); rect(tx - w / 2, GROUND - 40 * s - k * 14 * s - 16 * s, w / 3, 18 * s, '#4f8a3a'); } });
  return c;
}

export const MTN = (() => { const L = []; [[0.12, 180, '#5a6a8c'], [0.28, 120, '#46557a'], [0.5, 70, '#33405e']].forEach(([f, h, col], li) => { const r = rng(30 + li); const pts = []; for (let x = -200; x <= 3400; x += 40 + r() * 60) pts.push([x, h * (0.5 + r() * 0.6)]); L.push({ f, col, pts }); }); return L; })();
