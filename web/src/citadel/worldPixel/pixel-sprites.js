// Procedural 96×96 pixel hero sheets (placeholder art), ported from web/prototypes/citadel/pixel-sprites.js.
// Real sheets go at /citadel/sprites/<class>.png with the same layout: 96×96 frames, 6 columns × 9 rows,
// rows in ROWS order, character facing right, feet at y=88 (web/prototypes/citadel/HANDOFF.md).
// The engine only plays idle/walk/run/attack/hit/block/cheer; down/rise stay in the sheet format.
export const F = 96, COLS = 6;
export const ROWS = ['idle', 'walk', 'run', 'attack', 'hit', 'block', 'down', 'rise', 'cheer'];
export const COUNT = { idle: 4, walk: 6, run: 6, attack: 6, hit: 2, block: 2, down: 4, rise: 4, cheer: 4 };

const hex = h => { const n = parseInt(h.replace('#', ''), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const shade = (c, k) => c.map(v => Math.max(0, Math.min(255, Math.round(v * k))));
const LOOK = {
  knight: { body: '#9aa4b8', skin: '#e9b98c', head: 'helm', wpn: 'sword', off: 'shield', cape: true },
  barbarian: { body: '#7a5232', skin: '#e0a878', head: 'horns', wpn: 'axe', cape: true, bare: true },
  mage: { body: 'agent', skin: '#e9c49c', head: 'hat', wpn: 'staff', robe: true, beard: true },
  rogue: { body: '#4a3a30', skin: '#e0b08a', head: 'hood', wpn: 'dagger', off: 'dagger', cape: true },
  ranger: { body: '#4f5a36', skin: '#e0b08a', head: 'hood', wpn: 'crossbow', cape: true },
  skwarrior: { body: '#3c4050', skin: '#e8e2d0', head: 'helm', wpn: 'sword', off: 'shield', bone: true, cape: true },
  skmage: { body: 'agent', skin: '#e8e2d0', head: 'hat', wpn: 'staff', robe: true, bone: true },
  skrogue: { body: '#2e2a30', skin: '#e8e2d0', head: 'hood', wpn: 'dagger', off: 'dagger', bone: true, cape: true },
  skminion: { body: '#e8e2d0', skin: '#e8e2d0', head: 'skull', wpn: 'sword', bone: true },
};

function pose(anim, i, n) {
  const t = i / n, p = t * Math.PI * 2, s = Math.sin(p);
  const P = { bob: 0, lean: 0, lf: 0.05, lb: -0.05, af: 0.25, ab: -0.2, w: 0.9, rot: 0, smear: false, flash: false, crouch: 0, cape: 0.4 };
  if (anim === 'idle') { P.bob = s > 0 ? -1 : 0; P.af = 0.25 + s * 0.06; P.cape = 0.3 + s * 0.08; }
  if (anim === 'walk') { P.lf = s * 0.5; P.lb = -s * 0.5; P.af = -s * 0.45; P.ab = s * 0.45; P.bob = -Math.abs(s) * 1.5; P.cape = 0.6; }
  if (anim === 'run') { P.lf = s * 0.95; P.lb = -s * 0.95; P.af = -s * 0.9; P.ab = s * 0.9; P.bob = -Math.abs(s) * 3; P.lean = 0.22; P.cape = 1.1; }
  if (anim === 'attack') { const k = [-2.5, -2.7, 1.2, 1.7, 1.2, 0.5][i]; P.af = k; P.w = k < 0 ? 0.2 : 0.4; P.lean = i >= 2 && i <= 3 ? 0.32 : -0.08; P.smear = i === 2 || i === 3; P.lf = 0.45; P.lb = -0.35; P.crouch = i >= 2 ? 2 : 0; P.cape = 0.8; }
  if (anim === 'hit') { P.lean = -0.35; P.af = -0.5; P.ab = -0.9; P.flash = i === 0; P.lf = 0.25; P.lb = -0.4; P.cape = -0.2; }
  if (anim === 'block') { P.af = 1.55; P.ab = 1.1; P.crouch = 3; P.lf = 0.4; P.lb = -0.4; P.lean = -0.08; P.flash = i === 0; }
  if (anim === 'down') { P.rot = -[0.5, 1.0, 1.4, 1.57][i]; P.af = -1.4; P.ab = -1.6; P.lf = 0.4; P.lb = 0.2; P.flash = i === 0; }
  if (anim === 'rise') { P.rot = -[1.4, 0.9, 0.4, 0][i]; P.crouch = [6, 5, 3, 0][i]; P.af = 0.5; }
  if (anim === 'cheer') { P.af = -2.9 + s * 0.12; P.ab = -2.7 - s * 0.12; P.bob = s > 0 ? -4 : 0; P.cape = 0.5; }
  return P;
}

function frame(look, col, P) {
  const W = F, buf = new Uint8ClampedArray(W * W * 4);
  const put = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= W || y >= W) return; const o = (y * W + x) * 4; buf[o] = c[0]; buf[o + 1] = c[1]; buf[o + 2] = c[2]; buf[o + 3] = 255; };
  const blob = (x, y, r, c) => { for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r + r * 0.6) put(x + dx, y + dy, c); };
  const rect = (x, y, w, h, c) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) put(x + i, y + j, c); };
  const line = (x0, y0, x1, y1, th, c) => { const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0))); for (let k = 0; k <= n; k++) { const x = x0 + (x1 - x0) * k / n, y = y0 + (y1 - y0) * k / n; if (th <= 1) put(x, y, c); else rect(Math.round(x - th / 2), Math.round(y - th / 2), th, th, c); } };
  const end = (x, y, a, L) => [x + Math.sin(a) * L, y + Math.cos(a) * L];
  const A = hex(col), Ad = shade(A, 0.62), Al = shade(A, 1.25);
  const B = look.body === 'agent' ? A : hex(look.body), Bd = shade(B, 0.65), Bl = shade(B, 1.22);
  const SK = hex(look.skin), SKd = shade(SK, 0.72), STEEL = hex('#c9d1de'), STEELd = hex('#7b8496'), WOOD = hex('#7a5232'), GOLD = hex('#e3b54a'), GLOW = look.bone ? hex('#7cf0ff') : hex('#9be7ff');
  const lean = P.lean * 10, by = 88 - P.crouch + P.bob;
  const hip = [48, by - 18], sh = [48 + lean, by - 34], head = [48 + lean * 1.3, by - 44];
  const LEG = 17, ARM = 14;
  // back leg + back arm
  const legC = look.bone ? SK : Bd;
  const kb = end(hip[0] - 2, hip[1], P.lb, LEG); line(hip[0] - 2, hip[1], kb[0], kb[1], 4, shade(legC, 0.8)); rect(kb[0] - 3, kb[1] - 1, 6, 3, hex('#3a2a22'));
  const hb = end(sh[0] - 3, sh[1] + 2, P.ab, ARM); line(sh[0] - 3, sh[1] + 2, hb[0], hb[1], 3, look.bare || look.bone ? SKd : Bd);
  if (look.off === 'shield') { blob(hb[0] + 2, hb[1] - 2, 6, Ad); blob(hb[0] + 2, hb[1] - 2, 4, A); put(hb[0] + 2, hb[1] - 2, GOLD); }
  if (look.off === 'dagger') { const d = end(hb[0], hb[1], P.ab + 1.2, 8); line(hb[0], hb[1], d[0], d[1], 1, STEEL); }
  // cape
  if (look.cape) { const cx = sh[0] - 4, cy = sh[1]; for (let k = 0; k < 18; k++) { const sw = Math.round(-k * P.cape * 0.9 - k * 0.25); rect(cx + sw - 3, cy + k, 5 + (k > 10 ? 1 : 0), 1, k % 5 === 0 ? Ad : A); } }
  // front leg
  const kf = end(hip[0] + 2, hip[1], P.lf, LEG); line(hip[0] + 2, hip[1], kf[0], kf[1], 4, legC); rect(kf[0] - 2, kf[1] - 1, 7, 3, hex('#4a3428'));
  // torso
  if (look.robe) { for (let k = 0; k < 24; k++) { const w = 9 + Math.floor(k / 3); rect(Math.round(sh[0] - w / 2 - lean * (k / 30)), sh[1] + k, w, 1, k % 6 === 5 ? Bd : B); } rect(sh[0] - 5, sh[1] + 14, 10, 2, GOLD); }
  else { for (let k = 0; k < 17; k++) { const x = Math.round(sh[0] - 6 - lean * (k / 17) * 0.6); rect(x, sh[1] + k, 12, 1, B); rect(x + 9, sh[1] + k, 3, 1, Bd); put(x + 1, sh[1] + k, Bl); } rect(sh[0] - 6, sh[1] + 12, 12, 2, look.bone ? Bd : hex('#5a3a22')); put(sh[0], sh[1] + 12, GOLD);
    if (look.bone) for (let k = 2; k < 11; k += 3) rect(sh[0] - 4, sh[1] + k, 8, 1, hex('#e8e2d0'));
    if (look.body === '#9aa4b8') { rect(sh[0] - 7, sh[1] - 1, 5, 4, STEEL); rect(sh[0] + 3, sh[1] - 1, 5, 4, STEEL); } }
  // head
  const hx = head[0], hy = head[1];
  blob(hx, hy, 8, look.head === 'helm' ? (look.bone ? hex('#4b4f5c') : STEELd) : SK); blob(hx - 1, hy - 1, 7, look.head === 'helm' ? (look.bone ? hex('#5e6474') : STEEL) : SK);
  if (look.head === 'helm') { rect(hx + 1, hy - 1, 8, 2, hex('#1a1622')); put(hx + 6, hy - 1, look.bone ? GLOW : hex('#1a1622')); for (let k = 0; k < 7; k++) rect(hx - 3 - k, hy - 9 - Math.round(Math.sin(k / 2) * 2), 3, 3, k < 2 ? Al : A); }
  else { put(hx + 4, hy - 1, look.bone ? GLOW : hex('#1a1622')); put(hx + 4, hy, look.bone ? GLOW : hex('#1a1622')); if (look.bone) { put(hx + 1, hy - 1, GLOW); rect(hx + 1, hy + 4, 6, 1, hex('#5a5448')); } else rect(hx + 3, hy + 4, 3, 1, SKd); }
  if (look.head === 'horns') { rect(hx - 8, hy - 8, 16, 5, STEELd); rect(hx - 7, hy - 9, 14, 3, STEEL); line(hx - 7, hy - 7, hx - 12, hy - 15, 2, hex('#efe6cf')); line(hx + 6, hy - 7, hx + 10, hy - 15, 2, hex('#efe6cf')); rect(hx + 1, hy + 4, 7, 5, hex('#a0522d')); }
  if (look.head === 'hat') { for (let k = 0; k < 16; k++) rect(Math.round(hx - 8 + k * 0.45 - (k > 11 ? (k - 11) * 1.5 : 0)), hy - 6 - k, Math.max(2, 16 - k), 1, k % 5 === 0 ? Ad : A); rect(hx - 11, hy - 6, 22, 2, Ad); put(hx + 1, hy - 12, GOLD); }
  if (look.head === 'hood') { for (let k = -9; k <= 3; k++) { const w = 9 - Math.max(0, -k - 6); rect(hx - w - 1, hy + k, w + 2, 1, k < -6 ? Al : A); } rect(hx - 9, hy - 2, 4, 8, Ad); }
  if (look.beard) { for (let k = 0; k < 8; k++) rect(hx + 1 - (k > 4 ? 1 : 0), hy + 3 + k, 7 - Math.floor(k / 2), 1, hex('#f2efe8')); }
  // front arm + weapon
  const hf = end(sh[0] + 3, sh[1] + 2, P.af, ARM); line(sh[0] + 3, sh[1] + 2, hf[0], hf[1], 3, look.bare || look.bone ? SK : Bl); rect(hf[0] - 1, hf[1] - 1, 3, 3, SK);
  const wa = P.af + P.w;
  if (look.wpn === 'sword') { const tip = end(hf[0], hf[1], wa, 20); line(hf[0], hf[1], tip[0], tip[1], 2, STEEL); line(hf[0], hf[1], ...end(hf[0], hf[1], wa, 6), 1, hex('#ffffff')); const g = end(hf[0], hf[1], wa + 1.57, 3); line(...end(hf[0], hf[1], wa - 1.57, 3), g[0], g[1], 2, GOLD); }
  if (look.wpn === 'axe') { const tip = end(hf[0], hf[1], wa, 22); line(...end(hf[0], hf[1], wa + 3.14, 4), tip[0], tip[1], 2, WOOD); const a1 = end(tip[0], tip[1], wa + 1.5, 6), a2 = end(tip[0], tip[1], wa - 2.9, 7); for (let k = 0; k < 5; k++) line(...end(tip[0], tip[1], wa + 3.14, k), a1[0] + Math.sin(wa + 3.14) * k, a1[1] + Math.cos(wa + 3.14) * k, 2, k < 2 ? STEEL : STEELd); put(a2[0], a2[1], STEEL); }
  if (look.wpn === 'staff') { const top = end(hf[0], hf[1], wa + 3.14, 16), bot = end(hf[0], hf[1], wa, 14); line(bot[0], bot[1], top[0], top[1], 2, WOOD); blob(top[0], top[1], 3, GLOW); put(top[0] - 1, top[1] - 1, [255, 255, 255]); }
  if (look.wpn === 'dagger') { const tip = end(hf[0], hf[1], wa, 10); line(hf[0], hf[1], tip[0], tip[1], 1, STEEL); }
  if (look.wpn === 'crossbow') { const tip = end(hf[0], hf[1], wa, 12); line(hf[0], hf[1], tip[0], tip[1], 2, WOOD); const c1 = end(tip[0], tip[1], wa + 1.57, 6), c2 = end(tip[0], tip[1], wa - 1.57, 6); line(c1[0], c1[1], c2[0], c2[1], 1, STEELd); }
  // outline pass
  const out = new Uint8ClampedArray(buf); const OL = [22, 14, 26];
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { const o = (y * W + x) * 4; if (buf[o + 3]) continue; if ((x > 0 && buf[o - 1]) || (x < W - 1 && buf[o + 7]) || (y > 0 && buf[o - W * 4 + 3]) || (y < W - 1 && buf[o + W * 4 + 3])) { out[o] = OL[0]; out[o + 1] = OL[1]; out[o + 2] = OL[2]; out[o + 3] = 255; } }
  if (P.flash) for (let o = 0; o < out.length; o += 4) if (out[o + 3]) { out[o] = 255; out[o + 1] = 250; out[o + 2] = 240; }
  if (P.smear) { const cx = sh[0] + 3, cy = sh[1] + 2; for (let a = -1.2; a < 1.9; a += 0.04) for (let r = 22; r < 27; r++) { const x = Math.round(cx + Math.sin(a) * r), y = Math.round(cy - Math.cos(a) * r); if (x >= 0 && y >= 0 && x < W && y < W) { const o = (y * W + x) * 4; if (!out[o + 3]) { out[o] = 255; out[o + 1] = 244; out[o + 2] = 214; out[o + 3] = 200 - (r - 22) * 35; } } } }
  return { data: out, rot: P.rot };
}

export function makeSheet(cls, color) {
  const look = LOOK[cls] || LOOK.knight; const c = document.createElement('canvas'); c.width = F * COLS; c.height = F * ROWS.length; const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
  const tmp = document.createElement('canvas'); tmp.width = tmp.height = F; const tg = tmp.getContext('2d');
  ROWS.forEach((anim, r) => { const n = COUNT[anim]; for (let i = 0; i < n; i++) { const fr = frame(look, color, pose(anim, i, n)); tg.clearRect(0, 0, F, F); tg.putImageData(new ImageData(fr.data, F, F), 0, 0);
    if (fr.rot) { g.save(); g.translate(i * F + 48, r * F + 88); g.rotate(fr.rot); g.drawImage(tmp, -48, -88 + Math.abs(fr.rot) * 6); g.restore(); } else g.drawImage(tmp, i * F, r * F); } });
  return c;
}

/** A real sheet from /citadel/sprites/<class>.png, or null (404 or wrong size) → use makeSheet(). */
export function loadSheet(cls, base = '/citadel/sprites/') {
  return new Promise((res) => {
    const im = new Image();
    im.onload = () => res(im.naturalWidth >= F * COLS && im.naturalHeight >= F * ROWS.length ? im : null);
    im.onerror = () => res(null);
    im.src = base + cls + '.png';
  });
}
