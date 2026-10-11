// The Pixel Citadel (2.5D, the MOBILE world): one canvas loop that implements the CitadelEngine contract
// (shared/engine.ts). Ported from web/prototypes/citadel/citadel-pixel.html, minus everything React/DC:
// the HUD is React and only receives view-models through the callbacks.
//
// Honesty (docs/CITADEL-PLAN.md §5): every debate rule comes from shared/director.ts. No floating numbers,
// no HP loss or healing, no knock-downs. Hits, blocks, parries and sparks are animation only, chosen from the
// agent's real vote. Math.random is used only for looks (sparks, flicker, idle timing).
import { BUILDINGS, buildingById } from '../shared/buildings.ts';
import {
  assignClasses, dialogueText, heroScores, pendingClarification, planEffects, roundLine, roundNarration,
  speakerLine, statusSentence, teamBarAfterRound, teamBarAtVerdict, teamBarVM, verdictVM,
} from '../shared/director.ts';
import { RUN, srcOf } from '../shared/vocab.ts';
import { COUNT, ROWS, loadSheet, makeSheet } from './pixel-sprites.js';
import * as W from './pixel-world.js';

const SKY2 = [
  [0, '#060a1c', '#1c2a52', '#5a64a0', '#3a3c62'], [5, '#0d1430', '#343560', '#5e66a0', '#3c3e64'], [6.5, '#5f7fb8', '#f6b88a', '#ffc49a', '#9a8a90'],
  [8.5, '#5d9be0', '#d4e4f0', '#ffffff', '#a8a6b8'], [16.5, '#5a8fd6', '#eadcc2', '#fff4e4', '#a8a2b0'], [18.6, '#3c4f8f', '#f39a6a', '#ffb07a', '#8a7a88'],
  [20, '#0f1638', '#3b3866', '#6068a4', '#3e4066'], [24, '#060a1c', '#1c2a52', '#5a64a0', '#3a3c62']];
const ZOOMS = [1, 1.5, 2, 3];
const ANIM = { idle: 0.9, walk: 0.75, run: 0.48, attack: 0.5, hit: 0.34, block: 0.36, cheer: 0.6 };
const LOOPS = { idle: 1, walk: 1, run: 1, cheer: 1 };
const CLASS = {
  knight: { name: 'Knight' }, barbarian: { name: 'Barbarian' }, mage: { name: 'Mage', ranged: 'bolt' },
  rogue: { name: 'Rogue' }, ranger: { name: 'Ranger', ranged: 'arrow' },
  skwarrior: { name: 'Bone knight', undead: true }, skmage: { name: 'Lich', undead: true, ranged: 'bolt' },
  skrogue: { name: 'Bone rogue', undead: true }, skminion: { name: 'Bone squire', undead: true },
};
const WALK_SP = 46, RUN_SP = 118, MARCH_SP = 250;
const DUEL_Z = 2;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function rng(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
const lerpHex = (a, b, t) => { const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); const A = p(a), B = p(b); return 'rgb(' + A.map((v, i) => Math.round(v + (B[i] - v) * t)).join(',') + ')'; };
/** An array from a raw API response, or null when the endpoint gave nothing (so we never claim "0"). */
const listOf = (D, path, key) => { const v = D && D.raw && D.raw[path]; const a = v && typeof v === 'object' ? v[key] : null; return Array.isArray(a) ? a : null; };
const plural = (n, w, pl = w + 's') => `${n} ${n === 1 ? w : pl}`;

/** Real memory held on a machine: sum of loaded models' GB over its memory. Offline = cold. */
function machineLoad(m) {
  const L = m.loaded || []; const known = L.filter((l) => typeof l.gb === 'number');
  const held = known.reduce((a, l) => a + l.gb, 0);
  return { online: !!m.online, held, mem: m.memoryGb || null, unknown: L.length - known.length, heat: m.online && m.memoryGb ? clamp(held / m.memoryGb, 0, 1) : 0 };
}

/** Owner's reference image → small, colour-reduced canvas (pixel look). A .pixel.png is used as drawn. */
function reduceArt(im, isPixel) {
  const k = isPixel ? 1 : 96 / Math.max(im.width, im.height);
  const w = Math.max(1, Math.round(im.width * k)), h = Math.max(1, Math.round(im.height * k));
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.drawImage(im, 0, 0, w, h);
  if (!isPixel) { try { const d = g.getImageData(0, 0, w, h), a = d.data; for (let i = 0; i < a.length; i += 4) { a[i] = Math.round(a[i] / 51) * 51; a[i + 1] = Math.round(a[i + 1] / 51) * 51; a[i + 2] = Math.round(a[i + 2] / 51) * 51; a[i + 3] = a[i + 3] < 128 ? 0 : 255; } g.putImageData(d, 0, 0); } catch { /* tainted: keep as drawn */ } }
  return c;
}
const loadImage = (src) => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });

class PixelEngine {
  constructor(stage, labels, cb, opts) {
    this.stage = stage; this.labelsEl = labels; this.cb = cb; this.opts = opts || {};
    this.sound = !!this.opts.sound; this.legend = this.opts.legend !== false;
    this.alive = true; this.D = null; this.heroes = []; this.halls = []; this.forges = []; this.trophies = [];
    this.q = null; this.qv = {}; this.parts = []; this.flashes = []; this.proj = []; this.timers = [];
    this.cam = { x: 560, y: 300, z: 1 }; this.goal = { x: 560, y: 300, z: 1 };
    this.sim = 0; this.hitStop = 0; this.shake = 0; this.fw = 0; this.follow = false; this.speakUntil = 0;
    this.keys = {}; this.pointers = new Map(); this.res = ''; this.ft = 16; this.qT = 0; this.lightScale = 1; this.maxParts = 900;
    this.art = new Map(); this.userSheet = new Map(); this.procSheet = new Map(); this.rosterTok = 0; this.replayTok = 0;
    this.winL = [];
  }

  // ── boot ──
  async boot() {
    const cb = this.cb;
    cb.onProgress(5, 'RAISING THE TOWER');
    const cv = this.cv = document.createElement('canvas');
    cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;image-rendering:pixelated;display:block;touch-action:none;cursor:grab;';
    this.stage.appendChild(cv);
    this.g = cv.getContext('2d'); this.lc = document.createElement('canvas'); this.lg = this.lc.getContext('2d');
    try { await Promise.race([document.fonts.load(W.FONT), sleep(1500)]); } catch { /* fallback font */ }
    if (!this.alive) return;
    cb.onProgress(35, 'PAINTING THE TOWER');
    this.paintStatic();
    const names = Object.fromEntries(BUILDINGS.map((b) => [b.id, { fantasy: b.fantasy, plain: b.plain }]));
    this.signs = W.paintSigns(names); this.legendC = W.paintLegend();
    cb.onProgress(75, 'LIGHTING THE TORCHES');
    this.A = { x: (W.AX0 + W.AX1) / 2, y: W.GROUND };
    this.bindInput();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(this.stage);
    this.resize(); this.overview(true);
    this.last = 0; this.raf = requestAnimationFrame((t) => this.loop(t));
    cb.onProgress(100, 'READY'); cb.onReady();
    this.checkArt();
  }

  paintStatic() { this.world = W.paintWorld({ nMach: this.forges.length, art: this.art }); }

  /** Art slots (CITADEL-MODULES Part D): <id>.pixel.png first, then <id>.webp. Missing files are normal. */
  async checkArt() {
    const isImg = (url) => fetch(url, { method: 'HEAD' }).then((r) => r.ok && /^image\//.test(r.headers.get('content-type') || '')).catch(() => false);
    let changed = false;
    await Promise.all(BUILDINGS.map(async (b) => {
      for (const [url, px] of [[`/citadel/art/${b.id}.pixel.png`, true], [`/citadel/art/${b.id}.webp`, false]]) {
        if (!(await isImg(url)) || !this.alive) continue;
        const im = await loadImage(url); if (im && this.alive) { this.art.set(b.id, reduceArt(im, px)); changed = true; }
        return;
      }
    }));
    if (changed && this.alive) this.paintStatic();
  }

  // ── data ──
  setData(D) {
    if (!this.alive || !D) return;
    this.D = D;
    this.halls = (D.halls || []).slice(0, 4);
    this.forges = (D.machines || []).slice(0, 3).map((m, i) => ({ m, x: W.FURN[i], ...machineLoad(m) }));
    const now = Date.now(); const glow = new Map(this.trophies.map((t) => [t.id, t.glow]));
    this.trophies = (D.done || []).slice(0, 8).map((d, i) => ({ id: d.id, d, x: W.CHEST_X(i), y: W.line(W.GUILD_FLOOR), glow: glow.get(d.id) || 0, fresh: !!d.updatedAt && now - Date.parse(d.updatedAt) < 864e5 }));
    const sig = String(this.forges.length); if (sig !== this.paintSig) { this.paintSig = sig; this.paintStatic(); }
    if (!this.heroes.length && !this.q) {
      const hall = this.halls[0]; let agents = (hall && hall.agents) || [], tpl = hall && hall.id;
      if (!agents.length && D.done && D.done[0]) { agents = D.done[0].agents || []; tpl = D.done[0].templateId; }
      if (agents.length) this.setRoster(agents, tpl);
    } else this.heroes.forEach((h) => { const hi = Math.max(0, this.halls.findIndex((t) => t.id === h.tplId)); h.home = { x: W.BANNERS[hi] - 30 + h.i * 20, y: W.line(W.GUILD_FLOOR) }; });
    if (!this.greeted) { this.greeted = true; this.narrate('Welcome back. ' + statusSentence(D) + ' Tap a room to see what it holds.'); }
  }

  async sheetFor(ck, color) {
    if (!this.userSheet.has(ck)) this.userSheet.set(ck, loadSheet(ck));
    const user = await this.userSheet.get(ck); if (user) return user;
    const key = ck + '|' + color; if (!this.procSheet.has(key)) this.procSheet.set(key, makeSheet(ck, color));
    return this.procSheet.get(key);
  }

  /** Party = the first 4 agents. Returns false when superseded by a newer call. */
  async setRoster(agents, tplId) {
    const tok = ++this.rosterTok; const list = agents.slice(0, 4), cls = assignClasses(list);
    const hi = Math.max(0, this.halls.findIndex((t) => t.id === tplId));
    const keep = new Map(this.heroes.map((h) => [h.id + '|' + h.ck, h])); const next = [];
    for (let i = 0; i < list.length; i++) {
      const a = list[i], ck = cls[i]; let h = keep.get(a.id + '|' + ck);
      if (!h) {
        const sheet = await this.sheetFor(ck, a.avatarColor || '#a78bfa');
        if (tok !== this.rosterTok || !this.alive) return false;
        h = { id: a.id, ck, info: CLASS[ck] || CLASS.knight, sheet, x: 0, y: 0, dir: 1, anim: 'idle', at: Math.random(), dur: ANIM.idle, loop: true, lock: 0, path: [], run: false, speed: RUN_SP, score: null, idleT: 3 + Math.random() * 6, wait: 0, placed: false, bang: false };
      }
      h.agent = a; h.name = a.name; h.i = i; h.tplId = tplId; h.home = { x: W.BANNERS[hi] - 30 + i * 20, y: W.line(W.GUILD_FLOOR) };
      if (!h.placed) { h.x = h.home.x; h.y = h.home.y; h.dir = i % 2 ? -1 : 1; h.placed = true; }
      next.push(h);
    }
    if (tok !== this.rosterTok) return false;
    this.heroes = next; this.syncRoster(); return true;
  }

  syncRoster() {
    this.cb.onRoster(this.heroes.map((h) => ({ agentId: h.id, name: h.name, color: h.agent.avatarColor || '#a78bfa', className: (h.info.undead ? '☠ ' : '') + h.info.name.toUpperCase(), role: h.agent.role || '', score: h.score })));
  }

  // ── heroes ──
  play(h, a, o = {}) { const d = ANIM[a] / (o.ts || 1); h.anim = a; h.at = 0; h.dur = d; h.loop = !!(o.loop || LOOPS[a]); h.lock = o.lock === false ? 0 : o.hold ? 1e9 : d; return d; }
  floorOf(y) { return clamp(Math.round((W.GROUND - y) / W.FH), 0, W.NF - 1); }
  updHero(h, dt) {
    let moving = false;
    if (h.wait > 0) h.wait -= dt;
    else if (h.path.length && h.lock < 0.2) {
      const p = h.path[0], dx = p.x - h.x, dy = p.y - h.y, L = Math.hypot(dx, dy), sp = h.run ? h.speed || RUN_SP : WALK_SP, st = sp * dt;
      if (L <= st) { h.x = p.x; h.y = p.y; h.path.shift(); moving = h.path.length > 0; }
      else { h.x += dx / L * st; h.y += dy / L * st; moving = true; }
      if (Math.abs(dx) > 0.5) h.dir = dx > 0 ? 1 : -1;
      if (moving && h.run && Math.random() < dt * 12 && Math.abs(dy) < 1) this.part({ x: h.x - h.dir * 6, y: h.y - 1, vx: -h.dir * 10, vy: -12, g: 30, life: 0.45, col: '#b89870', s: 2 });
    }
    if (!moving && h.faceT) h.dir = h.faceT.x >= h.x ? 1 : -1;
    for (const o of this.heroes) { if (o === h || Math.abs(o.y - h.y) > 4) continue; const d = h.x - o.x; if (Math.abs(d) < 18) h.x += Math.sign(d || 1) * (18 - Math.abs(d)) * (moving ? 0.05 : 0.25); }
    h.at += dt;
    if (h.lock > 0) h.lock -= dt;
    else { const want = moving ? (h.run ? 'run' : 'walk') : 'idle'; if (h.anim !== want || !h.loop) this.play(h, want, { lock: false, ts: want === 'run' ? Math.max(1, (h.speed || RUN_SP) / RUN_SP * 0.8) : 1 }); }
    if (!this.q && !moving && h.lock <= 0 && !h.path.length) { h.idleT -= dt; if (h.idleT < 0) { h.idleT = 6 + Math.random() * 8; this.play(h, 'cheer'); h.lock = 1.2; } }
  }
  pathOut(h, i, slot) {
    const pts = []; let f = this.floorOf(h.y);
    if (!(h.x > W.TX1 && f === 0)) { while (f > 0) { const s = W.stair(f - 1); pts.push({ x: s.tx, y: s.ty }, { x: s.bx, y: s.by }); f--; } pts.push({ x: W.TX1 + 30 + i * 16, y: W.GROUND }); }
    if (h.x < W.AX0) pts.push({ x: W.AX0 + 50 + i * 16, y: W.GROUND });
    pts.push(slot); return pts;
  }
  pathHome(h) {
    const pts = []; let f = this.floorOf(h.y); const hf = this.floorOf(h.home.y);
    if (h.x > W.TX1 - 2 && f === 0) pts.push({ x: W.TX1 + 30 + h.i * 10, y: W.GROUND }, { x: W.stair(0).bx, y: W.GROUND });
    while (f < hf) { const s = W.stair(f); pts.push({ x: s.bx, y: s.by }, { x: s.tx, y: s.ty }); f++; }
    pts.push(h.home); return pts;
  }

  // ── replay director (rules from shared/director.ts) ──
  async startReplay(d, note) {
    if (!d || !this.alive) return; const tok = ++this.replayTok;
    if (this.q) { this.q = null; this.dlg(null); }
    this.cb.onVerdict(null); this.cb.onNeeds(null);
    const ok = await this.setRoster(d.agents || [], d.templateId);
    if (!ok || tok !== this.replayTok || !this.alive) return;
    const n = this.heroes.length;
    this.heroes.forEach((h, i) => { h.slot = { x: this.A.x + (i - (n - 1) / 2) * 120 + (i % 2 ? 10 : -10), y: W.GROUND }; h.score = null; h.faceT = null; h.bang = false; h.run = true; h.speed = MARCH_SP; h.lock = 0; h.wait = i * 0.3; h.path = this.pathOut(h, i, h.slot); });
    this.syncRoster();
    this.q = { d, ri: 0, ti: -1, phase: 'depart', t: 0, paused: false, speed: 1, answered: {}, plan: planEffects(d), discord: null, last: null, cur: null };
    this.qv = { kicker: 'REPLAY · ' + (RUN[d.status] || d.status || 'debate').toUpperCase(), title: d.title, roundLine: 'MARCHING OUT', src: 'Agreement appears after each round', chip: 'pending', live: true };
    this.pushQuest();
    this.narrate(note || `The party marches down the tower to replay “${d.title}”.`);
    this.sfx('horn'); this.battle = true; this.follow = true;
  }
  pushQuest(o) {
    if (o) Object.assign(this.qv, o); const q = this.q; if (!q) return;
    const v = this.qv;
    this.cb.onQuest({ workflowId: q.d.id, kicker: v.kicker, title: v.title, roundLine: v.roundLine, src: v.src, chip: v.chip, live: v.live, paused: q.paused, speed: q.speed, ...teamBarVM(q.discord) });
  }
  dlg(vm) { this.cb.onDialogue(vm); }
  endQuest() {
    const q = this.q; if (!q) return; this.q = null; this.replayTok++; this.battle = false; this.proj = [];
    this.dlg(null); this.cb.onQuest(null); this.cb.onNeeds(null); this.cb.onVerdict(null);
    this.heroes.forEach((h) => { h.bang = false; h.faceT = null; h.lock = 0; h.wait = 0; h.run = true; h.speed = MARCH_SP; h.path = this.pathHome(h); });
    this.follow = true; this.narrate('Quest ended. The party climbs home.');
  }
  nextTurn() {
    const q = this.q, d = q.d, r = d.rounds[q.ri]; q.ti++;
    if (!r || q.ti >= (r.turns || []).length) return this.roundEnd();
    const t = r.turns[q.ti], h = this.heroes.find((x) => x.id === t.agentId) || null;
    q.phase = 'turn'; q.t = 0;
    this.pushQuest({ roundLine: roundLine(d, q.ri, q.ti) });
    if (!h) { // an agent outside the party of four: their words, no duel
      const agent = (d.agents || []).find((a) => a.id === t.agentId);
      const text = dialogueText(t, t.agentName || '');
      q.cur = { h: null, tg: null, t, fx: 'neutral', sub: 'talk', text, dur: Math.min(8, 2.6 + text.length * 0.026), shown: 0 };
      q.speaker = { speaker: speakerLine(t.agentName || 'Agent', 'not in the party', t, agent), color: (agent && agent.avatarColor) || 'var(--go)' };
      this.dlg({ ...q.speaker, text: '' }); return;
    }
    const others = this.heroes.filter((o) => o !== h);
    const tg = q.last && q.last !== h && this.heroes.includes(q.last) ? q.last : others[0] || h; q.last = h;
    const text = dialogueText(t, h.name), fx = (q.plan[q.ri] || [])[q.ti] || 'neutral';
    q.cur = { h, tg, t, fx, sub: 'approach', text, dur: Math.min(8, 2.6 + text.length * 0.026), shown: 0, hit: false, done: false };
    const side = Math.sign(h.x - tg.x) || 1;
    h.path = !h.info.ranged && tg !== h ? [{ x: tg.x + side * 30, y: tg.y }] : []; h.run = true; h.speed = RUN_SP; h.faceT = tg; if (tg !== h) tg.faceT = h;
    q.speaker = { speaker: speakerLine(h.name, h.info.name, t, h.agent), color: h.agent.avatarColor || 'var(--go)' };
    this.dlg({ ...q.speaker, text: '' });
  }
  /** Effect only, from the agent's real vote: endorse = strike lands, amend = glancing blow, object = parry, none = neutral. */
  impact(c) {
    const { h, tg, fx } = c; c.done = true; if (!this.q || !tg || tg === h) return;
    const px = tg.x - (tg.x - h.x) * 0.3, py = tg.y - 30;
    const burst = (n, col, sp) => { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, v = sp * (0.3 + Math.random()); this.part({ x: px, y: py, vx: Math.cos(a) * v, vy: Math.sin(a) * v - sp * 0.3, g: 260, life: 0.25 + Math.random() * 0.35, col, s: Math.random() < 0.3 ? 2 : 1, add: true }); } this.flashes.push({ x: px, y: py, r: 90, life: 0.18, t: 0 }); };
    if (fx === 'strike') { this.play(tg, 'hit'); burst(46, '#ffd27a', 220); this.hitStop = 0.09; this.shake = 4; this.sfx('clash'); }
    else if (fx === 'parry') { this.play(tg, 'block'); burst(26, '#c4b5fd', 170); this.sfx('block'); this.timers.push({ at: this.sim + 0.25, fn: () => { if (this.q) this.play(h, 'hit'); } }); }
    else if (fx === 'glance') { this.play(tg, 'block'); burst(22, '#ffe4a0', 150); this.hitStop = 0.04; this.sfx('block'); }
    else { this.play(tg, 'block'); burst(16, '#cfe8ff', 130); this.hitStop = 0.05; this.sfx('block'); }
  }
  roundEnd() {
    const q = this.q, d = q.d, r = d.rounds[q.ri]; if (!r) return this.verdictPhase();
    this.dlg(null); this.heroes.forEach((h) => { h.faceT = this.A; h.run = false; h.path = [h.slot]; });
    q.discord = teamBarAfterRound(q.discord, r); // unmeasured round: the bar holds
    const sc = heroScores(r, this.heroes.map((h) => h.agent)); this.heroes.forEach((h) => { h.score = sc[h.id] ?? null; }); this.syncRoster();
    this.pushQuest({ roundLine: `ROUND ${r.roundNumber} COMPLETE`, src: 'Measured by: ' + srcOf(r.scoringSource).short });
    this.narrate(roundNarration(r), 'var(--cy)'); q.phase = 'roundPause'; q.t = 0; this.sfx('chime');
  }
  verdictPhase() {
    const q = this.q, d = q.d, cr = d.consensusReport || {}, vm = verdictVM(d);
    q.phase = 'verdict'; q.t = 0; this.dlg(null); this.battle = false; q.discord = teamBarAtVerdict(q.discord, d);
    this.heroes.forEach((h, i) => { h.faceT = null; if (cr.status === 'reached' || (cr.status === 'partial' && i % 2 === 0)) this.timers.push({ at: this.sim + i * 0.15, fn: () => { if (this.q === q) this.play(h, 'cheer', { hold: true }); } }); });
    if (cr.status === 'reached') this.fw = 3.2;
    this.focusOn(this.A.x, W.GROUND - 90, DUEL_Z);
    this.cb.onVerdict(vm);
    const chip = cr.status === 'reached' ? 'ok' : cr.status === 'partial' ? 'warn' : cr.status === 'impasse' || /failed|cancelled/.test(d.status) ? 'fail' : 'warn';
    this.pushQuest({ roundLine: 'VERDICT', kicker: vm.word.toUpperCase(), chip, live: false, src: 'Measured by: ' + vm.src });
    this.narrate(`${vm.word}. ${cr.verdictSummary || ''}`.trim().slice(0, 220), vm.color); this.sfx(cr.status === 'reached' ? 'fanfare' : 'alert');
  }
  director(dt) {
    const q = this.q; if (!q || q.paused) return; q.t += dt; const d = q.d;
    if (q.phase === 'depart') {
      if (this.follow) this.followParty();
      if (this.heroes.every((h) => !h.path.length)) { q.phase = 'ready'; q.t = 0; this.follow = false; this.heroes.forEach((h) => { h.faceT = this.A; h.speed = RUN_SP; }); this.narrate(`Round 1: ${d.rounds[0] ? d.rounds[0].title.replace(/^Round \d+:\s*/, '') : ''}.`); this.focusOn(this.A.x, W.GROUND - 80, DUEL_Z); this.sfx('horn'); }
    }
    if (q.phase === 'ready' && q.t > 1) this.nextTurn();
    if (q.phase === 'turn') {
      const c = q.cur, h = c.h;
      if (h && c.sub === 'approach' && !h.path.length) { c.sub = 'strike'; q.t = 0; c.atk = this.play(h, 'attack'); c.contact = c.atk * (h.info.ranged ? 0.5 : 0.45); this.sfx(h.info.ranged ? 'cast' : 'whoosh'); }
      if (h && c.sub === 'strike') { if (!c.hit && q.t >= c.contact) { c.hit = true; if (h.info.ranged && c.tg !== h) this.proj.push({ x: h.x + h.dir * 20, y: h.y - 40, c, t: 0, dur: 0.3, kind: h.info.ranged }); else this.impact(c); } if (c.done && q.t > c.atk) { c.sub = 'talk'; q.t = 0; } }
      if (c.sub === 'talk') {
        const n = Math.min(c.text.length, Math.floor(q.t * 46));
        if (n > c.shown) { if (Math.floor(n / 6) > Math.floor(c.shown / 6)) this.sfx('blip'); c.shown = n; this.dlg({ ...q.speaker, text: c.text.slice(0, n) }); }
        if (q.t > c.dur) { c.sub = 'back'; if (c.shown < c.text.length) this.dlg({ ...q.speaker, text: c.text }); if (h) { h.path = [h.slot]; h.run = false; h.faceT = null; if (c.tg) c.tg.faceT = null; } }
      }
      if (c.sub === 'back' && (!h || (!h.path.length && h.lock <= 0))) { if (h) h.faceT = this.A; this.nextTurn(); }
    }
    if (q.phase === 'roundPause' && q.t > 2.4) {
      const r = d.rounds[q.ri]; const clar = r ? pendingClarification(d, r.roundNumber, q.answered) : null;
      if (clar) {
        q.phase = 'needs'; q.clar = clar; const asker = clar.questions && clar.questions[0] ? clar.questions[0].agentName : '';
        const who = this.heroes.find((h) => h.name === asker); if (who) who.bang = true; const name = (who && who.name) || asker || 'The party';
        this.cb.onNeeds({ workflowId: d.id, clarification: clar, who: name });
        const k = (clar.questions || []).length; this.narrate(`${name} has ${k} question${k === 1 ? '' : 's'} for you before round ${r.roundNumber + 1}.`, 'var(--go)'); this.sfx('alert');
      } else {
        q.ri++; q.ti = -1; q.last = null;
        if (q.ri >= d.rounds.length) this.verdictPhase();
        else { this.narrate(`Round ${d.rounds[q.ri].roundNumber}: ${d.rounds[q.ri].title.replace(/^Round \d+:\s*/, '')}.`); q.phase = 'ready'; q.t = 0; }
      }
    }
    if (q.phase === 'verdict' && q.t > 4.5) { q.phase = 'return'; this.cb.onVerdict(null); this.heroes.forEach((h, i) => { h.lock = 0; h.faceT = null; h.run = true; h.speed = MARCH_SP; h.wait = i * 0.2; h.path = this.pathHome(h); }); this.follow = true; }
    if (q.phase === 'return') {
      if (this.follow) this.followParty();
      if (this.heroes.every((h) => !h.path.length)) {
        this.q = null; this.follow = false; const tr = this.trophies.find((t) => t.id === d.id); if (tr) tr.glow = 6;
        this.cb.onQuest(null); this.narrate(`The trophy for “${d.title.slice(0, 60)}” is back in the Trophy Hall. Tap the gold chest to read the answer.`, 'var(--go)'); this.sfx('chime'); this.overview();
      }
    }
  }
  followParty() { const n = this.heroes.length || 1; const c = this.heroes.reduce((a, h) => ({ x: a.x + h.x / n, y: a.y + h.y / n }), { x: 0, y: 0 }); this.focusOn(c.x, c.y - 50, DUEL_Z); }

  // ── engine API actions ──
  pause(on) { if (!this.q) return; this.q.paused = !!on; this.pushQuest(); }
  setSpeed(x) { if (!this.q) return; this.q.speed = x === 2 ? 2 : 1; this.pushQuest(); }
  next() { const q = this.q; if (q && q.phase === 'turn' && q.cur && q.cur.sub === 'talk') q.t = 1e3; }
  resume() {
    const q = this.q; if (!q || q.phase !== 'needs') return;
    if (q.clar) q.answered[q.clar.id] = true; this.heroes.forEach((h) => { h.bang = false; });
    this.cb.onNeeds(null); this.narrate('The party carries on.'); q.phase = 'roundPause'; q.t = 99;
  }
  setSound(on) { this.sound = !!on; if (this.master && this.ac) this.master.gain.setTargetAtTime(this.sound ? 0.55 : 0, this.ac.currentTime, 0.1); }
  setView(v) { if (v === 'realm') Object.assign(this.goal, { x: W.WW / 2, y: (W.TOP - 100 + W.GROUND + 60) / 2, z: 1 }); else this.overview(); this.follow = false; }
  focus(t) {
    if (!t) return; let p = null;
    if (t.kind === 'building') p = this.buildingCenter(t.id);
    else if (t.kind === 'guild') { const i = this.halls.findIndex((x) => x.id === t.templateId); p = i >= 0 ? [W.BANNERS[i], W.BANNER_Y + 30] : this.buildingCenter('b05'); }
    else if (t.kind === 'machine') { const f = this.forges.find((x) => x.m.providerId === t.providerId); p = f ? [f.x, W.line(2) - 40] : this.buildingCenter('b17'); }
    else if (t.kind === 'trophy') { const tr = this.trophies.find((x) => x.id === t.workflowId); p = tr ? [tr.x, tr.y - 30] : this.buildingCenter('b04'); }
    else if (t.kind === 'hero') { const h = this.heroes.find((x) => x.id === t.agentId); if (h) p = [h.x, h.y - 40]; }
    if (p) { this.follow = false; this.focusOn(p[0], p[1], Math.max(DUEL_Z, this.goal.z)); }
  }
  buildingCenter(id) {
    const r = W.roomOf(id); if (r) return [(r.x0 + r.x1) / 2, (r.y0 + r.y1) / 2];
    const s = W.SPOTS[id]; return s ? [(s.box[0] + s.box[2]) / 2, (s.box[1] + s.box[3]) / 2 - 20] : null;
  }

  // ── camera ──
  overview(snap) {
    const cw = this.cw || 1280, narrow = cw < 760, all = cw >= W.AX1 - W.TX0 + 120;
    const x = all ? (W.TX0 + W.AX1) / 2 : narrow ? W.BANNERS[1] + 20 : Math.max((W.TX0 + W.TX1) / 2, W.TX0 - W.WALL - 140 + cw / 2);
    Object.assign(this.goal, { x, y: narrow ? W.line(W.GUILD_FLOOR) - 20 : (W.TOP - 100 + W.GROUND + 60) / 2, z: 1 });
    if (snap) Object.assign(this.cam, this.goal);
  }
  focusOn(x, y, z) { this.goal.x = x; this.goal.y = y; if (z) this.goal.z = z; }
  clampView(o) {
    const vw = (this.cw || 1280) / o.z, vh = (this.ch || 720) / o.z;
    o.x = vw >= W.WW ? W.WW / 2 : clamp(o.x, vw / 2 - 40, W.WW - vw / 2 + 40);
    o.y = vh >= W.WBOT - W.WTOP ? (W.WTOP + W.WBOT) / 2 : clamp(o.y, W.WTOP + vh / 2, W.WBOT - vh / 2);
  }
  updCam(dt) {
    const g = this.goal, c = this.cam, K = this.keys, pan = 420 / c.z * dt;
    if (K.a || K.arrowleft) { g.x -= pan; this.follow = false; } if (K.d || K.arrowright) { g.x += pan; this.follow = false; }
    if (K.w || K.arrowup) { g.y -= pan; this.follow = false; } if (K.s || K.arrowdown) { g.y += pan; this.follow = false; }
    c.z = g.z; this.clampView(g);
    const k = 1 - Math.exp(-dt * 4.5); c.x += (g.x - c.x) * k; c.y += (g.y - c.y) * k; this.clampView(c);
    this.resize(); this.shake = Math.max(0, this.shake - dt * 18);
  }
  resize() {
    if (!this.cv) return; const cw = this.stage.clientWidth || 1280, ch = this.stage.clientHeight || 720;
    const Wd = Math.max(1, Math.round(cw / this.cam.z)), H = Math.max(1, Math.round(ch / this.cam.z));
    if (this.cv.width !== Wd || this.cv.height !== H) { this.cv.width = Wd; this.cv.height = H; this.g.imageSmoothingEnabled = false; }
    const wasNarrow = (this.cw || 0) < 760; this.cw = cw; this.ch = ch;
    const r = Wd + '×' + H; if (r !== this.res) { this.res = r; this.cb.onTier(r); }
    if (wasNarrow !== cw < 760 && !this.q && !this.follow) this.overview();
  }
  snapZoom() { this.goal.z = ZOOMS.reduce((b, z) => (Math.abs(z - this.goal.z) < Math.abs(b - this.goal.z) ? z : b), ZOOMS[0]); }

  // ── loop ──
  loop(now) {
    if (!this.alive) return; this.raf = requestAnimationFrame((t) => this.loop(t));
    const raw = this.last ? (now - this.last) / 1000 : 0.016; this.last = now; const dt = Math.min(raw, 0.05);
    // auto quality: a slow device renders the light map at half resolution and keeps fewer particles
    this.ft = this.ft * 0.95 + raw * 1000 * 0.05; this.qT += raw;
    if (this.qT > 2) { this.qT = 0; if (this.ft > 26 && this.lightScale === 1) { this.lightScale = 0.5; this.maxParts = 400; } else if (this.ft < 14 && this.lightScale < 1) { this.lightScale = 1; this.maxParts = 900; } }
    let sdt = dt; if (this.hitStop > 0) { this.hitStop -= dt; sdt *= 0.05; }
    if (this.q) sdt = this.q.paused ? 0 : sdt * this.q.speed;
    this.sim += sdt;
    for (let i = this.timers.length - 1; i >= 0; i--) if (this.sim >= this.timers[i].at) { const f = this.timers[i].fn; this.timers.splice(i, 1); f(); }
    if (this.D) {
      this.director(sdt);
      if (!this.q && this.follow) { this.followParty(); if (this.heroes.every((h) => !h.path.length)) { this.follow = false; this.overview(); } }
    }
    this.heroes.forEach((h) => this.updHero(h, sdt));
    for (let i = this.proj.length - 1; i >= 0; i--) { const p = this.proj[i]; p.t += sdt; const k = Math.min(1, p.t / p.dur), tg = p.c.tg; p.cx = p.x + (tg.x - p.x) * k; p.cy = p.y + (tg.y - 34 - p.y) * k - Math.sin(k * Math.PI) * 10; for (let j = 0; j < 3; j++) this.part({ x: p.cx, y: p.cy, vx: (Math.random() - 0.5) * 20, vy: (Math.random() - 0.5) * 20, life: 0.25, col: p.kind === 'bolt' ? '#a78bfa' : '#ffe4a0', s: 2, add: true }); if (k >= 1) { this.proj.splice(i, 1); this.impact(p.c); } }
    for (let i = this.parts.length - 1; i >= 0; i--) { const p = this.parts[i]; p.age += sdt || dt * 0.05; if (p.age >= p.life) { this.parts.splice(i, 1); continue; } p.vy += p.g * sdt; p.x += p.vx * sdt; p.y += p.vy * sdt; }
    this.updCam(dt); this.draw(dt);
  }
  part(p) { if (this.parts.length < this.maxParts) this.parts.push({ g: 0, age: 0, ...p }); }
  hour() { const d = new Date(); return d.getHours() + d.getMinutes() / 60; }
  sky() { const h = this.hour(); let i = 0; while (i < SKY2.length - 2 && SKY2[i + 1][0] <= h) i++; const a = SKY2[i], b = SKY2[i + 1], t = (h - a[0]) / (b[0] - a[0]); const el = Math.sin((h - 6) / 12 * Math.PI); return { top: lerpHex(a[1], b[1], t), hor: lerpHex(a[2], b[2], t), out: lerpHex(a[3], b[3], t), inn: lerpHex(a[4], b[4], t), night: clamp(-el * 3 + 0.3, 0, 1), el, h }; }

  draw(dt) {
    const g = this.g, cv = this.cv, Wd = cv.width, H = cv.height, D = this.D; const real = performance.now() / 1000;
    const ox = Math.round(this.cam.x - Wd / 2 + (Math.random() - 0.5) * this.shake), oy = Math.round(this.cam.y - H / 2 + (Math.random() - 0.5) * this.shake);
    this.ox = ox; this.oy = oy; const X = (x) => Math.round(x - ox), Y = (y) => Math.round(y - oy);
    const rect = (x, y, w, h, col) => { g.fillStyle = col; g.fillRect(X(x), Y(y), Math.round(w), Math.round(h)); };
    const sk = this.skyC && this.skyC.t > real - 2 ? this.skyC : (this.skyC = { ...this.sky(), t: real }); this.night = sk.night;
    const lights = []; const L = (x, y, r, rgb, a = 1) => lights.push([x, y, r, rgb, a]);
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    // sky, stars, sun/moon, mountains, clouds
    const gr = g.createLinearGradient(0, 0, 0, Math.max(1, Y(W.GROUND))); gr.addColorStop(0, sk.top); gr.addColorStop(1, sk.hor); g.fillStyle = gr; g.fillRect(0, 0, Wd, H);
    if (sk.night > 0.05) { g.fillStyle = `rgba(255,255,240,${sk.night * 0.9})`; const r = rng(5); for (let i = 0; i < 160; i++) { const sx = (r() * 3000 - ox * 0.05) % Wd, sy = r() * H * 0.7; if (r() < 0.5 + 0.5 * Math.sin(real * 2 + i)) g.fillRect(Math.round((sx + Wd) % Wd), Math.round(sy), 1, 1); } }
    { const ang = (sk.h - 6) / 12 * Math.PI, isSun = sk.el > 0; const bx = Wd * 0.5 - Math.cos(ang) * Wd * 0.42, by = Y(W.GROUND) - Math.abs(Math.sin(ang)) * H * 0.75 - 20; g.fillStyle = isSun ? 'rgba(255,240,200,.25)' : 'rgba(220,230,255,.15)'; g.beginPath(); g.arc(Math.round(bx), Math.round(by), 22, 0, 7); g.fill(); g.fillStyle = isSun ? '#fff2cc' : '#e8ecff'; g.beginPath(); g.arc(Math.round(bx), Math.round(by), 12, 0, 7); g.fill(); }
    W.MTN.forEach((Lr, li) => { g.fillStyle = lerpHex(Lr.col, '#0a0c18', sk.night * 0.6); g.beginPath(); g.moveTo(0, H); Lr.pts.forEach(([x, hh]) => g.lineTo(Math.round(x - ox * Lr.f - 200), Math.round(Y(W.GROUND) - hh * (1.4 - li * 0.25)))); g.lineTo(Wd, H); g.closePath(); g.fill(); });
    g.fillStyle = lerpHex('#ffffff', '#4a5070', sk.night); g.globalAlpha = 0.55;
    for (let i = 0; i < 6; i++) { const cx = ((i * 520 + real * (6 + i * 2)) % 3600) - 400 - ox * 0.3, cy = Y(W.WTOP + 80 + i * 40) + oy * 0.6; g.fillRect(Math.round(cx), Math.round(cy), 90, 8); g.fillRect(Math.round(cx + 18), Math.round(cy - 6), 50, 8); }
    g.globalAlpha = 1;
    g.drawImage(this.world, -ox, W.WTOP - oy);

    // ── live dressing ──
    const flame = (x, y, s = 1) => { const f = Math.sin(real * 18 + x) > 0; g.fillStyle = '#ff7a1a'; g.fillRect(X(x - 3 * s), Y(y - 6 * s), Math.round(6 * s), Math.round(6 * s)); g.fillStyle = '#ffc040'; g.fillRect(X(x - 2 * s), Y(y - (f ? 9 : 8) * s), Math.round(4 * s), Math.round(6 * s)); g.fillStyle = '#fff4c0'; g.fillRect(X(x - 1 * s), Y(y - 5 * s), Math.round(2 * s), Math.round(3 * s)); };
    for (const [tx, ty] of W.TORCHES) { rect(tx - 2, ty, 4, 10, '#3a2a1a'); flame(tx, ty); L(tx, ty - 4, 74 + Math.sin(real * 9 + tx) * 5, '255,170,90', 0.95); }
    for (const [lx, ly] of W.LAMPS) { rect(lx, ly - 30, 1, 27, '#2a2420'); rect(lx - 3, ly - 4, 7, 2, '#2a2420'); rect(lx - 2, ly - 2, 5, 5, Math.sin(real * 11 + lx) > -0.8 ? '#ffd27a' : '#f0b860'); rect(lx - 3, ly + 3, 7, 1, '#2a2420'); L(lx, ly, 60 + Math.sin(real * 7 + lx) * 3, '255,190,110', 0.85); }
    for (const [lx, ly] of W.MINE_LAMPS) { rect(lx - 2, ly - 2, 5, 6, '#ffb040'); rect(lx - 3, ly - 3, 7, 1, '#2a2420'); L(lx, ly, 70, '255,170,80', 0.9); }
    // smithies: one furnace per machine, fire = real memory held / memory size; offline = cold
    this.forges.forEach((f, i) => {
      const fy = W.line(2);
      if (!f.online) { rect(f.x - 10, fy - 12, 20, 4, '#3a3434'); rect(f.x - 6, fy - 14, 3, 2, '#4a4444'); return; }
      const k = f.heat, s = 0.35 + 0.65 * k;
      for (let j = 0; j < 4; j++) { const w = Math.max(2, Math.round((22 - j * 5) * (0.6 + 0.4 * s))); g.fillStyle = ['#ff5a14', '#ff9a2a', '#ffd060', '#fff2b0'][j]; g.fillRect(X(f.x - w / 2), Y(fy - 10 - j * 3 * s - (Math.sin(real * 12 + j + i) > 0 ? 1 : 0)), w, Math.max(1, Math.round((10 - j) * s))); }
      L(f.x, fy - 20, 34 + k * 120 + Math.sin(real * 10 + i) * 6, '255,120,40');
      if (Math.random() < dt * (1 + k * 18)) this.part({ x: f.x + (Math.random() - 0.5) * 12, y: fy - 24, vx: (Math.random() - 0.5) * 30, vy: -60 - Math.random() * 60, g: 20, life: 1, col: '#ffb040', s: 1, add: true });
    });
    // bellows house: one bellows per model server; pumping = online
    const provs = D ? (D.providers || []).filter((p) => p.enabled !== false).slice(0, 4) : [];
    provs.forEach((p, i) => {
      const bx = W.BELLOWS_X(i), fy = W.line(2), on = p.status === 'online'; const s = on ? Math.sin(real * 3.2 + i * 1.3) * 0.5 + 0.5 : 0.15; const h = Math.round(5 + s * 9);
      rect(bx - 12, fy - 8, 26, 3, '#6e4a2e'); rect(bx - 10, fy - 5, 3, 5, '#4a3020'); rect(bx + 8, fy - 5, 3, 5, '#4a3020');
      for (let k = 0; k < h; k++) rect(bx - 9 + k * 0.2, fy - 8 - k - 1, 20 - k * 0.6, 1, on ? (k % 3 ? '#7a3a2a' : '#5a2a1e') : (k % 3 ? '#4a4044' : '#3a3438'));
      rect(bx - 12, fy - 8 - h - 3, 26, 3, '#7a5232'); rect(bx + 14, fy - 8 - h - 2, 8, 2, '#4a3020'); rect(bx - 19, fy - 9, 8, 2, '#9aa4b8');
      if (on && Math.cos(real * 3.2 + i * 1.3) < -0.9 && Math.random() < 0.5) this.part({ x: bx - 20, y: fy - 8, vx: -30, vy: -6, g: -6, life: 0.6, col: '#8a8494', s: 2, smoke: true });
    });
    // orb on the roof: glow = system health (monitor.overallStatus)
    {
      const st = String((D && D.monitor && D.monitor.overallStatus) || '').toLowerCase();
      const hs = /^(ok|healthy|good)$/.test(st) ? [1, '#0e7490', '#22d3ee', '60,220,255'] : /warn|degrad/.test(st) ? [0.7, '#0e5f6e', '#67c6d4', '120,200,220'] : /crit|error|down|fail/.test(st) ? [0.45, '#701a1a', '#e05a50', '255,90,80'] : [0.5, '#3a4a55', '#8a9aa5', '150,170,190'];
      const x = W.ORB.x, y = W.ORB.y + Math.sin(real * 1.6) * 3;
      g.fillStyle = hs[1]; g.beginPath(); g.arc(X(x), Y(y), 10, 0, 7); g.fill(); g.fillStyle = hs[2]; g.beginPath(); g.arc(X(x - 1), Y(y - 1), 8, 0, 7); g.fill(); rect(x - 4, y - 5, 3, 3, '#e0fdff');
      L(x, y, 150 * hs[0] + (this.speakUntil > real ? 40 : 0) + Math.sin(real * 3) * 10, hs[3]);
      if (Math.random() < dt * 8 * hs[0]) this.part({ x: x + (Math.random() - 0.5) * 16, y, vx: 0, vy: 14, life: 1.2, col: hs[2], s: 1, add: true });
    }
    // guild halls: one banner per panel hall (D.halls), blue / red / green / yellow
    this.halls.forEach((hall, i) => { const bx = W.BANNERS[i], by = W.BANNER_Y; for (let k = 0; k < 44; k++) { const sw = Math.round(Math.sin(real * 1.8 + k * 0.12 + i) * k * 0.05); rect(bx - 12 + sw, by + k, 24, 1, k % 11 === 10 ? '#00000055' : W.BCOL[i]); } rect(bx - 4, by + 14, 8, 8, '#e3b54a'); });
    // trophy hall: one chest per finished debate (max 8); new in the last 24 h = soft glow
    this.trophies.forEach((t) => { rect(t.x - 6, t.y - 9, 12, 9, '#5a3a14'); rect(t.x - 6, t.y - 10, 12, 3, '#e3b54a'); rect(t.x - 1, t.y - 7, 2, 3, '#e3b54a'); rect(t.x - 5, t.y - 10, 3, 1, '#fff2b0');
      if (t.glow > 0) { t.glow -= dt; L(t.x, t.y - 8, 50, '255,210,90'); if (Math.random() < dt * 16) this.part({ x: t.x + (Math.random() - 0.5) * 10, y: t.y - 8, vx: 0, vy: -30, life: 0.8, col: '#ffe08a', s: 1, add: true }); }
      else if (t.fresh) L(t.x, t.y - 8, 22 + Math.sin(real * 2 + t.x) * 3, '255,210,90', 0.7); });
    // harbour: one ship per published API (max 3); sails up = accepting calls
    { const apis = listOf(D, '/published-apis', 'apis') || [], Hb = W.HARBOUR; const wl = Hb.y + 25;
      for (let k = 0; k < 5; k++) rect(Hb.x - Hb.w / 2 + ((real * 9 + k * 23) % Hb.w), wl + 4 + (k % 3) * 5, 3, 1, '#9cc4e4');
      apis.slice(0, 3).forEach((a, i) => { const sx = Hb.x - Hb.w / 2 + 18 + i * 30, sy = wl + Math.round(Math.sin(real * 1.5 + i)); rect(sx - 8, sy - 3, 16, 4, '#5a3a22'); rect(sx - 6, sy + 1, 12, 1, '#3a2416'); rect(sx, sy - 17, 1, 14, '#3a2416');
        if (a.status === 'active') { for (let k = 0; k < 10; k++) rect(sx + 1, sy - 16 + k, Math.max(1, 7 - Math.abs(k - 5) * 0.6), 1, '#f2efe8'); } else rect(sx - 3, sy - 15, 7, 2, '#c9b48a'); }); }
    // quest board: pinned notices, red = needs your answer, blue = running
    { const wf = (D && D.workflows) || []; let k = 0; const pin = (col) => { if (k >= 8) return; const x = W.BOARD.x - 28 + (k % 4) * 14, y = W.BOARD.y + 6 + Math.floor(k / 4) * 18; rect(x, y, 11, 14, '#efe6cf'); rect(x + 2, y + 5, 7, 1, '#8a7a5a'); rect(x + 2, y + 8, 5, 1, '#8a7a5a'); rect(x + 4, y - 1, 3, 3, col); k++; };
      wf.filter((w) => w.status === 'awaiting_input').forEach(() => pin('#ef4444')); wf.filter((w) => w.status === 'running').forEach(() => pin('#3b82f6')); }
    // gatehouse: portcullis up = signed in (or no sign-in needed)
    { const au = (D && D.raw && D.raw['/auth/status']) || {}; const open = au.authRequired === false || au.authenticated === true; const P = W.PORTCULLIS, fy = W.line(0); const hh = open ? 12 : P.h;
      for (let k = 0; k < 6; k++) { const x = P.x - P.w / 2 + 5 + k * 10; rect(x, fy - P.h - 4, 2, hh + 4, '#55505e'); rect(x, fy - P.h + hh - 2, 2, 3, '#7b8496'); }
      for (let y = fy - P.h + 4; y < fy - P.h + hh; y += 12) rect(P.x - P.w / 2 + 3, y, P.w - 6, 2, '#47424f'); }
    // armoury: a lit weapon per model loaded now
    { const loaded = D ? (D.machines || []).flatMap((m) => m.loaded || []) : []; const fy = W.line(3);
      loaded.slice(0, 8).forEach((l, i) => { const x = W.RACK_X(i) + 3; rect(x, fy - 64, 2, 38, '#c9d1de'); rect(x, fy - 64, 1, 38, '#eef2f8'); rect(x - 3, fy - 27, 8, 2, '#e3b54a'); rect(x, fy - 25, 2, 6, '#6e4a2e'); if (Math.sin(real * 2 + i * 1.7) > 0.96) rect(x - 1, fy - 60 + i * 3, 4, 1, '#ffffff'); L(x, fy - 46, 20, '160,200,255', 0.6); }); }
    // clock tower: real local time; pendulum swings
    { const d = new Date(), c = W.CLOCK; const ha = ((d.getHours() % 12) + d.getMinutes() / 60) / 12 * Math.PI * 2, ma = d.getMinutes() / 60 * Math.PI * 2;
      for (let t = 0; t < 8; t++) rect(c.x + Math.sin(ha) * t, c.y - Math.cos(ha) * t, 2, 2, '#2a1a10'); for (let t = 0; t < 12; t++) rect(c.x + Math.sin(ma) * t, c.y - Math.cos(ma) * t, 1, 1, '#2a1a10'); rect(c.x - 1, c.y - 1, 2, 2, '#b8913a'); L(c.x, c.y, 34, '255,230,170', 0.5);
      const p = W.PENDULUM, a = Math.sin(real * 2.2) * 0.35; for (let t = 0; t < 38; t++) rect(p.x + Math.sin(a) * t, p.y + Math.cos(a) * t, 1, 1, '#b8913a'); g.fillStyle = '#e3b54a'; g.beginPath(); g.arc(X(p.x + Math.sin(a) * 40), Y(p.y + Math.cos(a) * 40), 5, 0, 7); g.fill(); }
    // courier station: a letter on the counter per request still waiting or running
    { const reqs = listOf(D, '/orchestrator/requests', 'requests') || []; const n = reqs.filter((r) => !/completed|failed|cancel/.test(String(r.status || ''))).length; const fy = W.line(1);
      for (let i = 0; i < Math.min(8, n); i++) { const x = W.LETTER_X(i); rect(x, fy - 32, 10, 6, '#efe6cf'); rect(x + 4, fy - 30, 2, 2, '#c0392b'); } }
    // arena braziers + doves
    [W.AX0 + 60, W.AX0 + 250, W.AX1 - 250, W.AX1 - 60].forEach((bx) => { const by = W.GROUND - 64; rect(bx - 2, by, 4, 64, '#3a2a1a'); rect(bx - 7, by - 4, 14, 5, '#2c2420'); flame(bx, by - 3, 1.6); L(bx, by - 10, 120 + Math.sin(real * 8 + bx) * 8, '255,160,70'); if (Math.random() < dt * 10) this.part({ x: bx, y: by - 14, vx: (Math.random() - 0.5) * 10, vy: -40, life: 0.6, col: '#ffa040', s: 1, add: true }); });
    for (let i = 0; i < 3; i++) { const a = real * (0.8 + i * 0.2) + i * 2; const dx = W.TX0 - 60 + Math.cos(a) * 30, dy = W.line(3) - 20 + Math.sin(a * 2) * 10; rect(dx, dy, 3, 2, '#f1ece0'); rect(dx + (Math.sin(real * 20 + i) > 0 ? -2 : 3), dy - 1, 2, 1, '#f1ece0'); }

    // ── heroes ──
    this.heroes.slice().sort((a, b) => a.y - b.y).forEach((h) => {
      const n = COUNT[h.anim] || 1, row = ROWS.indexOf(h.anim); let fi = Math.floor(h.at / h.dur * n); fi = h.loop ? fi % n : Math.min(n - 1, fi);
      const x = X(h.x), y = Y(h.y); g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x - 12, y - 1, 24, 3);
      g.save(); g.translate(x, 0); if (h.dir < 0) g.scale(-1, 1); g.drawImage(h.sheet, fi * 96, row * 96, 96, 96, -48, y - 88, 96, 96); g.restore();
      if (h.info.ranged === 'bolt') L(h.x + h.dir * 10, h.y - 60, 34, '120,220,255');
    });
    this.proj.forEach((p) => { if (p.cx == null) return; rect(p.cx - 2, p.cy - 2, 4, 4, p.kind === 'bolt' ? '#d8ccff' : '#fff2c0'); L(p.cx, p.cy, 60, p.kind === 'bolt' ? '160,130,255' : '255,220,140'); });
    this.parts.forEach((p) => { if (p.add) return; const f = p.age / p.life; g.globalAlpha = p.smoke ? 0.35 * (1 - f) : 1 - f; const s = p.smoke ? p.s + f * 6 : p.s; rect(p.x - s / 2, p.y - s / 2, s, s, p.col); }); g.globalAlpha = 1;
    this.flashes = this.flashes.filter((f) => (f.t += dt) < f.life); this.flashes.forEach((f) => L(f.x, f.y, f.r * (1 - f.t / f.life * 0.5), '255,240,200'));
    if (this.fw > 0) { this.fw -= dt; if (Math.random() < dt * 4) { const x = this.A.x + (Math.random() - 0.5) * 420, y = W.GROUND - 200 - Math.random() * 90; const col = ['#ffd060', '#7cc8ff', '#c084fc', '#6ee7a0'][Math.floor(Math.random() * 4)]; for (let i = 0; i < 60; i++) { const a = Math.random() * 6.28, v = 40 + Math.random() * 90; this.part({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 60, life: 1.2 + Math.random() * 0.5, col, s: 2, add: true }); } this.flashes.push({ x, y, r: 220, life: 0.4, t: 0 }); this.sfx('pop'); } }

    // ── 2.5D lighting: ambient + radial lights (lighter), multiplied over the scene, then additive cores ──
    { const lc = this.lc, lg = this.lg, ls = this.lightScale; const LW = Math.ceil(Wd * ls), LH = Math.ceil(H * ls);
      if (lc.width !== LW || lc.height !== LH) { lc.width = LW; lc.height = LH; }
      lg.setTransform(ls, 0, 0, ls, 0, 0); lg.globalCompositeOperation = 'source-over'; lg.fillStyle = sk.out; lg.fillRect(0, 0, Wd, H);
      lg.fillStyle = sk.inn; lg.fillRect(X(W.TX0 - W.WALL), Y(W.TOP + 8), W.TX1 - W.TX0 + W.WALL * 2, W.MINE.y1 - W.TOP);
      lg.globalCompositeOperation = 'lighter';
      for (const [x, y, r, rgb, a] of lights) { const sx = X(x), sy = Y(y); if (sx + r < 0 || sy + r < 0 || sx - r > Wd || sy - r > H) continue; const gg = lg.createRadialGradient(sx, sy, 0, sx, sy, r); gg.addColorStop(0, `rgba(${rgb},${a})`); gg.addColorStop(1, 'rgba(0,0,0,0)'); lg.fillStyle = gg; lg.fillRect(sx - r, sy - r, r * 2, r * 2); }
      g.globalCompositeOperation = 'multiply'; g.imageSmoothingEnabled = ls < 1; g.drawImage(lc, 0, 0, Wd, H); g.imageSmoothingEnabled = false;
      g.globalCompositeOperation = 'lighter';
      for (const [x, y, r, rgb] of lights) { const rr = r * 0.22, sx = X(x), sy = Y(y); if (sx + rr < 0 || sy + rr < 0 || sx - rr > Wd || sy - rr > H) continue; const gg = g.createRadialGradient(sx, sy, 0, sx, sy, rr); gg.addColorStop(0, `rgba(${rgb},.35)`); gg.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gg; g.fillRect(sx - rr, sy - rr, rr * 2, rr * 2); }
      this.parts.forEach((p) => { if (!p.add) return; g.globalAlpha = 1 - p.age / p.life; rect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s, p.col); });
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; }
    g.fillStyle = `rgba(${sk.night > 0.5 ? '120,130,190' : '230,225,210'},0.06)`; for (let i = 0; i < 3; i++) g.fillRect(0, Y(W.GROUND - 14 - i * 10 + Math.sin(real * 0.5 + i) * 3), Wd, 8);

    // ── unlit overlays: wall signs, legend, hero names + real sign-off score bars ──
    g.drawImage(this.signs, -ox, W.WTOP - oy);
    if (this.legend) g.drawImage(this.legendC, -ox, W.WTOP - oy);
    g.font = W.FONT; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    this.heroes.forEach((h) => {
      const x = X(h.x), y = Y(h.y) - 64; W.outlined(g, h.name, x, y - 6, h.agent.avatarColor || '#fff');
      if (h.score != null) { const s = clamp(h.score, 0, 100); g.fillStyle = '#0b0a12'; g.fillRect(x - 15, y - 2, 30, 5); g.fillStyle = '#3a1418'; g.fillRect(x - 14, y - 1, 28, 3); g.fillStyle = s > 50 ? '#4ade80' : s > 25 ? '#fbbf24' : '#f87171'; g.fillRect(x - 14, y - 1, Math.round(28 * s / 100), 3); }
      if (h.bang) { g.font = '16px Silkscreen, monospace'; W.outlined(g, '!', x, y - 16, '#d4a843'); g.font = W.FONT; }
    });
    g.textAlign = 'left';
    const hp = this.hoverPick; if (hp && hp.box) { const [x0, y0, x1, y1] = hp.box; g.strokeStyle = '#d4a843'; g.lineWidth = 1; g.strokeRect(X(x0) + 0.5, Y(y0) + 0.5, Math.round(x1 - x0), Math.round(y1 - y0)); }
  }

  // ── input & picking ──
  bindInput() {
    const cv = this.cv;
    const on = (el, ev, fn, o) => { el.addEventListener(ev, fn, o); if (el === window) this.winL.push([ev, fn, o]); };
    on(cv, 'contextmenu', (e) => e.preventDefault());
    on(cv, 'pointerdown', (e) => {
      try { cv.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 1) this.drag = { x: e.clientX, y: e.clientY, moved: 0 };
      else if (this.pointers.size === 2) { const [a, b] = [...this.pointers.values()]; this.pinch = { d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, z0: this.goal.z }; this.drag = null; this.noTap = true; }
      if (e.pointerType !== 'mouse') this.clearHover();
    });
    on(cv, 'pointermove', (e) => {
      const p = this.pointers.get(e.pointerId); if (p) { p.x = e.clientX; p.y = e.clientY; }
      if (this.pinch && this.pointers.size >= 2) { const [a, b] = [...this.pointers.values()]; const z = clamp(this.pinch.z0 * Math.hypot(a.x - b.x, a.y - b.y) / this.pinch.d0, ZOOMS[0], ZOOMS[ZOOMS.length - 1]); this.goal.z = this.cam.z = z; this.follow = false; return; }
      if (this.drag) {
        const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y; this.drag.moved += Math.abs(dx) + Math.abs(dy); this.drag.x = e.clientX; this.drag.y = e.clientY;
        if (this.drag.moved > 6) { const k = 1 / this.cam.z; this.goal.x -= dx * k; this.goal.y -= dy * k; this.cam.x -= dx * k; this.cam.y -= dy * k; this.follow = false; cv.style.cursor = 'grabbing'; }
        return;
      }
      if (e.pointerType === 'mouse') this.updHover(e);
    });
    const up = (e) => {
      this.pointers.delete(e.pointerId);
      if (this.pinch) { this.pinch = null; this.snapZoom(); }
      const d = this.drag; this.drag = null; cv.style.cursor = this.hoverPick ? 'pointer' : 'grab';
      if (!this.noTap && d && d.moved < 6 && e.type === 'pointerup') { const p = this.pickAt(e.clientX, e.clientY); if (p) this.pick(p); }
      if (!this.pointers.size) this.noTap = false;
    };
    on(cv, 'pointerup', up); on(cv, 'pointercancel', up);
    on(cv, 'pointerleave', (e) => { if (e.pointerType === 'mouse') this.clearHover(); });
    on(cv, 'wheel', (e) => { e.preventDefault(); const i = ZOOMS.reduce((b, z, k) => (Math.abs(z - this.goal.z) < Math.abs(ZOOMS[b] - this.goal.z) ? k : b), 0); this.goal.z = ZOOMS[clamp(i - Math.sign(e.deltaY), 0, ZOOMS.length - 1)]; }, { passive: false });
    const typing = (t) => !!t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
    on(window, 'keydown', (e) => { if (typing(e.target) || e.ctrlKey || e.metaKey || e.altKey) return; const k = e.key.toLowerCase(); if (/^(w|a|s|d|arrow(up|down|left|right))$/.test(k)) this.keys[k] = true; });
    on(window, 'keyup', (e) => { this.keys[e.key.toLowerCase()] = false; });
    on(window, 'blur', () => { this.keys = {}; });
  }
  clearHover() { if (this.hoverPick) { this.hoverPick = null; this.cb.onHover(null); } if (this.cv) this.cv.style.cursor = 'grab'; }
  updHover(e) {
    const p = this.pickAt(e.clientX, e.clientY);
    if (!p) { this.clearHover(); return; }
    if (!this.hoverPick || this.hoverPick.key !== p.key) this.sfx('tick');
    this.hoverPick = p; this.cv.style.cursor = 'pointer';
    this.cb.onHover({ ...p.info, x: e.clientX, y: e.clientY });
  }
  pick(p) {
    this.ensureAudio(); this.sfx('tick');
    if (p.cam && !this.q) { this.follow = false; this.focusOn(p.cam[0], p.cam[1], Math.max(DUEL_Z, this.goal.z)); }
    this.cb.onPick(p.target);
  }
  /** What is under a viewport point: { key, target, box, info, cam } or null. */
  pickAt(clientX, clientY) {
    if (!this.cv || this.ox == null) return null;
    const r = this.cv.getBoundingClientRect(); const wx = this.ox + (clientX - r.left) / r.width * this.cv.width, wy = this.oy + (clientY - r.top) / r.height * this.cv.height;
    const inn = (b) => wx >= b[0] && wx <= b[2] && wy >= b[1] && wy <= b[3];
    const B = (id) => { const b = buildingById(id); return { title: `${b.fantasy} · ${b.plain}`, was: b.was.join(' · '), sub: this.liveLine(id) }; };
    for (const h of this.heroes) { const b = [h.x - 14, h.y - 60, h.x + 14, h.y]; if (inn(b)) { const a = h.agent || {}; return { key: 'hero:' + h.id, target: { kind: 'hero', agentId: h.id }, box: b, cam: [h.x, h.y - 40], info: { title: `${h.name} · ${h.info.name}`, sub: `${a.role || 'Agent'} · seat model ${a.modelId || '—'}`, was: 'Agent seat in a panel (Studio · Panels)' } }; } }
    for (const t of this.trophies) { const b = [t.x - 8, t.y - 12, t.x + 8, t.y]; if (inn(b)) { const v = verdictVM(t.d); return { key: 'trophy:' + t.id, target: { kind: 'trophy', workflowId: t.id }, box: b, cam: [t.x, t.y - 40], info: { ...B('b04'), sub: `${t.d.title.slice(0, 70)}: ${v.word} · ${v.score} (${v.src})` } }; } }
    for (let i = 0; i < this.halls.length; i++) { const bx = W.BANNERS[i], b = [bx - 14, W.BANNER_Y - 2, bx + 14, W.BANNER_Y + 46]; if (inn(b)) { const t = this.halls[i]; const won = ((this.D && this.D.done) || []).filter((d) => d.templateId === t.id).length; return { key: 'guild:' + t.id, target: { kind: 'guild', templateId: t.id }, box: b, cam: [bx, W.BANNER_Y + 30], info: { ...B('b05'), sub: `${t.title}: ${plural((t.agents || []).length, 'agent')} · ${plural(won, 'answer')}` } }; } }
    for (const f of this.forges) { const b = [f.x - 26, W.line(2) - 64, f.x + 26, W.line(2)]; if (inn(b)) return { key: 'machine:' + f.m.providerId, target: { kind: 'machine', providerId: f.m.providerId }, box: b, cam: [f.x, W.line(2) - 40], info: { ...B('b17'), sub: this.furnaceLine(f) } }; }
    const extra = { b01: [W.ORB.x - 26, W.TOP - 72, W.ORB.x + 26, W.TOP], b19: [W.CLOCK.x - 38, W.TOP - 156, W.CLOCK.x + 38, W.TOP] };
    for (const [id, b] of Object.entries(extra)) if (inn(b)) return { key: 'b:' + id, target: { kind: 'building', id }, box: b, cam: [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2 + 30], info: B(id) };
    for (const rm of W.ROOMS) { const b = [rm.x0, rm.y0, rm.x1, rm.y1]; if (inn(b)) return { key: 'b:' + rm.id, target: { kind: 'building', id: rm.id }, box: b, cam: [(rm.x0 + rm.x1) / 2, (rm.y0 + rm.y1) / 2], info: B(rm.id) }; }
    for (const [id, s] of Object.entries(W.SPOTS)) if (inn(s.box)) return { key: 'b:' + id, target: { kind: 'building', id }, box: s.box, cam: [(s.box[0] + s.box[2]) / 2, s.box[1] + 40], info: B(id) };
    return null;
  }
  furnaceLine(f) {
    const m = f.m; if (!f.online) return `${m.label}: offline, the fire is cold`;
    const extra = f.unknown ? ` (+${plural(f.unknown, 'model')} not reporting size)` : '';
    return f.mem ? `${m.label}: ${f.held.toFixed(1)} GB of ${f.mem} GB held${extra}` : `${m.label}: ${f.held.toFixed(1)} GB held, memory size not reported${extra}`;
  }
  /** One live status line per building, from data only; falls back to what the outside shows. */
  liveLine(id) {
    const b = buildingById(id), D = this.D; if (!D) return b.outside;
    const wf = D.workflows || [], running = wf.filter((w) => w.status === 'running').length, needs = wf.filter((w) => w.status === 'awaiting_input').length;
    const L = (p, k) => listOf(D, p, k);
    switch (id) {
      case 'b01': return statusSentence(D);
      case 'b02': return this.q ? `Replaying “${this.q.d.title.slice(0, 60)}”` : `${plural(D.done.length, 'finished debate')} to replay · ${running} running now`;
      case 'b03': return `${plural(wf.length, 'debate')} · ${running} running · ${needs} need your answer`;
      case 'b04': return `${plural(D.done.length, 'answer')} · newest ${Math.min(8, D.done.length)} on show`;
      case 'b05': return `${plural(D.templates.length, 'panel')} · ${this.halls.length} halls with banners`;
      case 'b09': { const r = L('/orchestrator/requests', 'requests'); return r ? `${plural(r.length, 'request')} · ${r.filter((x) => !/completed|failed|cancel/.test(String(x.status || ''))).length} waiting or running` : b.outside; }
      case 'b10': { const r = L('/orchestrator/batches', 'batches'); return r ? `${plural(r.length, 'batch', 'batches')} · ${r.filter((x) => x.status === 'running').length} running` : b.outside; }
      case 'b11': { const r = L('/services/overview', 'services'); return r ? `${plural(r.length, 'service')} · ${r.filter((x) => x.available).length} available` : b.outside; }
      case 'b12': { const r = L('/published-apis', 'apis'); return r ? `${plural(r.length, 'published API')} · ${r.filter((x) => x.status === 'active').length} accepting calls` : b.outside; }
      case 'b13': { const n = (D.machines || []).reduce((a, m) => a + (m.loaded || []).length, 0); return `${plural(n, 'model')} loaded now on ${plural((D.machines || []).length, 'machine')}`; }
      case 'b17': return `${(D.machines || []).filter((m) => m.online).length} of ${plural((D.machines || []).length, 'machine')} online`;
      case 'b18': { const pr = (D.providers || []).filter((p) => p.enabled !== false); return `${pr.filter((p) => p.status === 'online').length} of ${plural(pr.length, 'model server')} online`; }
      case 'b20': { const au = D.raw && D.raw['/auth/status']; const hv = D.health && D.health.version; const s = !au || au.authRequired == null ? 'sign-in status unknown' : au.authRequired ? (au.authenticated ? 'signed in' : 'sign-in needed') : 'open on this machine'; return `Version ${hv || '—'} · ${s}`; }
      default: return b.outside;
    }
  }

  // ── sound: synthesized pad, battle drums, ambience and SFX (WebAudio; starts only after unlockAudio) ──
  ensureAudio() {
    if (!this.alive) return;
    if (this.ac) { if (this.ac.state === 'suspended') this.ac.resume(); return; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      const ac = this.ac = new AC(); this.master = ac.createGain(); this.master.gain.value = this.sound ? 0.55 : 0; this.master.connect(ac.destination);
      const len = ac.sampleRate * 2.6, ir = ac.createBuffer(2, len, ac.sampleRate); for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6); }
      this.verb = ac.createConvolver(); this.verb.buffer = ir; const vg = ac.createGain(); vg.gain.value = 0.5; this.verb.connect(vg); vg.connect(this.master);
      this.mus = ac.createGain(); this.mus.gain.value = 0.32; this.mus.connect(this.master); this.mus.connect(this.verb);
      this.sfxBus = ac.createGain(); this.sfxBus.gain.value = 0.8; this.sfxBus.connect(this.master); const sv = ac.createGain(); sv.gain.value = 0.25; this.sfxBus.connect(sv); sv.connect(this.verb);
      const nb = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), nd = nb.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1; this.noiseB = nb;
      this.startMusic(); this.startAmb();
    } catch { this.ac = null; }
  }
  osc(type, f, t, dur, vol, dest, o = {}) { const ac = this.ac, os = ac.createOscillator(), g = ac.createGain(); os.type = type; os.frequency.setValueAtTime(f, t); if (o.to) os.frequency.exponentialRampToValueAtTime(o.to, t + (o.tt || dur)); if (o.det) os.detune.value = o.det; const at = o.at || 0.005; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + at); if (o.hold) g.gain.setValueAtTime(vol, t + o.hold); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); let n = os; if (o.lp) { const f2 = ac.createBiquadFilter(); f2.type = 'lowpass'; f2.frequency.value = o.lp; os.connect(f2); n = f2; } n.connect(g); g.connect(dest || this.sfxBus); os.start(t); os.stop(t + dur + 0.05); }
  noise(t, dur, vol, type, f, dest, o = {}) { const ac = this.ac, s = ac.createBufferSource(); s.buffer = this.noiseB; const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, t); if (o.to) fl.frequency.exponentialRampToValueAtTime(o.to, t + dur); fl.Q.value = o.q || 0.8; const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + (o.at || 0.004)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); s.connect(fl); fl.connect(g); g.connect(dest || this.sfxBus); s.start(t, Math.random()); s.stop(t + dur + 0.05); }
  startMusic() {
    const mf = (n) => 440 * Math.pow(2, (n - 69) / 12); const CH = [[50, 57, 62, 65], [46, 53, 58, 62], [53, 57, 60, 65], [48, 55, 60, 64], [50, 57, 62, 65], [43, 50, 58, 62], [45, 52, 57, 61], [45, 52, 57, 64]]; let i = 0;
    const bar = () => { if (!this.ac) return; const t = this.ac.currentTime + 0.05, ch = CH[i++ % CH.length], Lb = 6.4;
      ch.forEach((n, k) => { [-7, 7].forEach((dt) => this.osc('sawtooth', mf(n), t, Lb + 1.5, 0.018, this.mus, { at: 1.8, hold: Lb - 0.5, det: dt, lp: 900 + k * 120 })); });
      this.osc('sine', mf(ch[0] - 12), t, Lb + 1, 0.06, this.mus, { at: 1, hold: Lb - 1 });
      this.osc('sine', mf(ch[0] - 12) * 1.5, t, 1.6, 0.12, this.mus, { to: mf(ch[0] - 12), tt: 0.3 });
      [0, 1, 2, 3, 2, 1, 2, 3].forEach((a, j) => this.osc('triangle', mf(ch[a] + 12), t + 0.4 + j * 0.75, 1.4, 0.022, this.mus));
      if (i % 2 === 0) [0, 2, 3, 1].forEach((a, j) => this.osc('sine', mf(ch[a] + 24), t + 1.2 + j * 1.5, 2, 0.012, this.mus, { at: 0.3 }));
      this.musicT = setTimeout(bar, Lb * 1000); };
    bar();
    this.drumT = setInterval(() => { if (!this.ac || !this.battle) return; const t = this.ac.currentTime + 0.02; [0, 0.33, 0.66, 0.99, 1.16].forEach((o, k) => { this.osc('sine', k === 3 ? 70 : 95, t + o, 0.45, k === 0 ? 0.28 : 0.16, this.mus, { to: 42, tt: 0.3 }); this.noise(t + o, 0.12, 0.05, 'lowpass', 900, this.mus); }); }, 1330);
  }
  startAmb() {
    const ac = this.ac, s = ac.createBufferSource(); s.buffer = this.noiseB; s.loop = true; const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 420; f.Q.value = 0.4; const g = ac.createGain(); g.gain.value = 0.028; const lfo = ac.createOscillator(), lgn = ac.createGain(); lfo.frequency.value = 0.07; lgn.gain.value = 0.018; lfo.connect(lgn); lgn.connect(g.gain); lfo.start(); s.connect(f); f.connect(g); g.connect(this.master); s.start();
    this.ambT = setInterval(() => { if (!this.ac) return; const t = ac.currentTime + Math.random() * 0.5; if ((this.night || 0) < 0.5) { if (Math.random() < 0.5) { const b = 2400 + Math.random() * 1600; for (let k = 0; k < 2 + Math.floor(Math.random() * 3); k++) this.osc('sine', b, t + k * 0.11, 0.09, 0.012, this.master, { to: b * (1.2 + Math.random() * 0.3), tt: 0.07 }); } } else for (let k = 0; k < 6; k++) this.osc('sine', 4300, t + k * 0.05, 0.03, 0.006, this.master); }, 1700);
  }
  sfx(k) {
    if (!this.ac || !this.sound) return; const t = this.ac.currentTime + 0.005;
    if (k === 'clash') { this.noise(t, 0.16, 0.5, 'highpass', 2200); [1870, 2730, 3910].forEach((f, i) => this.osc('sine', f * (0.97 + Math.random() * 0.06), t, 0.55 - i * 0.12, 0.06, null)); this.osc('sine', 140, t, 0.2, 0.3, null, { to: 60 }); }
    if (k === 'block') { this.osc('sine', 180, t, 0.18, 0.3, null, { to: 70 }); this.noise(t, 0.06, 0.25, 'bandpass', 1400); this.osc('sine', 1250, t, 0.3, 0.035, null); }
    if (k === 'whoosh') this.noise(t, 0.28, 0.16, 'bandpass', 500, null, { to: 2600, at: 0.08, q: 1.2 });
    if (k === 'cast') { this.osc('sine', 300, t, 0.5, 0.08, null, { to: 1300, tt: 0.35 }); this.noise(t, 0.4, 0.06, 'highpass', 5000, null, { at: 0.1 }); }
    if (k === 'horn') [62, 69].forEach((n, i) => [-5, 5].forEach((d) => this.osc('sawtooth', 440 * Math.pow(2, (n - 69) / 12), t + i * 0.35, 1.2, 0.05, null, { at: 0.08, hold: 0.7, det: d, lp: 1300 })));
    if (k === 'fanfare') [62, 66, 69, 74].forEach((n, i) => [-6, 6].forEach((d) => this.osc('sawtooth', 440 * Math.pow(2, (n - 69) / 12), t + i * 0.18, i === 3 ? 1.8 : 0.5, 0.05, null, { at: 0.03, hold: i === 3 ? 1.2 : 0.3, det: d, lp: 2200 })));
    if (k === 'alert') [0, 0.2].forEach((o, i) => this.osc('triangle', i ? 784 : 659, t + o, 0.35, 0.08, null));
    if (k === 'blip') this.osc('square', 520 + Math.random() * 120, t, 0.03, 0.012, null, { lp: 2000 });
    if (k === 'tick') this.osc('sine', 1600, t, 0.05, 0.02, null);
    if (k === 'chime') [880, 1320, 1760].forEach((f, i) => this.osc('sine', f, t + i * 0.09, 1.4, 0.04, null));
    if (k === 'pop') { this.noise(t, 0.25, 0.2, 'lowpass', 1800); this.osc('sine', 600 + Math.random() * 400, t + 0.05, 0.5, 0.02, null); }
  }
  narrate(text, color) { if (text === this.lastNarr) return; this.lastNarr = text; this.speakUntil = performance.now() / 1000 + 2.2; this.cb.onNarrate(text, color); }

  dispose() {
    if (!this.alive) return; this.alive = false; this.q = null;
    cancelAnimationFrame(this.raf); clearTimeout(this.musicT); clearInterval(this.drumT); clearInterval(this.ambT);
    if (this.ro) this.ro.disconnect();
    this.winL.forEach(([ev, fn, o]) => window.removeEventListener(ev, fn, o)); this.winL = [];
    if (this.ac) { try { this.ac.close(); } catch { /* already closed */ } this.ac = null; }
    if (this.cv) { this.cv.remove(); this.cv = null; }
    this.world = this.signs = this.legendC = null; this.lc = null; this.heroes = []; this.parts = []; this.timers = []; this.art.clear(); this.procSheet.clear();
  }

  api() {
    return {
      setData: (D) => this.setData(D),
      setView: (v) => this.setView(v),
      setSound: (on) => this.setSound(on),
      setLegend: (on) => { this.legend = !!on; },
      replay: (d, note) => { this.startReplay(d, note); },
      pause: (on) => this.pause(on),
      setSpeed: (x) => this.setSpeed(x),
      next: () => this.next(),
      end: () => this.endQuest(),
      resume: () => this.resume(),
      focus: (t) => this.focus(t),
      unlockAudio: () => this.ensureAudio(),
      dispose: () => this.dispose(),
    };
  }
}

/** CreateEngine for the Pixel world (types: enginePixel.d.ts). */
export async function createEnginePixel(stage, labels, cb, opts) {
  const E = new PixelEngine(stage, labels, cb, opts);
  try { await E.boot(); } catch (e) { cb.onError('Could not raise the pixel tower: ' + (e && e.message ? e.message : String(e))); }
  return E.api();
}
