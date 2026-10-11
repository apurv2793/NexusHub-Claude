// The Citadel, 3D world (three.js). Ported from prototypes/citadel-p0/citadel-3d.html (the honest P0).
// It owns the canvas, scene, heroes, camera, audio and debate replays, and reports to the React HUD only
// through the EngineCallbacks in ../shared/engine.ts. All debate rules come from ../shared/director.ts:
// no invented numbers, hits/blocks/sparks/shake are animation only, Math.random only drives looks.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { BUILDINGS, DISTRICTS, artSlots } from '../shared/buildings.ts';
import {
  assignClasses, dialogueText, heroScores, pendingClarification, planEffects, roundLine, roundNarration,
  speakerLine, statusSentence, teamBarAfterRound, teamBarAtVerdict, teamBarVM, verdictVM,
} from '../shared/director.ts';
import { RUN, srcOf } from '../shared/vocab.ts';
import { createAudio } from './audio3d.js';

// ── constants ──
const CLS = {
  knight: { name: 'Knight', race: 'Human', pack: 'KA', file: 'Knight.glb', keep: /^(1H_Sword|Round_Shield|Knight_Helmet|Knight_Cape)$/, atk: ['1H_Melee_Attack_Slice_Diagonal', '1H_Melee_Attack_Chop', '1H_Melee_Attack_Slice_Horizontal'] },
  barbarian: { name: 'Barbarian', race: 'Human', pack: 'KA', file: 'Barbarian.glb', keep: /^(2H_Axe|Barbarian_Hat|Barbarian_Cape)$/, atk: ['2H_Melee_Attack_Chop', '2H_Melee_Attack_Slice', '2H_Melee_Attack_Spin'], idle: '2H_Melee_Idle' },
  mage: { name: 'Mage', race: 'Human', pack: 'KA', file: 'Mage.glb', keep: /^(2H_Staff|Mage_Hat|Mage_Cape)$/, atk: ['Spellcast_Shoot', 'Spellcast_Long'], ranged: 'bolt' },
  rogue: { name: 'Rogue', race: 'Human', pack: 'KA', file: 'Rogue_Hooded.glb', keep: /^(Knife|Knife_Offhand|Rogue_Cape)$/, atk: ['Dualwield_Melee_Attack_Stab', 'Dualwield_Melee_Attack_Slice', 'Dualwield_Melee_Attack_Chop'] },
  ranger: { name: 'Ranger', race: 'Human', pack: 'KA', file: 'Rogue.glb', keep: /^(1H_Crossbow|Rogue_Cape)$/, atk: ['1H_Ranged_Shoot'], ranged: 'arrow' },
  skwarrior: { name: 'Bone knight', race: 'Undead', pack: 'KS', file: 'Skeleton_Warrior.glb', atk: ['Unarmed_Melee_Attack_Punch_A', 'Unarmed_Melee_Attack_Kick', 'Unarmed_Melee_Attack_Punch_B'] },
  skmage: { name: 'Lich', race: 'Undead', pack: 'KS', file: 'Skeleton_Mage.glb', atk: ['Spellcast_Shoot', 'Spellcast_Long'], ranged: 'bolt' },
  skrogue: { name: 'Bone rogue', race: 'Undead', pack: 'KS', file: 'Skeleton_Rogue.glb', atk: ['Unarmed_Melee_Attack_Punch_A', 'Unarmed_Melee_Attack_Kick', 'Unarmed_Melee_Attack_Punch_B'] },
  skminion: { name: 'Bone squire', race: 'Undead', pack: 'KS', file: 'Skeleton_Minion.glb', atk: ['Unarmed_Melee_Attack_Punch_A', 'Unarmed_Melee_Attack_Kick', 'Unarmed_Melee_Attack_Punch_B'] },
};
const GCOL = ['blue', 'red', 'green', 'yellow'];
const hd = (q, r) => (Math.abs(q) + Math.abs(r) + Math.abs(q + r)) / 2;
// Layout (owner 2026-10-11): neighbourhoods by use. Building hexes come from shared/buildings.ts (≥3 tiles
// apart, grouped by `district`); the engine lays a hub-and-spoke road net around them: a plaza ring around the
// castle, one spoke per quarter, short branches to each building's door. Every hex on a road is kept clear.
const key = (q, r) => q + ',' + r;
const isWater = (q, r) => hd(q, r) >= 11 && r >= 5 && q >= -1;
const bhex = (id) => BUILDINGS.find((b) => b.id === id)?.hex || [[0, 0]];
const HEX_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]];
/** Decoration only (not screens): windmill, homes, tavern, well. */
const MILL = [-9, 7];
const HOMES = [[5, -4, 'home_A'], [-4, 5, 'home_B'], [6, -2, 'tavern'], [2, 3, 'well']];
/** Axial hex line (cube lerp + round): every hex a straight segment passes through. */
function hexLine(a, b) {
  const n = hd(b[0] - a[0], b[1] - a[1]), out = [];
  for (let i = 0; i <= n; i++) {
    const t = n ? i / n : 0, x = a[0] + (b[0] - a[0]) * t + 1e-6, z = a[1] + (b[1] - a[1]) * t + 1e-6, y = -x - z;
    let rx = Math.round(x), rz = Math.round(z); const ry = Math.round(y);
    const dx = Math.abs(rx - x), dy = Math.abs(ry - y), dz = Math.abs(rz - z);
    if (dx > dy && dx > dz) rx = -ry - rz; else if (dz >= dy) rz = -rx - ry;
    out.push([rx, rz]);
  }
  return out;
}
/** Pointy-top hex centre in hex-radius units (layout maths only; the scene uses World.ax). */
const hxy = (c) => [Math.sqrt(3) * (c[0] + c[1] / 2), 1.5 * c[1]];
const LAYOUT = (() => {
  const A = bhex('b02')[0], halls = bhex('b05'), smiths = bhex('b17'), mine = bhex('b15')[0], harb = bhex('b12')[0];
  const corners = [[2, 0], [0, 2], [-2, 2], [-2, 0], [0, -2], [2, -2]];
  const ring = corners.map((c, i) => [c, corners[(i + 1) % 6]]);
  /** One road out to each quarter, starting on the plaza ring. */
  const spokes = {
    debate: [[2, 0], [A[0] - 1, A[1]]], // east road to the arena entrance
    builders: [[-2, 0], [Math.min(...halls.map((h) => h[0])) - 1, 0]], // west road = the guild street
    forge: [[1, -2], [mine[0] - 1, mine[1] + 2]], // north road to the mine
    trade: [[1, 1], [harb[0], harb[1] - 1]], // south-east road down to the harbour
    civic: [[-1, 2], bhex('b20')[0]], // south road to the gate
  };
  const smR = smiths[0][1] + 1, laneStart = hexLine(...spokes.forge).find((c) => c[1] === smR) || [0, smR];
  const extra = [
    [laneStart, [Math.min(...smiths.map((c) => c[0])), smR]], // forge lane in front of the smithies
    [spokes.trade[1], [bhex('b10')[0][0] - 1, bhex('b10')[0][1]]], // shore road east
    [spokes.trade[1], [bhex('b09')[0][0] + 1, bhex('b09')[0][1] - 1]], // shore road west
  ];
  const main = [...ring, ...Object.values(spokes), ...extra];
  const mainCells = main.flatMap(([a, b]) => hexLine(a, b));
  const mainSet = new Set(mainCells.map((c) => key(...c)));
  const uniq = [...mainSet].map((k) => k.split(',').map(Number));
  const bset = new Set(BUILDINGS.flatMap((b) => b.hex.map((c) => key(...c))));
  /** Door of each building hex: the nearest main-road cell (hex steps, then straight-line distance). */
  const doors = {}, branches = [];
  for (const b of BUILDINGS) {
    doors[b.id] = b.hex.map((c) => {
      if (b.id === 'b02') return [A[0] - 1, A[1]];
      let best = uniq[0], bd = [1e9, 1e9];
      for (const r of uniq) {
        if (r[0] === c[0] && r[1] === c[1]) continue;
        const [x1, z1] = hxy(c), [x2, z2] = hxy(r), d = [hd(c[0] - r[0], c[1] - r[1]), Math.hypot(x1 - x2, z1 - z2)];
        if (d[0] < bd[0] || (d[0] === bd[0] && d[1] < bd[1])) { bd = d; best = r; }
      }
      if (b.id !== 'b01' && b.id !== 'b20' && bd[0] > 1) branches.push([c, best]);
      return best;
    });
  }
  const roads = [...main, ...branches];
  /** Walkable cells: every road and branch hex except building hexes (the gate is walked through). */
  const walk = new Set(roads.flatMap(([a, b]) => hexLine(a, b)).map((c) => key(...c)).filter((k) => !bset.has(k) || k === key(...bhex('b20')[0])));
  /** Quarter signposts: on each spoke, a few hexes out from the plaza (the Keep itself is the plaza: no sign). */
  const SIGN_AT = { debate: 4, builders: 4, forge: 4, trade: 6, civic: 3 }; // staggered so neighbouring plates don't overlap
  const signs = Object.fromEntries(Object.entries(spokes).map(([d, sp]) => { const l = hexLine(...sp); return [d, { at: l[Math.min(SIGN_AT[d] ?? 4, l.length - 1)], toward: sp[0] }]; }));
  return { A, ring, spokes, main, mainSet, roads, walk, doors, signs, pathCells: roads.flatMap(([a, b]) => hexLine(a, b)) };
})();
/** Shortest walk along the roads between two hexes (BFS over road cells); [] when unreachable. */
function roadPath(from, to) {
  const goal = key(...to), prev = new Map([[key(...from), null]]), q = [from];
  const ok = (c) => LAYOUT.walk.has(key(...c)) || key(...c) === goal;
  while (q.length) {
    const c = q.shift(); if (key(...c) === goal) break;
    for (const [dq, dr] of HEX_DIRS) { const n = [c[0] + dq, c[1] + dr], k = key(...n); if (!prev.has(k) && ok(n)) { prev.set(k, c); q.push(n); } }
  }
  if (!prev.has(goal)) return [];
  const out = []; for (let c = to; c; c = prev.get(key(...c))) out.unshift(c);
  // keep turning points only (straight runs become one leg)
  return out.filter((c, i) => i === 0 || i === out.length - 1 || (c[0] - out[i - 1][0] !== out[i + 1][0] - c[0]) || (c[1] - out[i - 1][1] !== out[i + 1][1] - c[1]));
}
/** Arena: fence radius ×1.3 the prototype's; buildings keep this many hex steps clear of its centre. */
const ARENA_SCALE = 1.3, ARENA_CLEAR = 2;
/** Buildings the prototype already had as KayKit models (kept where they were). */
const KEPT = new Set(['b01', 'b02', 'b05', 'b06', 'b07', 'b09', 'b10', 'b15', 'b17', 'b20']);
/** Local hex overrides when a building's hex in shared/buildings.ts collides (see validateHexes). */
// Empty while the shared catalogue is collision-free (b03's earlier move off the arena ring now lives in
// shared/buildings.ts); validateHexes() warns if that changes.
const HEX_OVERRIDE = {};
/** Stand-ins for buildings the prototype did not have. props: [prop, angle from facing, distance (×S), scale]. */
const STANDIN = {
  b03: { board: true },
  b04: { model: 'yellow/building_tower_base_yellow', props: [['crate_A_big', 1.2, 0.62, 0.55], ['barrel', -1.2, 0.62, 0.6]] },
  b08: { model: 'green/building_tower_B_green' },
  b11: { model: 'green/building_church_green', props: [['flag_green', 0.9, 0.7, 0.8], ['flag_yellow', -0.9, 0.7, 0.8]] },
  b12: { harbour: true },
  b13: { model: 'red/building_tower_catapult_red', props: [['weaponrack', 0.8, 0.66, 0.7], ['weaponrack', -0.8, 0.66, 0.7]] },
  b14: { model: 'blue/building_archeryrange_blue', props: [['target', 0.75, 0.7, 0.7], ['target', -0.75, 0.7, 0.7], ['bucket_arrows', 0, 0.75, 0.6]] },
  b16: { model: 'green/building_home_A_green', props: [['bucket_water', 0.9, 0.64, 0.7], ['barrel', -0.9, 0.64, 0.6], ['crate_open', 0.35, 0.74, 0.5]] },
  b18: { model: 'red/building_home_B_red', props: [['resource_stone', 0.9, 0.64, 0.6], ['sack', -0.9, 0.64, 0.7]] },
  b19: { model: 'yellow/building_tower_A_yellow', clock: true },
};
/** Name plate height (×S above the tile) per building. */
const PLATE_H = { b01: 3.3, b02: 1.6, b05: 2.3, b09: 3.4, b17: 2.4, b19: 3.4, b08: 3.2, b13: 2.6, b03: 1.5, b12: 1.4 };
const TIERS = [{ n: 'ULTRA', pr: 2, sh: 2048 }, { n: 'HIGH', pr: 1.5, sh: 2048 }, { n: 'MEDIUM', pr: 1, sh: 1024 }, { n: 'LOW', pr: 0.8, sh: 1024 }, { n: 'MIN', pr: 0.65, sh: 0 }];
const SKY = [
  [0, 0x8fa3ff, 0.75, 0x3a4a85, 0x1a1f2c, 0.75, 0x050a1c, 0x1c2a52],
  [5, 0x9aa3e8, 0.7, 0x3d4a80, 0x1f1f2a, 0.75, 0x0d1430, 0x343560],
  [6.5, 0xffb37a, 1.4, 0xf3c39b, 0x4b4a3a, 0.7, 0x5f7fb8, 0xf6b88a],
  [8.5, 0xffe6c2, 2.3, 0xcfe3ff, 0x5d6b44, 0.85, 0x5d9be0, 0xd4e4f0],
  [12, 0xfff4e0, 2.6, 0xd9ecff, 0x617048, 0.95, 0x4f93e6, 0xcfe6f7],
  [16.5, 0xffd9a3, 2.4, 0xd8e4f5, 0x606a44, 0.85, 0x5a8fd6, 0xeadcc2],
  [18.6, 0xff9050, 1.6, 0xf2a77f, 0x4a3d34, 0.65, 0x3c4f8f, 0xf39a6a],
  [20, 0x9aa3e8, 0.7, 0x3d4a80, 0x1f1f2a, 0.75, 0x0f1638, 0x3b3866],
  [24, 0x8fa3ff, 0.75, 0x3a4a85, 0x1a1f2c, 0.75, 0x050a1c, 0x1c2a52]];
const MAX_TROPHIES = 12;

function rng(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
const angLerp = (a, b, t) => { let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI; if (d < -Math.PI) d += Math.PI * 2; return a + d * t; };
const angDiff = (a, b) => { let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI; if (d < -Math.PI) d += Math.PI * 2; return d; };
/** GB held by a machine's loaded models; null when the machine (or any model) did not report a size. */
const sumGb = (m) => (Array.isArray(m?.loaded) && m.loaded.every((l) => typeof l.gb === 'number') ? m.loaded.reduce((s, l) => s + l.gb, 0) : null);
const fmtGb = (x) => (x == null ? '—' : (Math.round(x * 10) / 10).toString());

class World {
  constructor(stage, labels, cb, opts) {
    this.stage = stage; this.labelsEl = labels; this.opts = opts || {};
    this.alive = true; this.ready = false;
    // Callbacks are silenced after dispose().
    this.cb = new Proxy(cb, { get: (t, k) => (...a) => { if (this.alive && typeof t[k] === 'function') { try { return t[k](...a); } catch (e) { console.error('citadel callback', k, e); } } } });
    const base = (this.opts.modelBase || '/citadel/models/').replace(/\/?$/, '/');
    this.U = {
      KA: base + 'KayKit-Character-Pack-Adventures-1.0/addons/kaykit_character_pack_adventures/Characters/gltf/',
      KS: base + 'KayKit-Character-Pack-Skeletons-1.0/addons/kaykit_character_pack_skeletons/Characters/gltf/',
      HX: base + 'KayKit-Medieval-Hexagon-Pack-1.0/addons/kaykit_medieval_hexagon_pack/Assets/gltf/',
      DG: base + 'KayKit-Dungeon-Remastered-1.0/addons/kaykit_dungeon_remastered/Assets/gltf/',
    };
    this.view = this.opts.view === 'realm' ? 'realm' : 'tower';
    this.legend = !!this.opts.legend;
    this.audio = createAudio(this.opts.sound !== false);
    this.heroes = []; this.picks = []; this.plates = []; this.domEls = []; this.cache = {}; this.queued = 0; this.loadedN = 0; this.timers = [];
    this.cam = { tx: 0, tz: 0, yaw: 0.9, pitch: 0.9, dist: 60 }; this.goal = { ...this.cam };
    this.sim = 0; this.hitStop = 0; this.shake = 0; this.proj = []; this.fw = 0; this.night = 0;
    this.perf = { acc: 0, n: 0, good: 0, cool: 0 };
    this.q = null; this.D = null; this.bld = {}; this.forges = []; this.halls = []; this.trophies = []; this.cutouts = []; this.boats = [];
    this.lastNarr = ''; this.speakUntil = 0; this.progText = 'RAISING THE REALM'; this.lastPct = 0;
    this.listeners = [];
    this.rosterSerial = 0;
  }

  // Asset paths
  B(n) { return this.U.HX + 'buildings/' + n + '.gltf'; }
  N(n) { return this.U.HX + 'decoration/nature/' + n + '.gltf'; }
  PR(n) { return this.U.HX + 'decoration/props/' + n + '.gltf'; }

  on(target, ev, fn, o) { target.addEventListener(ev, fn, o); this.listeners.push(() => target.removeEventListener(ev, fn, o)); }
  progress(text, cap) {
    if (text) this.progText = text;
    if (cap) this.progCap = cap;
    if (this.ready) return;
    const pct = Math.max(this.lastPct, Math.min(this.progCap || 60, Math.round(4 + 92 * (this.loadedN / Math.max(1, this.queued)))));
    if (pct === this.lastPct && this.progText === this.lastProgText) return;
    this.lastPct = pct; this.lastProgText = this.progText; this.cb.onProgress(pct, this.progText);
  }

  /** Hexes of a building (with any local override). */
  hexOf(id) { return HEX_OVERRIDE[id] || BUILDINGS.find((b) => b.id === id)?.hex || [[0, 0]]; }

  async init() {
    this.cb.onProgress(2, this.progText);
    THREE.Cache.enabled = true;
    this.loader = new GLTFLoader();
    this.validateHexes();
    this.initScene();
    this.loop();
    const artP = this.probeArt();
    await this.buildWorld(); if (!this.alive) return;
    this.progress('RAISING THE BUILDINGS', 92);
    await this.buildFeatures(); if (!this.alive) return;
    this.progress('HANGING THE ART', 98);
    await this.applyArt(await artP); if (!this.alive) return;
    this.applyView(true);
    this.ready = true;
    this.cb.onProgress(100, 'READY');
    this.cb.onReady();
    if (this.pendingD) { const D = this.pendingD; this.pendingD = null; this.setData(D); }
  }

  /** Every building hex must be land, off the hero route, off the arena ring and unique. Logs and lists any collision. */
  validateHexes() {
    const arena = this.hexOf('b02')[0], seen = new Map(), bad = [];
    const route = LAYOUT.mainSet;
    for (const b of BUILDINGS) {
      for (const [q, r] of this.hexOf(b.id)) {
        const k = key(q, r), why = [];
        if (isWater(q, r)) why.push('water');
        if (route.has(k) && b.id !== 'b20') why.push('road');
        if (b.id !== 'b02' && (hd(q - arena[0], r - arena[1]) <= ARENA_CLEAR || Math.hypot(q - arena[0] + (r - arena[1]) / 2, (r - arena[1]) * 0.866) < 2.6)) why.push('arena ring');
        if (seen.has(k)) why.push('shared with ' + seen.get(k));
        if ([MILL, ...HOMES].some((c) => c[0] === q && c[1] === r)) why.push('decoration');
        seen.set(k, b.id);
        if (why.length) bad.push(`${b.id} (${q},${r}): ${why.join(', ')}`);
      }
    }
    // The Harbour must sit on the shore: land, with water next to it.
    const [hq, hr] = this.hexOf('b12')[0];
    if (isWater(hq, hr) || ![[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]].some(([a, b]) => isWater(hq + a, hr + b))) bad.push(`b12 (${hq},${hr}): not on the shore`);
    if (bad.length) console.warn('[citadel3d] building hex collisions:', bad);
    this.hexIssues = bad;
  }

  // ── engine ──
  initScene() {
    const el = this.stage;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    r.setSize(el.clientWidth || 1, el.clientHeight || 1); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.0; r.outputColorSpace = THREE.SRGBColorSpace;
    r.domElement.style.cssText = 'display:block;width:100%;height:100%;filter:saturate(1.08) contrast(1.04);cursor:grab;touch-action:none;';
    el.appendChild(r.domElement);
    const sc = this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, (el.clientWidth || 1) / (el.clientHeight || 1), 0.1, 3200);
    this.hemi = new THREE.HemisphereLight(0xd9ecff, 0x617048, 0.9); sc.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff4e0, 2.5); this.sun.castShadow = true; sc.add(this.sun); sc.add(this.sun.target);
    this.fill = new THREE.DirectionalLight(0x9fb6ff, 0.25); sc.add(this.fill);
    sc.fog = new THREE.Fog(0xcfe6f7, 60, 200);
    this.skyU = { top: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color() } };
    const sky = new THREE.Mesh(new THREE.SphereGeometry(1400, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: this.skyU,
      vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 hor; uniform vec3 sunDir; uniform vec3 sunCol; varying vec3 vD; void main(){ float y = clamp(vD.y,0.,1.); vec3 c = mix(hor, top, pow(y, .55)); float s = max(dot(normalize(vD), normalize(sunDir)), 0.); c += sunCol * (pow(s, 600.) * 2.5 + pow(s, 12.) * .35); if (vD.y < 0.) c = mix(hor, hor*.55, clamp(-vD.y*4.,0.,1.)); gl_FragColor = vec4(c,1.); }',
    }));
    sky.renderOrder = -1; sc.add(sky); this.sky = sky;
    const sg = new THREE.BufferGeometry(), sp = []; const rr = rng(7);
    for (let i = 0; i < 700; i++) { const a = rr() * 6.283, y = 0.08 + rr() * 0.92, rad = Math.sqrt(1 - y * y); sp.push(Math.cos(a) * rad * 1300, y * 1300, Math.sin(a) * rad * 1300); }
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false })); sc.add(this.stars);
    // Moon: shown at night, opposite the (set) sun.
    this.moon = new THREE.Mesh(new THREE.SphereGeometry(24, 20, 12), new THREE.MeshBasicMaterial({ color: 0xe6ecff, fog: false, transparent: true, opacity: 0, depthWrite: false }));
    this.moon.renderOrder = -1; sc.add(this.moon);
    this.fxA = this.pool(1400, true); this.fxN = this.pool(700, false);
    this.ray = new THREE.Raycaster(); this.ndc = new THREE.Vector2(); this.clock = new THREE.Clock(); this.tmpV = new THREE.Vector3();
    this.tier = -1; this.setTier(1);
    this.bindInput(r.domElement);
  }
  setTier(i) {
    const t = TIERS[i]; if (this.tier === i) return; this.tier = i;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, t.pr));
    this.sun.castShadow = t.sh > 0;
    if (t.sh && this.sun.shadow.mapSize.x !== t.sh) { this.sun.shadow.mapSize.set(t.sh, t.sh); if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; } }
    this.cb.onTier('AUTO · ' + t.n);
  }
  pool(n, add) {
    const g = new THREE.BufferGeometry(); const pos = new Float32Array(n * 3), col = new Float32Array(n * 4), size = new Float32Array(n);
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('pc', new THREE.BufferAttribute(col, 4)); g.setAttribute('ps', new THREE.BufferAttribute(size, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { scale: { value: 600 } },
      vertexShader: 'attribute float ps; attribute vec4 pc; varying vec4 vC; uniform float scale; void main(){ vC = pc; vec4 mv = modelViewMatrix * vec4(position,1.); gl_PointSize = ps * scale / -mv.z; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'varying vec4 vC; void main(){ float d = length(gl_PointCoord - .5); float a = smoothstep(.5, .05, d); gl_FragColor = vec4(vC.rgb, vC.a * a); }',
    });
    const pts = new THREE.Points(g, m); pts.frustumCulled = false; this.scene.add(pts);
    return { g, pos, col, size, n, list: [], pts, m };
  }
  emit(P, o) { if (P.list.length < P.n) P.list.push({ g: 0, drag: 0, a: 1, s: 0.2, s1: null, vx: 0, vy: 0, vz: 0, ...o, age: 0 }); }
  updPool(P, dt) {
    let k = 0; const L = P.list;
    for (let i = L.length - 1; i >= 0; i--) {
      const p = L[i]; p.age += dt;
      if (p.age >= p.life) { L[i] = L[L.length - 1]; L.pop(); continue; }
      p.vy += p.g * dt; const dr = Math.exp(-p.drag * dt); p.vx *= dr; p.vy *= dr; p.vz *= dr; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    }
    for (const p of L) {
      const f = p.age / p.life;
      P.pos[k * 3] = p.x; P.pos[k * 3 + 1] = p.y; P.pos[k * 3 + 2] = p.z;
      P.col[k * 4] = p.r; P.col[k * 4 + 1] = p.gg; P.col[k * 4 + 2] = p.b; P.col[k * 4 + 3] = p.a * (1 - f) * Math.min(1, p.age * 12);
      P.size[k] = p.s1 != null ? p.s + (p.s1 - p.s) * f : p.s; k++;
    }
    P.g.setDrawRange(0, k); P.g.attributes.position.needsUpdate = true; P.g.attributes.pc.needsUpdate = true; P.g.attributes.ps.needsUpdate = true;
    P.m.uniforms.scale.value = this.renderer.domElement.height * 0.5;
  }
  gltf(url) {
    if (!this.cache[url]) {
      this.queued++;
      this.cache[url] = this.loader.loadAsync(url).then((g) => {
        g.scene.updateMatrixWorld(true); g.box = new THREE.Box3().setFromObject(g.scene);
        g.scene.traverse((o) => { if (o.isMesh) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach((m) => { if (m.roughness != null) { m.roughness = Math.max(m.roughness, 0.85); m.metalness = 0; } }); } });
        return g;
      }).catch((e) => { console.warn('[citadel3d] asset failed', url, e && e.message); return null; })
        .finally(() => { this.loadedN++; this.progress(); });
    }
    return this.cache[url];
  }
  ax(q, r) { const s = this.S; return this.flat ? { x: s * 1.5 * q, z: s * Math.sqrt(3) * (r + q / 2) } : { x: s * Math.sqrt(3) * (q + r / 2), z: s * 1.5 * r }; }
  baseY(g) { return g && g.box.min.y > this.top * 0.6 ? 0 : this.top; }
  async instance(url, list, cast = true, parent = this.scene) {
    if (!list.length) return; const g = await this.gltf(url); if (!g || !this.alive) return; const by = this.baseY(g);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
    g.scene.traverse((mesh) => {
      if (!mesh.isMesh) return; const im = new THREE.InstancedMesh(mesh.geometry, mesh.material, list.length);
      list.forEach((p, i) => { q.setFromEuler(e.set(0, p.rot || 0, 0)); m4.compose(v.set(p.x, (p.y ?? by), p.z), q, sc.setScalar(p.s || 1)).multiply(mesh.matrixWorld); im.setMatrixAt(i, m4); });
      im.castShadow = cast; im.receiveShadow = true; im.computeBoundingSphere(); parent.add(im);
    });
  }
  async place(url, x, z, rot = 0, s = 1, parent = this.scene) {
    const g = await this.gltf(url); if (!g || !this.alive) return null;
    const o = g.scene.clone(true); o.position.set(x, this.baseY(g), z); o.rotation.y = rot; o.scale.setScalar(s);
    o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    parent.add(o); return o;
  }
  faceRot(fromQ, fromR, toQ, toR) { const a = this.ax(fromQ, fromR), b = this.ax(toQ, toR); const ang = Math.atan2(b.x - a.x, b.z - a.z); return Math.round(ang / (Math.PI / 3)) * (Math.PI / 3); }

  async buildWorld() {
    this.progress('PAINTING THE LAND', 60);
    const tile = await this.gltf(this.U.HX + 'tiles/base/hex_grass.gltf'); if (!tile) throw new Error('the land tiles could not be loaded');
    if (!this.alive) return;
    const bx = tile.box.max.x - tile.box.min.x, bz = tile.box.max.z - tile.box.min.z;
    this.top = tile.box.max.y; this.flat = bx > bz * 1.05; this.S = (this.flat ? bx : bz) / 2;
    const S = this.S; this.HH = S * 0.92;
    const R = 24, cells = []; for (let q = -R; q <= R; q++) for (let r = -R; r <= R; r++) if (hd(q, r) <= R) cells.push([q, r]);
    const used = new Set(); const mark = (q, r) => used.add(key(q, r));
    BUILDINGS.forEach((b) => this.hexOf(b.id).forEach((c) => mark(c[0], c[1])));
    [MILL, ...HOMES, ...LAYOUT.pathCells].forEach((c) => mark(c[0], c[1]));
    // keep every building's yard clear (no trees right against a door)
    BUILDINGS.forEach((b) => this.hexOf(b.id).forEach(([q, r]) => HEX_DIRS.forEach(([a, c]) => mark(q + a, r + c))));
    const AH = this.hexOf('b02')[0];
    for (const [q, r] of cells) if (hd(q - AH[0], r - AH[1]) <= ARENA_CLEAR) mark(q, r);
    const water = isWater;
    const rr = rng(42); const lists = {}; const add = (u, p) => (lists[u] = lists[u] || []).push(p);
    const rot6 = () => Math.floor(rr() * 6) * Math.PI / 3;
    const N = (n) => this.N(n);
    for (const [q, r] of cells) {
      const p = this.ax(q, r), d = hd(q, r), w = water(q, r);
      add(this.U.HX + 'tiles/base/' + (w ? 'hex_water' : 'hex_grass') + '.gltf', { x: p.x, z: p.z, y: 0, rot: 0 });
      if (w || used.has(key(q, r))) continue; const u = rr();
      if (d >= 22) add(N(r < 0 ? ['mountain_A_grass_trees', 'mountain_B_grass_trees', 'mountain_C_grass', 'mountain_A', 'mountain_B_grass'][Math.floor(rr() * 5)] : ['hills_A_trees', 'hills_B_trees', 'hills_C_trees', 'trees_A_large', 'trees_B_large'][Math.floor(rr() * 5)]), { x: p.x, z: p.z, rot: rot6() });
      else if (d >= 19) { if (u < 0.6) add(N(['trees_A_large', 'trees_B_large', 'trees_A_medium', 'trees_B_medium', 'hills_A_trees', 'hills_B_trees'][Math.floor(rr() * 6)]), { x: p.x, z: p.z, rot: rot6() }); else if (u < 0.75) add(N(['rock_single_A', 'rock_single_B', 'rock_single_C', 'hill_single_A', 'hill_single_B'][Math.floor(rr() * 5)]), { x: p.x + (rr() - 0.5) * S, z: p.z + (rr() - 0.5) * S, rot: rot6() }); }
      else if (d >= 18) { if (u < 0.45) add(N(['trees_A_medium', 'trees_B_medium', 'trees_A_small', 'trees_B_small'][Math.floor(rr() * 4)]), { x: p.x, z: p.z, rot: rot6() }); else if (u < 0.6) add(N(['tree_single_A', 'tree_single_B'][Math.floor(rr() * 2)]), { x: p.x + (rr() - 0.5) * S, z: p.z + (rr() - 0.5) * S, rot: rot6() }); }
      else if (u < 0.3) add(N(['tree_single_A', 'tree_single_B', 'rock_single_D', 'rock_single_E', 'trees_A_small', 'trees_B_small', 'tree_single_A'][Math.floor(rr() * 7)]), { x: p.x + (rr() - 0.5) * S * 0.6, z: p.z + (rr() - 0.5) * S * 0.6, rot: rot6() });
    }
    for (const [q, r] of cells) if (water(q, r) && hd(q, r) <= 18 && rr() < 0.16 && !this.hexOf('b12').some((c) => hd(c[0] - q, c[1] - r) <= 1)) { const p = this.ax(q, r); add(N(['waterlily_A', 'waterlily_B', 'waterplant_A', 'waterplant_B'][Math.floor(rr() * 4)]), { x: p.x + (rr() - 0.5) * S * 0.8, z: p.z + (rr() - 0.5) * S * 0.8, rot: rot6() }); }
    await Promise.all(Object.entries(lists).map(([u, l]) => this.instance(u, l, !/hex_/.test(u))));
    if (!this.alive) return;
    const skirt = new THREE.Mesh(new THREE.CircleGeometry(S * 260, 64), new THREE.MeshStandardMaterial({ color: 0x3f5a2e, roughness: 1 }));
    skirt.rotation.x = -Math.PI / 2; skirt.position.y = this.top - S * 0.35; skirt.receiveShadow = true; this.scene.add(skirt);
    // paths
    const tex = (() => {
      const c = document.createElement('canvas'); c.width = 64; c.height = 64; const g = c.getContext('2d');
      const gr = g.createLinearGradient(0, 0, 0, 64); gr.addColorStop(0, 'rgba(140,108,70,0)'); gr.addColorStop(0.3, 'rgba(150,118,78,.9)'); gr.addColorStop(0.7, 'rgba(150,118,78,.9)'); gr.addColorStop(1, 'rgba(140,108,70,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
      for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(${90 + Math.random() * 60},${70 + Math.random() * 40},50,${Math.random() * 0.35})`; g.fillRect(Math.random() * 64, 14 + Math.random() * 36, 2, 2); }
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; return t;
    })();
    const seg = (a, b, w) => {
      const A = this.ax(a[0], a[1]), Bp = this.ax(b[0], b[1]); const L = Math.hypot(Bp.x - A.x, Bp.z - A.z);
      const map = tex.clone(); map.repeat.set(L / w, 1); map.needsUpdate = true;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(L + w * 0.6, w), new THREE.MeshStandardMaterial({ map, transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 }));
      m.rotation.x = -Math.PI / 2; m.rotation.z = -Math.atan2(Bp.z - A.z, Bp.x - A.x); m.position.set((A.x + Bp.x) / 2, this.top + 0.012, (A.z + Bp.z) / 2); m.receiveShadow = true; this.scene.add(m);
    };
    LAYOUT.roads.forEach(([a, b]) => seg(a, b, S * 0.62));
    // grass tufts (instanced, wind in the vertex shader)
    const tufts = [];
    for (const [q, r] of cells) { if (water(q, r) || hd(q, r) > 17) continue; const p = this.ax(q, r), busy = used.has(key(q, r)); const n = busy ? 1 : 2; for (let i = 0; i < n; i++) { const a = rr() * 6.283, d = Math.sqrt(rr()) * S * 0.85; tufts.push([p.x + Math.cos(a) * d, p.z + Math.sin(a) * d, rr()]); } }
    const tg = new THREE.ConeGeometry(S * 0.022, S * 0.1, 3, 1); tg.translate(0, S * 0.05, 0);
    this.windU = { value: 0 }; const tm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
    tm.onBeforeCompile = (sh) => {
      sh.uniforms.uT = this.windU;
      sh.vertexShader = 'uniform float uT;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n float h = max(position.y, 0.) / ' + (S * 0.1).toFixed(3) + '; vec4 wp = instanceMatrix * vec4(0.,0.,0.,1.); transformed.x += sin(uT*1.7 + wp.x*.6 + wp.z*.4) * h * ' + (S * 0.05).toFixed(3) + '; transformed.z += cos(uT*1.3 + wp.z*.5) * h * ' + (S * 0.03).toFixed(3) + ';');
    };
    const tim = new THREE.InstancedMesh(tg, tm, tufts.length); const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), cc = new THREE.Color(); const GR = [0x5d8a34, 0x6f9a3c, 0x4f7a2c, 0x86a848, 0x9aa850];
    const up = new THREE.Vector3(0, 1, 0);
    tufts.forEach(([x, z, u], i) => { const s = 0.7 + u * 0.8; m4.compose(new THREE.Vector3(x, this.top, z), qq.setFromAxisAngle(up, u * 6), new THREE.Vector3(s, s * (0.8 + u * 0.6), s)); tim.setMatrixAt(i, m4); tim.setColorAt(i, cc.setHex(GR[Math.floor(u * 4.99)])); });
    tim.receiveShadow = true; this.scene.add(tim);
    this.cells = cells;
  }

  // ── buildings ──
  /** Group holding a building's visuals (hidden when an art slot replaces it). */
  bgroup(id) {
    if (!this.bld[id]) { const g = new THREE.Group(); g.name = 'bld-' + id; this.scene.add(g); this.bld[id] = { id, group: g, b: BUILDINGS.find((x) => x.id === id) }; }
    return this.bld[id];
  }
  /** Invisible pick volume + hover ring on a hex. `pk` is the internal pick record. */
  addPick(pk, q, r, rad = 0.9, h = 2.2) {
    const S = this.S, p = this.ax(q, r);
    const m = new THREE.Mesh(new THREE.CylinderGeometry(S * rad, S * rad, S * h, 6), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }));
    m.position.set(p.x, this.top + S * h / 2, p.z); if (!this.flat) m.rotation.y = Math.PI / 6; m.userData.pick = pk; this.scene.add(m); this.picks.push(m);
    const ring = new THREE.Mesh(new THREE.RingGeometry(S * rad * 0.92, S * rad, 6), new THREE.MeshBasicMaterial({ color: 0xd4a843, transparent: true, opacity: 0.95, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; if (!this.flat) ring.rotation.z = Math.PI / 6; ring.position.set(p.x, this.top + 0.02, p.z); ring.visible = false; this.scene.add(ring);
    pk.ring = ring; pk.pos = [p.x, p.z]; return m;
  }
  /** Floating "Fantasy · Plain" plate in the labels layer (legend toggles it). */
  addPlate(b) {
    const hexes = this.hexOf(b.id); let x = 0, z = 0; hexes.forEach(([q, r]) => { const p = this.ax(q, r); x += p.x / hexes.length; z += p.z / hexes.length; });
    const el = document.createElement('div');
    el.style.cssText = 'position:absolute;left:0;top:0;transform:translate(-50%,-100%);display:none;align-items:baseline;gap:5px;padding:3px 9px;border-radius:6px;background:rgba(15,15,26,.86);border:1px solid rgba(212,168,67,.45);white-space:nowrap;pointer-events:none;';
    const f = document.createElement('span'); f.style.cssText = 'font-family:Cinzel,serif;font-size:12px;font-weight:700;color:var(--go,#d4a843)'; f.textContent = b.fantasy;
    const pl = document.createElement('span'); pl.style.cssText = 'font-family:var(--font-mono,ui-monospace,monospace);font-size:9.5px;letter-spacing:.06em;color:var(--tx2,#b8b3c9)'; pl.textContent = '· ' + b.plain;
    el.append(f, pl); this.labelsEl.appendChild(el); this.domEls.push(el);
    this.plates.push({ el, x, y: this.top + this.S * (PLATE_H[b.id] ?? 2.2), z });
  }
  /** Wooden signpost with a gold banner, beside a stand-in building. */
  addSign(parent, x, z, rot) {
    const S = this.S;
    if (!this.signMat) {
      this.signMat = { wood: new THREE.MeshStandardMaterial({ color: 0x6b4a2c, roughness: 1 }), board: new THREE.MeshStandardMaterial({ color: 0x9a7448, roughness: 1 }), cloth: new THREE.MeshStandardMaterial({ color: 0xc9a227, roughness: 0.9, side: THREE.DoubleSide }) };
      this.signGeo = { post: new THREE.CylinderGeometry(S * 0.025, S * 0.03, S * 0.7, 6), board: new THREE.BoxGeometry(S * 0.32, S * 0.13, S * 0.03), cloth: new THREE.PlaneGeometry(S * 0.12, S * 0.24) };
    }
    const g = new THREE.Group(); g.position.set(x, this.top, z); g.rotation.y = rot;
    const post = new THREE.Mesh(this.signGeo.post, this.signMat.wood); post.position.y = S * 0.35; post.castShadow = true;
    const board = new THREE.Mesh(this.signGeo.board, this.signMat.board); board.position.set(0, S * 0.58, S * 0.03); board.castShadow = true;
    const cloth = new THREE.Mesh(this.signGeo.cloth, this.signMat.cloth); cloth.position.set(S * 0.09, S * 0.36, S * 0.035); cloth.castShadow = true;
    g.add(post, board, cloth); parent.add(g); return g;
  }

  async buildFeatures() {
    const S = this.S, jobs = [];
    const B = (n) => this.B(n), PR = (n) => this.PR(n);
    const H = (id) => this.hexOf(id);
    const door = (id, i = 0) => LAYOUT.doors[id][i];
    const faceDoor = (id, i = 0) => { const c = H(id)[i], d = door(id, i); return this.faceRot(c[0], c[1], d[0], d[1]); };
        const at = (c) => this.ax(c[0], c[1]);
    // b01 Oracle Keep (castle) + orb
    { const c = H('b01')[0], p = at(c), g = this.bgroup('b01').group; jobs.push(this.place(B('blue/building_castle_blue'), p.x, p.z, this.faceRot(c[0], c[1], 0, 2), 1, g)); this.addPick({ kind: 'building', id: 'b01' }, c[0], c[1], 0.95, 3.2); }
    // b05 Guild halls (one per hex; template i = D.halls[i])
    this.halls = H('b05').map((c, i) => {
      const p = at(c); jobs.push(this.place(B(GCOL[i % 4] + '/building_barracks_' + GCOL[i % 4]), p.x, p.z, faceDoor('b05', i), 1, this.bgroup('b05').group));
      this.addPick({ kind: 'guild', i }, c[0], c[1], 0.9, 2.4);
      // Front yard: just outside the hall toward its door; the heroes live here.
      const d = door('b05', i), f = this.ax(d[0], d[1]), L = Math.hypot(f.x - p.x, f.z - p.z) || 1, k = Math.min(0.62, (S * 1.25) / L);
      return { i, q: c[0], r: c[1], door: d, x: p.x, z: p.z, fx: p.x + (f.x - p.x) * k, fz: p.z + (f.z - p.z) * k, dx: (f.x - p.x) / L, dz: (f.z - p.z) / L, tpl: null };
    });
    // b17 Smithies (one forge per hex; machine i = D.machines[i]; fire = real memory load)
    this.forges = H('b17').map((c, i) => {
      const p = at(c); jobs.push(this.place(B('blue/building_blacksmith_blue'), p.x, p.z, faceDoor('b17', i), 1, this.bgroup('b17').group));
      this.addPick({ kind: 'machine', i }, c[0], c[1], 0.9, 2.2);
      const L = new THREE.PointLight(0xff7a2a, 0, S * 4, 1.6); L.position.set(p.x, this.top + S * 0.7, p.z); this.scene.add(L);
      return { i, x: p.x, z: p.z, heat: 0, lit: false, L, m: null };
    });
    // b15 Mine
    { const c = H('b15')[0], p = at(c); jobs.push(this.place(B('blue/building_mine_blue'), p.x, p.z, faceDoor('b15'), 1, this.bgroup('b15').group)); this.addPick({ kind: 'building', id: 'b15' }, c[0], c[1], 0.9, 2); }
    // b06 Recruiting Hall (lumbermill) · b07 War Table (scaffolding)
    { const c = H('b06')[0], p = at(c); jobs.push(this.place(B('blue/building_lumbermill_blue'), p.x, p.z, faceDoor('b06'), 1, this.bgroup('b06').group)); this.addPick({ kind: 'building', id: 'b06' }, c[0], c[1], 0.9, 2.2); }
    { const c = H('b07')[0], p = at(c); jobs.push(this.place(B('neutral/building_scaffolding'), p.x, p.z, faceDoor('b07'), 1, this.bgroup('b07').group)); this.addPick({ kind: 'building', id: 'b07' }, c[0], c[1], 0.9, 2.2); }
    // b09 Courier Station (messenger tower) · b10 Caravan Yard (market)
    { const c = H('b09')[0], p = at(c); jobs.push(this.place(B('blue/building_tower_A_blue'), p.x, p.z, faceDoor('b09'), 1, this.bgroup('b09').group)); this.addPick({ kind: 'building', id: 'b09' }, c[0], c[1], 0.9, 3.2); }
    { const c = H('b10')[0], p = at(c); jobs.push(this.place(B('blue/building_market_blue'), p.x, p.z, faceDoor('b10'), 1, this.bgroup('b10').group)); this.addPick({ kind: 'building', id: 'b10' }, c[0], c[1], 0.9, 2.2); }
    // b20 Gatehouse
    { const c = H('b20')[0], p = at(c); const toward = this.ax(...LAYOUT.spokes.civic[0]), gr = Math.atan2(toward.x - p.x, toward.z - p.z) + Math.PI; jobs.push(this.place(B('neutral/wall_straight_gate'), p.x, p.z, Math.round(gr / (Math.PI / 3)) * (Math.PI / 3), 1, this.bgroup('b20').group)); this.addPick({ kind: 'building', id: 'b20' }, c[0], c[1], 0.9, 2); }
    // decoration (not buildings): windmill + homes
    { const p = at(MILL); jobs.push(this.place(B('blue/building_windmill_blue'), p.x, p.z, 0).then((o) => { if (o) o.traverse((n) => { if (/blade|wing|sail|rotor|fan|propel|top/i.test(n.name) && !this.millBlade && n !== o) this.millBlade = n; }); return o; })); }
    HOMES.forEach(([q, r, n]) => { const p = at([q, r]); jobs.push(this.place(B('blue/building_' + n + '_blue'), p.x, p.z, this.faceRot(q, r, 0, 0))); });
    // stand-ins for the other buildings
    for (const [id, st] of Object.entries(STANDIN)) {
      const c = H(id)[0], p = at(c), rot = faceDoor(id), grp = this.bgroup(id).group;
      if (st.model) jobs.push(this.place(B(st.model), p.x, p.z, rot, 1, grp).then((o) => { if (o && st.clock) this.addClock(o, p, rot, grp); return o; }));
      (st.props || []).forEach(([u, a, d, s]) => { const ang = rot + a; jobs.push(this.place(PR(u), p.x + Math.sin(ang) * S * d, p.z + Math.cos(ang) * S * d, ang, s, grp)); });
      if (st.board) this.buildBoard(p, rot, grp);
      if (st.harbour) jobs.push(this.buildHarbour(c, p, grp));
      const sa = rot + (st.board ? 1.25 : 0.55), sd = st.board ? 0.62 : 0.8;
      this.addSign(grp, p.x + Math.sin(sa) * S * sd, p.z + Math.cos(sa) * S * sd, rot);
      this.addPick({ kind: 'building', id }, c[0], c[1], 0.9, ({ b19: 3.2, b08: 3.2, b13: 2.6, b03: 1.3, b12: 0.8 })[id] ?? 2.2);
    }
    // b02 Arena
    const AH = H('b02')[0]; const A = at(AH); this.A = A; const AR = S * 2.45 * ARENA_SCALE; this.AR = AR; const ag = this.bgroup('b02').group;
    const sand = (() => {
      const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'); g.fillStyle = '#c9a66b'; g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 2600; i++) { const v = Math.random(); g.fillStyle = v < 0.5 ? 'rgba(120,90,50,.18)' : 'rgba(240,215,160,.22)'; g.fillRect(Math.random() * 256, Math.random() * 256, 2 + Math.random() * 3, 2 + Math.random() * 3); }
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3); return t;
    })();
    const disk = new THREE.Mesh(new THREE.CircleGeometry(AR, 48), new THREE.MeshStandardMaterial({ map: sand, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 }));
    disk.rotation.x = -Math.PI / 2; disk.position.set(A.x, this.top + 0.015, A.z); disk.receiveShadow = true; ag.add(disk);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(AR, S * 0.06, 6, 64), new THREE.MeshStandardMaterial({ color: 0x8a6a44, roughness: 1 }));
    rim.rotation.x = -Math.PI / 2; rim.position.set(A.x, this.top + 0.03, A.z); rim.castShadow = true; ag.add(rim);
    const ent = this.ax(LAYOUT.A[0] - 2, LAYOUT.A[1]); const entA = Math.atan2(ent.z - A.z, ent.x - A.x);
    const fence = [];
    const NF = Math.round(14 * ARENA_SCALE); for (let i = 0; i < NF; i++) { const a = i / NF * Math.PI * 2; const da = Math.abs(((a - entA + Math.PI * 3) % (Math.PI * 2)) - Math.PI); if (da < 0.35) continue; fence.push({ x: A.x + Math.cos(a) * AR * 1.08, z: A.z + Math.sin(a) * AR * 1.08, rot: -a, s: 0.62 }); }
    jobs.push(this.instance(B('neutral/fence_wood_straight'), fence, true, ag));
    this.braziers = [];
    const postG = new THREE.CylinderGeometry(S * 0.05, S * 0.08, S * 0.7, 6), postM = new THREE.MeshStandardMaterial({ color: 0x4a3a2a, roughness: 1 });
    const bowlG = new THREE.CylinderGeometry(S * 0.14, S * 0.07, S * 0.1, 8), bowlM = new THREE.MeshStandardMaterial({ color: 0x2c2420, roughness: 0.8 });
    for (let i = 0; i < 4; i++) {
      const a = entA + Math.PI / 4 + i * Math.PI / 2; const x = A.x + Math.cos(a) * AR * 0.98, z = A.z + Math.sin(a) * AR * 0.98;
      const post = new THREE.Mesh(postG, postM); post.position.set(x, this.top + S * 0.35, z); post.castShadow = true; ag.add(post);
      const bowl = new THREE.Mesh(bowlG, bowlM); bowl.position.set(x, this.top + S * 0.74, z); ag.add(bowl);
      this.braziers.push({ x, y: this.top + S * 0.8, z });
    }
    this.arenaL = new THREE.PointLight(0xffa04a, 0, AR * 2.4, 1.4); this.arenaL.position.set(A.x, this.top + S * 1.6, A.z); this.scene.add(this.arenaL);
    const oa = (a, d) => ({ x: A.x + Math.cos(entA + a) * AR * d, z: A.z + Math.sin(entA + a) * AR * d });
    [['tent', 2.5, 1.45, 0.8], ['weaponrack', -1.9, 1.3, 0.8], ['target', 2.0, 1.32, 0.8], ['flag_red', 0.32, 1.15, 0.9], ['flag_blue', -0.32, 1.15, 0.9], ['barrel', -2.4, 1.3, 0.7], ['crate_A_big', 3.0, 1.35, 0.7]]
      .forEach(([u, a, d, s]) => { const p = oa(a, d); jobs.push(this.place(PR(u), p.x, p.z, -(entA + a) + Math.PI / 2, s, ag)); });
    this.addPick({ kind: 'building', id: 'b02' }, AH[0], AH[1], 2.3, 1.2);
    // b04 trophy hall anchor for chests that are not in front of a guild hall
    const th = at(H('b04')[0]); this.trophyHall = { x: th.x, z: th.z, rot: faceDoor('b04') };
    this.buildDistricts();
    // orb over the keep
    const C = at(H('b01')[0]);
    const orb = new THREE.Mesh(new THREE.IcosahedronGeometry(S * 0.22, 3), new THREE.MeshStandardMaterial({ color: 0x0b2a33, emissive: 0x22d3ee, emissiveIntensity: 2.2, roughness: 0.2 }));
    orb.position.set(C.x, this.top + S * 3.6, C.z); this.scene.add(orb); this.orb = orb;
    this.orbL = new THREE.PointLight(0x22d3ee, 2, S * 6, 1.5); this.orbL.position.copy(orb.position); this.scene.add(this.orbL);
    // clouds
    this.clouds = [];
    for (let i = 0; i < 7; i++) { const u = rng(100 + i); jobs.push(this.place(this.N(i % 2 ? 'cloud_big' : 'cloud_small'), (u() - 0.5) * S * 90, (u() - 0.5) * S * 80, u() * 6, 1 + u()).then((o) => { if (o) { o.position.y = this.top + S * (4.5 + u() * 2); o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = false; } }); this.clouds.push(o); } })); }
    // name plates for all 20 buildings
    BUILDINGS.forEach((b) => this.addPlate(b));
    // chest model warm-up
    jobs.push(this.gltf(this.U.DG + 'chest_gold.glb'));
    await Promise.all(jobs);
  }

  /** Quarter signposts: a tall post with a banner at each quarter's entrance, plus a "Name · plain" plate (legend). */
  buildDistricts() {
    const S = this.S, COL = { heart: 0x22d3ee, debate: 0xc0392b, builders: 0x3b6fd1, trade: 0x2a9d8f, forge: 0xe07a1f, civic: 0xc9a227 };
    const pole = new THREE.CylinderGeometry(S * 0.035, S * 0.045, S * 1.4, 6), cloth = new THREE.PlaneGeometry(S * 0.32, S * 0.55), wood = new THREE.MeshStandardMaterial({ color: 0x5a3e26, roughness: 1 });
    const grp = new THREE.Group(); grp.name = 'districts'; this.scene.add(grp);
    for (const [d, sg] of Object.entries(LAYOUT.signs)) {
      const c = this.ax(...sg.at), t = this.ax(...sg.toward), along = Math.atan2(c.x - t.x, c.z - t.z);
      // stand beside the road, not on it
      const x = c.x + Math.cos(along) * S * 0.62, z = c.z - Math.sin(along) * S * 0.62;
      const g = new THREE.Group(); g.position.set(x, this.top, z); g.rotation.y = along + Math.PI / 2;
      const m = new THREE.Mesh(pole, wood); m.position.y = S * 0.7; m.castShadow = true; g.add(m);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(S * 0.42, S * 0.04, S * 0.04), wood); bar.position.set(S * 0.17, S * 1.35, 0); g.add(bar);
      const f = new THREE.Mesh(cloth, new THREE.MeshStandardMaterial({ color: COL[d] || 0xc9a227, roughness: 0.9, side: THREE.DoubleSide })); f.position.set(S * 0.2, S * 1.06, 0); f.castShadow = true; g.add(f);
      grp.add(g);
      const info = DISTRICTS[d]; if (!info) continue;
      const el = document.createElement('div');
      el.style.cssText = 'position:absolute;left:0;top:0;transform:translate(-50%,-100%);display:none;align-items:baseline;gap:6px;padding:4px 11px;border-radius:999px;background:rgba(15,15,26,.78);border:1px solid rgba(255,255,255,.22);white-space:nowrap;pointer-events:none;';
      const n = document.createElement('span'); n.style.cssText = 'font-family:Cinzel,serif;font-size:13px;font-weight:700;letter-spacing:.04em;color:#fff'; n.textContent = info.name;
      const pl = document.createElement('span'); pl.style.cssText = 'font-family:var(--font-mono,ui-monospace,monospace);font-size:9.5px;letter-spacing:.06em;color:var(--tx2,#b8b3c9)'; pl.textContent = '· ' + info.plain;
      el.append(n, pl); this.labelsEl.appendChild(el); this.domEls.push(el);
      this.plates.push({ el, x, y: this.top + S * 1.75, z, district: true });
    }
  }

  /** b03 Quest Board: a notice board; pinned notices are real (red = needs you, blue = running). */
  buildBoard(p, rot, grp) {
    const S = this.S, g = new THREE.Group(); g.position.set(p.x, this.top, p.z); g.rotation.y = rot;
    const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2c, roughness: 1 }), back = new THREE.MeshStandardMaterial({ color: 0x8c6a42, roughness: 1 });
    const postG = new THREE.BoxGeometry(S * 0.07, S * 1.0, S * 0.07);
    [-1, 1].forEach((k) => { const m = new THREE.Mesh(postG, wood); m.position.set(k * S * 0.45, S * 0.5, 0); m.castShadow = true; g.add(m); });
    const board = new THREE.Mesh(new THREE.BoxGeometry(S * 0.86, S * 0.5, S * 0.05), back); board.position.set(0, S * 0.66, 0); board.castShadow = true; board.receiveShadow = true; g.add(board);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(S * 1.0, S * 0.05, S * 0.2), wood); roof.position.set(0, S * 0.95, 0); roof.rotation.x = 0.15; roof.castShadow = true; g.add(roof);
    const notes = new THREE.Group(); notes.position.set(0, S * 0.66, S * 0.03); g.add(notes);
    grp.add(g); this.board = { notes, geo: new THREE.PlaneGeometry(S * 0.13, S * 0.16), mats: { red: new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 1 }), blue: new THREE.MeshStandardMaterial({ color: 0x3b6fd1, roughness: 1 }) } };
  }
  updBoard() {
    if (!this.board || !this.D) return; const S = this.S, n = this.board.notes; n.clear();
    const wf = this.D.workflows || [];
    const red = Math.min(5, wf.filter((w) => w.status === 'awaiting_input').length), blue = Math.min(5, wf.filter((w) => w.status === 'running').length);
    const put = (row, i, mat) => { const m = new THREE.Mesh(this.board.geo, mat); m.position.set((i - 2) * S * 0.16, row * S * 0.12, 0.001); m.rotation.z = ((i * 37 + row * 11) % 9 - 4) * 0.02; n.add(m); };
    for (let i = 0; i < red; i++) put(1, i, this.board.mats.red);
    for (let i = 0; i < blue; i++) put(-1, i, this.board.mats.blue);
  }

  /** b12 Harbour: a jetty into the lake; one boat per published API, sail up = accepting calls. */
  async buildHarbour(c, p, grp) {
    const S = this.S;
    const nb = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]].map(([dq, dr]) => [c[0] + dq, c[1] + dr]).filter(([q, r]) => isWater(q, r));
    const wq = nb[0] || [c[0], c[1] + 1]; const w = this.ax(wq[0], wq[1]); const ang = Math.atan2(w.x - p.x, w.z - p.z);
    const planks = new THREE.MeshStandardMaterial({ color: 0x8a6440, roughness: 1 }), dark = new THREE.MeshStandardMaterial({ color: 0x5a3e26, roughness: 1 });
    const jetty = new THREE.Group(); jetty.position.set(p.x, this.top, p.z); jetty.rotation.y = ang; grp.add(jetty);
    const deck = new THREE.Mesh(new THREE.BoxGeometry(S * 0.5, S * 0.05, S * 1.5), planks); deck.position.set(0, S * 0.04, S * 0.65); deck.castShadow = true; deck.receiveShadow = true; jetty.add(deck);
    const pileG = new THREE.CylinderGeometry(S * 0.035, S * 0.035, S * 0.5, 6);
    [[-1, 0.4], [1, 0.4], [-1, 1.35], [1, 1.35]].forEach(([sx, sz]) => { const m = new THREE.Mesh(pileG, dark); m.position.set(sx * S * 0.24, -S * 0.12, sz * S); m.castShadow = true; jetty.add(m); });
    const jobs = [];
    [['crate_A_small', -0.15, 0.1, 0.5], ['barrel', 0.2, -0.05, 0.55], ['pallet', -0.2, -0.15, 0.5]].forEach(([u, dx, dz, s]) => jobs.push(this.place(this.PR(u), p.x + (Math.cos(ang) * dx + Math.sin(ang) * dz) * S * 2, p.z + (-Math.sin(ang) * dx + Math.cos(ang) * dz) * S * 2, ang, s, grp)));
    this.harbour = { c, p, ang, water: nb.map(([q, r]) => this.ax(q, r)), grp, mats: { hull: dark, deck: planks, sail: new THREE.MeshStandardMaterial({ color: 0xf2ead8, roughness: 1, side: THREE.DoubleSide }) } };
    await Promise.all(jobs);
  }
  updHarbour() {
    const H = this.harbour; if (!H || !this.D) return; const S = this.S;
    this.boats.forEach((b) => { H.grp.remove(b.g); });
    this.boats = [];
    const apis = (this.D.raw?.['/published-apis']?.apis || []).slice(0, 3);
    apis.forEach((api, i) => {
      const w = H.water[i % Math.max(1, H.water.length)] || { x: H.p.x + Math.sin(H.ang) * S * 1.6, z: H.p.z + Math.cos(H.ang) * S * 1.6 };
      const g = new THREE.Group(); const off = (i - (apis.length - 1) / 2) * S * 0.25;
      g.position.set(w.x + off, this.top - S * 0.02, w.z + off * 0.5); g.rotation.y = H.ang + Math.PI / 2 + i * 0.4;
      const hull = new THREE.Mesh(new THREE.BoxGeometry(S * 0.62, S * 0.14, S * 0.24), H.mats.hull); hull.position.y = S * 0.05; hull.castShadow = true; g.add(hull);
      const bow = new THREE.Mesh(new THREE.ConeGeometry(S * 0.12, S * 0.2, 4), H.mats.hull); bow.rotation.z = -Math.PI / 2; bow.position.set(S * 0.4, S * 0.05, 0); g.add(bow);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(S * 0.015, S * 0.015, S * 0.7, 5), H.mats.deck); mast.position.y = S * 0.45; g.add(mast);
      // Sail up only when the API is accepting calls (status "active").
      if (api.status === 'active') { const sail = new THREE.Mesh(new THREE.PlaneGeometry(S * 0.34, S * 0.42), H.mats.sail); sail.position.set(S * 0.02, S * 0.5, 0); sail.rotation.y = Math.PI / 2; sail.castShadow = true; g.add(sail); }
      H.grp.add(g); this.boats.push({ g, ph: i * 1.7 });
    });
  }

  /** b19 Clock Tower: a clock face showing the real local time. */
  addClock(o, p, rot, grp) {
    const S = this.S, box = new THREE.Box3().setFromObject(o), h = box.max.y - box.min.y;
    const g = new THREE.Group(); g.position.set(p.x + Math.sin(rot) * S * 0.42, box.min.y + h * 0.62, p.z + Math.cos(rot) * S * 0.42); g.rotation.y = rot;
    const face = new THREE.Mesh(new THREE.CircleGeometry(S * 0.17, 24), new THREE.MeshStandardMaterial({ color: 0xf3ead2, roughness: 0.9 })); g.add(face);
    const rimM = new THREE.Mesh(new THREE.TorusGeometry(S * 0.17, S * 0.018, 6, 24), new THREE.MeshStandardMaterial({ color: 0x8a6a2c, roughness: 0.7 })); g.add(rimM);
    const handM = new THREE.MeshBasicMaterial({ color: 0x222222 });
    const mk = (len, w) => { const pivot = new THREE.Group(); const m = new THREE.Mesh(new THREE.PlaneGeometry(w, len), handM); m.position.set(0, len / 2, 0.004); pivot.add(m); g.add(pivot); return pivot; };
    this.clockHands = { h: mk(S * 0.09, S * 0.022), m: mk(S * 0.14, S * 0.014) };
    grp.add(g); this.updClock();
  }
  updClock() {
    if (!this.clockHands) return; const d = new Date(); const m = d.getMinutes() + d.getSeconds() / 60, h = (d.getHours() % 12) + m / 60;
    this.clockHands.m.rotation.z = -m / 60 * Math.PI * 2; this.clockHands.h.rotation.z = -h / 12 * Math.PI * 2;
  }

  // ── art slots ──
  async probeArt() {
    const ok = async (url, want) => {
      try {
        const r = await fetch(url, { method: 'HEAD', cache: 'no-cache' });
        const ct = r.headers.get('content-type') || '';
        return r.ok && !/text\/html/i.test(ct) && (want !== 'image' || /image\//i.test(ct) || ct === '');
      } catch { return false; }
    };
    const out = {};
    await Promise.all(BUILDINGS.filter((b) => b.id !== 'b02').map(async (b) => {
      const [glb, webp] = artSlots(b.id);
      if (await ok(glb, 'model')) out[b.id] = { kind: 'glb', url: glb };
      else if (await ok(webp, 'image')) out[b.id] = { kind: 'webp', url: webp };
    }));
    return out;
  }
  async applyArt(art) {
    const S = this.S, ids = Object.keys(art); if (!ids.length) return;
    await Promise.all(ids.map(async (id) => {
      const a = art[id], bl = this.bgroup(id), hexes = this.hexOf(id);
      try {
        if (a.kind === 'glb') {
          const g = await this.loader.loadAsync(a.url); if (!this.alive) return;
          g.scene.updateMatrixWorld(true); const box = new THREE.Box3().setFromObject(g.scene), size = box.getSize(new THREE.Vector3());
          const k = (S * 1.8) / Math.max(1e-3, size.x, size.z);
          const art3d = new THREE.Group();
          hexes.forEach(([q, r]) => {
            const o = g.scene.clone(true); o.scale.setScalar(k); const p = this.ax(q, r);
            o.position.set(p.x - (box.min.x + size.x / 2) * k, this.top - box.min.y * k, p.z - (box.min.z + size.z / 2) * k);
            o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
            art3d.add(o);
          });
          bl.group.visible = false; this.scene.add(art3d); bl.art = art3d;
        } else {
          const tex = await new THREE.TextureLoader().loadAsync(a.url); if (!this.alive) return;
          tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
          const asp = (tex.image?.height || 1) / (tex.image?.width || 1), w = S * 2.0, h = w * asp;
          const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, fog: true });
          const geo = new THREE.PlaneGeometry(w, h); geo.translate(0, h / 2, 0);
          const shadowMat = new THREE.MeshBasicMaterial({ map: this.shadowTex(), transparent: true, depthWrite: false, opacity: 0.55 });
          const art2d = new THREE.Group();
          hexes.forEach(([q, r]) => {
            const p = this.ax(q, r);
            const m = new THREE.Mesh(geo, mat); m.position.set(p.x, this.top, p.z); m.castShadow = true; art2d.add(m);
            const sh = new THREE.Mesh(new THREE.CircleGeometry(S * 0.95, 32), shadowMat); sh.rotation.x = -Math.PI / 2; sh.position.set(p.x, this.top + 0.01, p.z); art2d.add(sh);
            this.cutouts.push({ m, x: p.x, z: p.z, base: 0.3 });
          });
          this.cutoutMats = this.cutoutMats || []; this.cutoutMats.push(mat);
          bl.group.visible = false; this.scene.add(art2d); bl.art = art2d;
        }
      } catch (e) { console.warn('[citadel3d] art slot failed, keeping the stand-in', id, e && e.message); }
    }));
  }
  shadowTex() {
    if (this._shadowTex) return this._shadowTex;
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 4, 64, 64, 64); gr.addColorStop(0, 'rgba(0,0,0,.6)'); gr.addColorStop(0.6, 'rgba(0,0,0,.25)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128); this._shadowTex = new THREE.CanvasTexture(c); return this._shadowTex;
  }

  // ── live data ──
  setData(D) {
    if (!D) return;
    if (!this.ready) { this.pendingD = D; return; }
    const first = !this.D; this.D = D;
    this.halls.forEach((h, i) => { h.tpl = D.halls[i] || null; });
    this.forges.forEach((f, i) => {
      const m = D.machines[i] || null; f.m = m;
      const gb = sumGb(m); f.lit = !!(m && m.online);
      // Real heat only: sum of loaded GB / machine memory. Unknown load = a pilot flame, offline = dark.
      f.heat = f.lit && gb != null && m.memoryGb ? Math.min(1, gb / m.memoryGb) : 0;
      f.known = gb != null;
    });
    this.updTrophies();
    this.updBoard();
    this.updHarbour();
    if (!this.q && !this.loadingReplay) {
      const party = this.defaultParty();
      const ids = party.agents.slice(0, 4).map((a) => a.id).join('|');
      if (ids !== this.heroes.map((h) => h.id).join('|') || party.tplId !== this.rosterTpl) this.setRoster(party.agents, party.tplId).catch((e) => console.warn('[citadel3d] heroes', e));
    }
    if (first) this.narrate('Welcome back. ' + statusSentence(D) + ' Hover a building to see what it holds; click the arena to watch a quest.');
  }
  defaultParty() {
    const D = this.D; const t = D.halls[0];
    if (t && (t.agents || []).length) return { agents: t.agents, tplId: t.id };
    const d = D.done[0]; return { agents: d ? d.agents || [] : [], tplId: d?.templateId };
  }
  updTrophies() {
    const D = this.D, S = this.S; const want = D.done.slice(0, MAX_TROPHIES);
    const sig = want.map((d) => d.id).join('|'); if (sig === this.trophySig) return; this.trophySig = sig;
    const glow = {}; this.trophies.forEach((t) => { glow[t.id] = t.glow; this.scene.remove(t.o); this.scene.remove(t.pickM); this.picks = this.picks.filter((p) => p !== t.pickM); });
    this.trophies = [];
    // Chests stand around the Trophy Hall (b04), on the side away from its door: an inner arc of 7, an outer arc of 5.
    const th = this.trophyHall;
    want.forEach((d, n) => {
      const outer = n >= 7, k = outer ? n - 7 : n, cnt = outer ? 5 : 7, spread = outer ? 1.9 : 2.3;
      const a = th.rot + Math.PI + (cnt > 1 ? (k / (cnt - 1) - 0.5) * 2 * spread : 0), r = S * (outer ? 2.15 : 1.5);
      const x = th.x + Math.sin(a) * r, z = th.z + Math.cos(a) * r, hi = -1;
      const t = { id: d.id, d, x, z, o: null, glow: glow[d.id] || 0, hall: hi, rot: a + Math.PI };
      this.gltf(this.U.DG + 'chest_gold.glb').then((g) => {
        if (!g || !this.alive || !this.trophies.includes(t)) return;
        const o = g.scene.clone(true); o.position.set(x, this.baseY(g), z); o.rotation.y = t.rot; o.scale.setScalar(S * 0.28); o.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
        this.scene.add(o); t.o = o;
        // Fit the pick box to the chest as drawn (the model's origin is off-centre).
        const bb = new THREE.Box3().setFromObject(o); bb.getCenter(m.position); bb.getSize(m.scale).multiplyScalar(1.15);
      });
      const m = new THREE.Mesh(this.unitBox || (this.unitBox = new THREE.BoxGeometry(1, 1, 1)), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }));
      m.scale.setScalar(S * 0.45); m.position.set(x, this.top + S * 0.22, z); m.userData.pick = { kind: 'trophy', d, pos: [x, z] }; this.scene.add(m); this.picks.push(m); t.pickM = m;
      this.trophies.push(t);
    });
  }

  // ── heroes ──
  async makeHero(agent, ck) {
    const C = CLS[ck] || CLS.knight; const g = await this.gltf(this.U[C.pack] + C.file); if (!g || !this.alive) return null;
    const model = SkeletonUtils.clone(g.scene); const col = new THREE.Color(agent.avatarColor || '#a78bfa');
    model.traverse((o) => {
      if (!o.isMesh) return; o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
      if (!o.isSkinnedMesh && C.keep && !C.keep.test(o.name)) o.visible = false;
      if (/Cape|Hat|Hood|Cloak/.test(o.name)) { o.material = o.material.clone(); o.material.color = col.clone().lerp(new THREE.Color(1, 1, 1), 0.15); }
    });
    const hgt = (g.box.max.y - g.box.min.y) || 2.5; model.scale.setScalar(this.HH / hgt);
    const root = new THREE.Group(); root.add(model);
    const ring = new THREE.Mesh(new THREE.RingGeometry(this.S * 0.2, this.S * 0.26, 28), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.025; root.add(ring);
    const proxy = new THREE.Mesh(new THREE.CylinderGeometry(this.S * 0.25, this.S * 0.25, this.HH, 8), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }));
    proxy.position.y = this.HH / 2; root.add(proxy);
    this.scene.add(root);
    const el = document.createElement('div'); el.style.cssText = 'position:absolute;left:0;top:0;transform:translate(-50%,-100%);display:none;flex-direction:column;align-items:center;gap:3px;pointer-events:none;';
    const bang = document.createElement('span'); bang.style.cssText = 'display:none;font-family:Cinzel,serif;font-weight:700;font-size:22px;line-height:1;color:var(--go,#d4a843);text-shadow:0 0 12px rgba(212,168,67,.9),0 2px 0 #000'; bang.textContent = '!';
    const nm = document.createElement('span'); nm.style.cssText = 'font-family:Cinzel,serif;font-size:11px;font-weight:700;color:#fff;text-shadow:0 1px 2px #000,0 0 6px rgba(0,0,0,.8);white-space:nowrap'; nm.textContent = agent.name;
    const bar = document.createElement('span'); bar.style.cssText = 'display:none;width:46px;height:5px;border-radius:2px;background:rgba(0,0,0,.65);box-shadow:0 0 0 1px rgba(0,0,0,.6);overflow:hidden';
    const fill = document.createElement('span'); fill.style.cssText = `display:block;height:100%;width:0%;background:${agent.avatarColor || '#a78bfa'};transition:width .3s`; bar.appendChild(fill);
    el.append(bang, nm, bar); this.labelsEl.appendChild(el); this.domEls.push(el);
    const h = { id: agent.id, name: agent.name, agent, ck, cls: C, root, model, mixer: new THREE.AnimationMixer(model), clips: g.animations, acts: {}, x: 0, z: 0, yaw: 0, face: 0, path: [], run: false, score: null, lock: 0, el, bang, bar, fill, idleT: 3 + Math.random() * 6 };
    proxy.userData.pick = { kind: 'hero', h }; this.picks.push(proxy); h.proxy = proxy;
    this.loco(h, 'idle'); return h;
  }
  removeHero(h) {
    this.scene.remove(h.root); h.el.remove(); this.domEls = this.domEls.filter((e) => e !== h.el); this.picks = this.picks.filter((p) => p !== h.proxy);
    h.mixer.stopAllAction(); h.root.traverse((o) => { if (o.isMesh && o.geometry && !o.isSkinnedMesh) o.geometry.dispose?.(); });
  }
  clipOf(h, names) {
    for (const n of names) { const c = h.clips.find((x) => x.name === n); if (c) return c; }
    for (const n of names) { const k = n.split('_').filter((w) => !/^(1H|2H|A|B|C)$/.test(w))[0]; const c = k && h.clips.find((x) => x.name.includes(k)); if (c) return c; }
    return null;
  }
  act(h, names, o = {}) {
    const c = this.clipOf(h, names); if (!c) return 0;
    const a = h.acts[c.name] || (h.acts[c.name] = h.mixer.clipAction(c)); const loop = !!o.loop, fade = o.fade ?? 0.12;
    a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); a.clampWhenFinished = !loop; a.timeScale = o.ts || 1; a.enabled = true; a.setEffectiveWeight(1);
    if (h.cur && h.cur !== a) { a.reset(); a.play(); a.crossFadeFrom(h.cur, fade, false); } else { a.reset(); a.play(); }
    h.cur = a; h.curName = c.name; const d = c.duration / (o.ts || 1); h.lock = o.lock === false ? 0 : (o.hold ? 1e9 : Math.max(0.05, d - fade)); return d;
  }
  loco(h, kind) {
    if (h.lockKind === kind && h.lock <= 0 && h.cur) return; h.lockKind = kind;
    const n = kind === 'run' ? ['Running_A', 'Running_B'] : kind === 'walk' ? ['Walking_A', 'Walking_B'] : (this.q && this.q.phase !== 'return' ? [h.cls.idle || 'Idle', 'Idle'] : ['Idle']);
    this.act(h, n, { loop: true, lock: false, fade: 0.22 });
  }
  async setRoster(agents, tplId) {
    const serial = ++this.rosterSerial;
    const list = (agents || []).slice(0, 4); const cls = assignClasses(list); const keep = {}; this.heroes.forEach((h) => { keep[h.id] = h; });
    const hi = Math.max(0, this.halls.findIndex((h) => h.tpl && h.tpl.id === tplId)); const hall = this.halls[hi] || this.halls[0]; this.rosterTpl = tplId;
    const made = await Promise.all(list.map((a, i) => { const h = keep[a.id]; if (h && h.ck === cls[i]) { delete keep[a.id]; return h; } return this.makeHero(a, cls[i]); }));
    if (!this.alive) return;
    if (serial !== this.rosterSerial) { made.forEach((h) => { if (h && !this.heroes.includes(h)) this.removeHero(h); }); return; }
    const next = [];
    made.forEach((h, i) => {
      if (!h) return; const a = list[i]; h.agent = a; h.id = a.id; h.name = a.name; h.hall = hall; h.score = null;
      const off = (i - (list.length - 1) / 2) * this.S * 0.42; h.home = { x: hall.fx - hall.dz * off, z: hall.fz + hall.dx * off };
      if (!h.placed) { h.x = h.home.x; h.z = h.home.z; h.yaw = h.face = 0; h.placed = true; }
      next.push(h);
    });
    Object.values(keep).forEach((h) => this.removeHero(h));
    this.heroes = next; this.syncRoster();
  }
  syncRoster() {
    this.cb.onRoster(this.heroes.map((h) => ({
      agentId: h.id, name: h.name, color: h.agent.avatarColor || '#a78bfa',
      className: (h.cls.race === 'Undead' ? '☠ ' : '') + h.cls.name.toUpperCase(), role: h.agent.role || '', score: h.score,
    })));
  }
  /** Hero for a turn: matched by agent id, then name. No match = the speaker is not in the party (no animation). */
  hero(id) { return this.heroes.find((h) => h.id === id) || this.heroes.find((h) => h.name === id) || null; }
  updHero(h, dt) {
    let moving = false;
    if (h.path.length && h.lock < 0.6) {
      const p = h.path[0]; const dx = p.x - h.x, dz = p.z - h.z, L = Math.hypot(dx, dz); const sp = (h.run ? 3.4 : 1.35) * this.S;
      if (L < (h.path.length > 1 ? 0.3 : 0.04) * this.S) h.path.shift();
      else {
        const st = Math.min(L, sp * dt); h.x += dx / L * st; h.z += dz / L * st; h.face = Math.atan2(dx, dz); moving = true;
        if (h.run && Math.random() < dt * 10) this.emit(this.fxN, { x: h.x, y: this.top + 0.05, z: h.z, vx: (Math.random() - 0.5) * 0.4, vy: 0.5, vz: (Math.random() - 0.5) * 0.4, drag: 2, life: 0.6, r: 0.72, gg: 0.62, b: 0.46, a: 0.35, s: this.S * 0.12, s1: this.S * 0.3 });
      }
    }
    if (!moving && h.faceT) h.face = Math.atan2(h.faceT.x - h.x, h.faceT.z - h.z);
    for (const o of this.heroes) { if (o === h) continue; const dx = h.x - o.x, dz = h.z - o.z, d = Math.hypot(dx, dz), m = this.S * 0.42; if (d < m && d > 1e-4) { const k = (m - d) * (moving ? 0.08 : 0.3); h.x += dx / d * k; h.z += dz / d * k; } }
    h.yaw = angLerp(h.yaw, h.face, 1 - Math.exp(-dt * 12));
    if (h.lock > 0) h.lock -= dt; else this.loco(h, moving ? (h.run ? 'run' : 'walk') : 'idle');
    // Idle life: random gestures (looks only).
    if (!this.q && !moving && h.lock <= 0) { h.idleT -= dt; if (h.idleT < 0) { h.idleT = 6 + Math.random() * 8; this.act(h, [['Interact', 'Cheer', 'Use_Item', 'PickUp'][Math.floor(Math.random() * 4)]]); } }
    h.root.position.set(h.x, this.top, h.z); h.root.rotation.y = h.yaw; h.mixer.update(dt);
  }

  // ── director (rules from shared/director.ts) ──
  async startReplay(d, why) {
    if (!d || !this.ready) return;
    if (this.q) this.clearQuestUi();
    this.q = null; this.cb.onDialogue(null);
    const serial = this.loadingReplay = (this.loadingReplay || 0) + 1;
    const party = (d.agents || []).slice(0, 4);
    await this.setRoster(party, d.templateId); if (!this.alive) return;
    if (serial !== this.loadingReplay) return; // a newer replay (or end) took over
    this.loadingReplay = 0;
    const n = this.heroes.length; const slots = [];
    for (let i = 0; i < n; i++) { const a = (i + 0.5) / Math.max(1, n) * Math.PI * 2 + 0.4; slots.push({ x: this.A.x + Math.cos(a) * this.AR * 0.58, z: this.A.z + Math.sin(a) * this.AR * 0.58 }); }
    this.heroes.forEach((h, i) => {
      h.slot = slots[i]; h.score = null; h.faceT = null; h.bang.style.display = 'none'; h.run = true; h.lock = 0;
      const inA = Math.hypot(h.x - this.A.x, h.z - this.A.z) < this.AR * 1.2; h.path = inA ? [slots[i]] : this.outPath(h, slots[i]);
    });
    this.syncRoster();
    this.q = { d, ri: 0, ti: -1, phase: 'depart', t: 0, paused: false, speed: 1, done: {}, plan: planEffects(d), discord: null, lastSpeaker: null, cur: null };
    this.qBase = { workflowId: d.id, kicker: 'REPLAY · ' + (RUN[d.status] || d.status || '').toUpperCase(), title: d.title, roundLine: 'MARCHING OUT', src: 'Agreement appears after each round', chip: 'pending', live: true };
    const lead = this.heroes[0] || this.A;
    this.focusOn(lead.x, lead.z, this.view === 'tower' ? this.S * 9 : this.S * 16); this.follow = true;
    this.cb.onVerdict(null); this.cb.onNeeds(null);
    this.emitQuest();
    this.narrate(why || `The party marches to the arena to replay “${d.title}”.`); this.audio.sfx('horn'); this.audio.setBattle(true);
    if (!this.heroes.length) { this.q.phase = 'ready'; this.q.t = 0; }
  }
  emitQuest(patch) {
    const q = this.q; if (!q) return; if (patch) Object.assign(this.qBase, patch);
    this.cb.onQuest({ ...this.qBase, ...teamBarVM(q.discord), paused: q.paused, speed: q.speed });
  }
  outPath(h, slot) {
    const P = (c) => this.ax(c[0], c[1]); const j = (p) => ({ x: p.x + (Math.random() - 0.5) * this.S * 0.25, z: p.z + (Math.random() - 0.5) * this.S * 0.25 });
    return [...this.routeCells(h).map((c) => j(P(c))), slot];
  }
  /** Hall door → plaza → east road → arena entrance, as turning points along the roads. */
  routeCells(h) {
    const from = h.hall ? h.hall.door : LAYOUT.doors.b05[0], to = [LAYOUT.A[0] - 1, LAYOUT.A[1]];
    const p = roadPath(from, to); return p.length ? p : [from, to];
  }
  homePath(h) { const P = (c) => this.ax(c[0], c[1]); return [...this.routeCells(h).slice().reverse().map(P), h.home]; }
  /** Walk home along the roads from wherever the hero is: join the route at the nearest waypoint. */
  pathHomeFrom(h) {
    const P = this.homePath(h); let bi = 0, bd = Infinity;
    P.forEach((p, i) => { const d = Math.hypot(p.x - h.x, p.z - h.z); if (d < bd) { bd = d; bi = i; } });
    return P.slice(bi);
  }
  clearQuestUi() { this.heroes.forEach((h) => { h.bang.style.display = 'none'; }); this.cb.onDialogue(null); this.cb.onNeeds(null); this.cb.onVerdict(null); }
  endQuest() {
    this.loadingReplay = 0; const q = this.q; this.q = null; this.audio.setBattle(false); this.clearQuestUi(); this.cb.onQuest(null);
    this.heroes.forEach((h) => { h.faceT = null; h.run = false; h.lock = 0; h.score = null; h.path = this.pathHomeFrom(h); });
    this.syncRoster();
    if (q) this.narrate('Quest ended. The party walks home.');
    this.applyView();
  }
  nextTurn() {
    const q = this.q, r = q.d.rounds[q.ri]; q.ti++;
    if (!r || q.ti >= (r.turns || []).length) return this.roundEnd();
    const t = r.turns[q.ti], h = this.hero(t.agentId) || this.hero(t.agentName);
    const agent = (q.d.agents || []).find((a) => a.id === t.agentId);
    let tg = null;
    if (h) {
      const prev = q.lastSpeaker && q.lastSpeaker !== h ? q.lastSpeaker : null;
      const idx = this.heroes.indexOf(h); tg = prev || this.heroes[(idx + 1) % this.heroes.length] || h;
      q.lastSpeaker = h;
    }
    const name = h ? h.name : t.agentName, clsName = h ? h.cls.name : 'Offstage';
    const text = dialogueText(t, name);
    const fx = (q.plan[q.ri] || [])[q.ti] || 'neutral';
    let eng = null;
    if (h && !h.cls.ranged && tg && tg !== h) { const dx = h.x - tg.x, dz = h.z - tg.z, L = Math.hypot(dx, dz) || 1; eng = { x: tg.x + dx / L * this.S * 0.5, z: tg.z + dz / L * this.S * 0.5 }; }
    q.cur = { h, tg, t, fx, sub: h ? 'approach' : 'talk', text, dur: Math.min(8, 2.6 + text.length * 0.026), shown: 0, hit: false, done: !h,
      speaker: speakerLine(name, clsName, t, agent || h?.agent), color: (agent || h?.agent)?.avatarColor || 'var(--go)' };
    if (h) { h.path = eng ? [eng] : []; h.run = true; h.faceT = tg; if (tg && tg !== h) tg.faceT = h; }
    q.phase = 'turn'; q.t = 0;
    this.cb.onDialogue({ speaker: q.cur.speaker, color: q.cur.color, text: '' });
    this.emitQuest({ roundLine: roundLine(q.d, q.ri, q.ti) });
  }
  strike(c) {
    const h = c.h, C = h.cls; const d = this.act(h, [C.atk[Math.floor(Math.random() * C.atk.length)]], { ts: 1.05 });
    c.atkDur = d || 0.8; c.contact = c.atkDur * (C.ranged ? 0.5 : 0.42); this.audio.sfx(C.ranged ? 'cast' : 'whoosh');
  }
  /** Effects only (no numbers): endorse = the point lands, amend = glancing blow, object = parry and counter, no vote = neutral exchange. */
  impact(c) {
    const { h, tg, fx } = c; c.done = true; if (!this.q || !tg || tg === h) return; const S = this.S; const p = { x: tg.x, y: this.top + this.HH * 0.6, z: tg.z };
    const burst = (n, col, sp) => { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, b = Math.random() * 3.14, v = sp * (0.4 + Math.random()); this.emit(this.fxA, { x: p.x, y: p.y, z: p.z, vx: Math.cos(a) * Math.sin(b) * v, vy: Math.cos(b) * v + v * 0.4, vz: Math.sin(a) * Math.sin(b) * v, g: -9 * S, drag: 1.5, life: 0.35 + Math.random() * 0.4, r: col[0], gg: col[1], b: col[2], s: S * 0.07, s1: S * 0.02 }); } };
    if (fx === 'strike') { this.act(tg, [Math.random() < 0.5 ? 'Hit_A' : 'Hit_B']); burst(46, [1, 0.78, 0.35], 5 * S); this.hitStop = 0.09; this.shake = 0.25; this.audio.sfx('clash'); }
    else if (fx === 'parry') { this.act(tg, ['Block_Attack', 'Block_Hit', 'Block']); this.timers.push({ at: this.sim + 0.25, fn: () => this.act(h, ['Hit_B', 'Hit_A']) }); burst(26, [0.75, 0.55, 1], 4 * S); this.audio.sfx('block'); }
    else if (fx === 'glance') { this.act(tg, ['Block_Hit', 'Block', 'Hit_A']); burst(22, [0.6, 0.8, 1], 3.5 * S); this.audio.sfx('block'); this.hitStop = 0.05; }
    else { this.act(tg, ['Block', 'Block_Hit']); burst(10, [0.85, 0.85, 0.9], 2.5 * S); this.audio.sfx('block'); }
  }
  roundEnd() {
    const q = this.q, r = q.d.rounds[q.ri]; if (!r) return this.verdictPhase();
    this.cb.onDialogue(null);
    this.heroes.forEach((h) => { h.faceT = { x: this.A.x, z: this.A.z }; h.run = false; if (h.slot) h.path = [h.slot]; });
    q.discord = teamBarAfterRound(q.discord, r); // unmeasured round: the bar holds
    const sc = heroScores(r, this.heroes.map((h) => h.agent)); this.heroes.forEach((h) => { h.score = sc[h.id] ?? null; }); this.syncRoster();
    this.emitQuest({ roundLine: `ROUND ${r.roundNumber} COMPLETE`, src: 'Measured by: ' + srcOf(r.scoringSource).short });
    this.narrate(roundNarration(r), 'var(--cy)'); q.phase = 'roundPause'; q.t = 0; this.audio.sfx('chime');
  }
  verdictPhase() {
    const q = this.q, d = q.d, cr = d.consensusReport || {}; const v = verdictVM(d);
    q.phase = 'verdict'; q.t = 0; this.cb.onDialogue(null); this.audio.setBattle(false);
    q.discord = teamBarAtVerdict(q.discord, d);
    this.heroes.forEach((h, i) => { h.faceT = { x: this.camera.position.x, z: this.camera.position.z }; if (cr.status === 'reached' || (cr.status === 'partial' && i % 2 === 0)) this.timers.push({ at: this.sim + i * 0.15, fn: () => this.act(h, ['Cheer'], { loop: true, hold: true }) }); });
    if (cr.status === 'reached') this.fw = 3.2;
    this.focusOn(this.A.x, this.A.z, this.view === 'tower' ? this.S * 6.5 : this.S * 12, 0.5);
    this.cb.onVerdict(v);
    this.emitQuest({ roundLine: 'VERDICT', kicker: v.word.toUpperCase(), chip: cr.status === 'reached' ? 'ok' : cr.status === 'partial' ? 'warn' : cr.status === 'impasse' ? 'fail' : 'pending', live: false, src: 'Measured by: ' + v.src });
    this.narrate(`${v.word}. ${cr.verdictSummary || ''}`.trim().slice(0, 220), v.color); this.audio.sfx(cr.status === 'reached' ? 'fanfare' : 'alert');
  }
  director(dt) {
    const q = this.q; if (!q || q.paused) return; q.t += dt;
    const centroid = () => this.heroes.reduce((a, h) => ({ x: a.x + h.x / this.heroes.length, z: a.z + h.z / this.heroes.length }), { x: 0, z: 0 });
    if (q.phase === 'depart') {
      if (this.follow && this.heroes.length) { const c = centroid(); this.goal.tx = c.x; this.goal.tz = c.z; }
      if (this.heroes.every((h) => !h.path.length)) {
        q.phase = 'ready'; q.t = 0; this.follow = false; this.heroes.forEach((h) => { h.faceT = { x: this.A.x, z: this.A.z }; });
        const r0 = q.d.rounds[0]; this.narrate(`Round ${r0 ? r0.roundNumber : 1}: ${r0 ? (r0.title || '').replace(/^Round \d+:\s*/, '') : ''}.`);
        this.focusOn(this.A.x, this.A.z, this.view === 'tower' ? this.S * 7.5 : this.S * 13, this.view === 'tower' ? 0.62 : 0.86); this.audio.sfx('horn');
      }
    }
    if (q.phase === 'ready' && q.t > 1) this.nextTurn();
    if (q.phase === 'turn') {
      const c = q.cur, h = c.h;
      if (c.sub === 'approach' && h && !h.path.length) { c.sub = 'strike'; q.t = 0; this.strike(c); }
      if (c.sub === 'strike') {
        if (!c.hit && q.t >= c.contact) { c.hit = true; if (h.cls.ranged && c.tg && c.tg !== h) this.shoot(c); else this.impact(c); }
        if (c.done && q.t > (c.atkDur || 0.8) * 0.9) { c.sub = 'talk'; q.t = 0; }
      }
      if (c.sub === 'talk') {
        if (c.skip) { c.skip = false; q.t = 999; }
        const n = Math.min(c.text.length, Math.floor(q.t * 46));
        if (n > c.shown) {
          if (Math.floor(n / 6) > Math.floor(c.shown / 6)) this.audio.sfx('blip');
          c.shown = n; this.cb.onDialogue({ speaker: c.speaker, color: c.color, text: c.text.slice(0, n) }); this.speakUntil = this.sim + 0.4;
        }
        if (q.t > c.dur) {
          if (c.shown < c.text.length) { c.shown = c.text.length; this.cb.onDialogue({ speaker: c.speaker, color: c.color, text: c.text }); }
          c.sub = 'back'; if (h) { h.path = h.slot ? [h.slot] : []; h.run = false; h.faceT = null; } if (c.tg) c.tg.faceT = null;
        }
      }
      if (c.sub === 'back' && (!h || (!h.path.length && h.lock <= 0))) { if (h) h.faceT = { x: this.A.x, z: this.A.z }; this.nextTurn(); }
    }
    if (q.phase === 'roundPause' && q.t > 2.4) {
      const r = q.d.rounds[q.ri]; const clar = r ? pendingClarification(q.d, r.roundNumber, q.done) : null;
      if (clar) {
        q.phase = 'needs'; q.needClar = clar;
        const asker = clar.questions?.[0]?.agentName || 'The party'; const who = this.hero(asker);
        if (who) who.bang.style.display = 'block';
        const whoName = who ? who.name : asker;
        this.cb.onNeeds({ workflowId: q.d.id, clarification: clar, who: whoName });
        const nq = (clar.questions || []).length;
        this.narrate(`${whoName} has ${nq} question${nq === 1 ? '' : 's'} for you before round ${r.roundNumber + 1}.`, 'var(--go)'); this.audio.sfx('alert');
      } else {
        q.ri++; q.ti = -1; q.lastSpeaker = null;
        if (q.ri >= q.d.rounds.length) this.verdictPhase();
        else { const rn = q.d.rounds[q.ri]; this.narrate(`Round ${rn.roundNumber}: ${(rn.title || '').replace(/^Round \d+:\s*/, '')}.`); q.phase = 'ready'; q.t = 0; }
      }
    }
    if (q.phase === 'verdict' && (q.vt || 0) > 4.5) {
      q.phase = 'return'; this.cb.onVerdict(null);
      this.heroes.forEach((h) => { h.lock = 0; h.faceT = null; h.run = false; h.path = this.homePath(h); }); this.follow = true;
    }
    if (q.phase === 'return') {
      if (this.follow && this.heroes.length) { const c = centroid(); this.goal.tx = c.x; this.goal.tz = c.z; }
      if (this.heroes.every((h) => !h.path.length)) {
        const d = q.d; this.q = null; this.follow = false; this.heroes.forEach((h) => { h.yaw = h.face = 0; h.score = null; });
        const tr = this.trophies.find((t) => t.id === d.id); if (tr) tr.glow = 6;
        this.cb.onQuest(null); this.syncRoster();
        this.narrate(tr ? `The trophy for “${d.title.slice(0, 60)}” is back with the others. Click the gold chest to read the answer.` : 'The party is home.', 'var(--go)');
        this.audio.sfx('chime'); this.applyView();
      }
    }
  }
  shoot(c) { const h = c.h, S = this.S; this.proj.push({ x: h.x + Math.sin(h.yaw) * S * 0.3, y: this.top + this.HH * 0.7, z: h.z + Math.cos(h.yaw) * S * 0.3, tg: c.tg, t: 0, dur: 0.32, kind: h.cls.ranged, c }); }
  updProj(dt) {
    for (let i = this.proj.length - 1; i >= 0; i--) {
      const p = this.proj[i]; p.t += dt; const k = Math.min(1, p.t / p.dur); const tx = p.tg.x, ty = this.top + this.HH * 0.6, tz = p.tg.z;
      const x = p.x + (tx - p.x) * k, y = p.y + (ty - p.y) * k + Math.sin(k * Math.PI) * this.S * 0.15, z = p.z + (tz - p.z) * k;
      const col = p.kind === 'bolt' ? [0.55, 0.45, 1] : [1, 0.9, 0.6];
      for (let j = 0; j < 4; j++) this.emit(this.fxA, { x, y, z, vx: (Math.random() - 0.5) * 0.3, vy: (Math.random() - 0.5) * 0.3, vz: (Math.random() - 0.5) * 0.3, life: 0.3, r: col[0], gg: col[1], b: col[2], s: this.S * (p.kind === 'bolt' ? 0.16 : 0.07), s1: 0.01 });
      if (k >= 1) { this.proj.splice(i, 1); this.impact(p.c); }
    }
  }
  narrate(text, color) {
    if (!text || text === this.lastNarr) return; this.lastNarr = text;
    this.cb.onNarrate(text, color || 'var(--tx)'); this.speakUntil = this.sim + 2.2;
  }

  // ── camera & input ──
  presets() {
    const S = this.S, C = this.ax(...this.hexOf('b01')[0]);
    const fit = (pts, yaw, pitch, minD) => {
      const xs = pts.map((p) => p.x), zs = pts.map((p) => p.z), w = Math.max(...xs) - Math.min(...xs), dz = Math.max(...zs) - Math.min(...zs);
      const asp = Math.max(1, this.camera.aspect || 1.6), t = Math.tan((this.camera.fov / 2) * Math.PI / 180);
      // width must fit the horizontal field of view; depth (seen at `pitch`) the vertical one
      return { tx: (Math.max(...xs) + Math.min(...xs)) / 2, tz: (Math.max(...zs) + Math.min(...zs)) / 2 + S * 1.5, yaw, pitch, dist: Math.max(minD, (w / 2) / (t * asp) * 1.15, (dz * Math.sin(pitch)) / (2 * t) * 1.15) };
    };
    const at = (id) => this.hexOf(id).map(([q, r]) => this.ax(q, r));
    // Realm: the whole town. Tower: the daily quarters (keep, arena quarter, guild quarter).
    if (this.view === 'realm') { const f = fit(BUILDINGS.flatMap((b) => at(b.id)), 0.2, 1.02, S * 40); f.dist *= 1.08; f.tz += S * 3; return f; }
    const daily = BUILDINGS.filter((b) => ['heart', 'debate', 'builders'].includes(b.district)).flatMap((b) => at(b.id));
    const f = fit([...daily, { x: this.A.x + this.AR, z: this.A.z }, { x: this.A.x, z: this.A.z - this.AR }], 0.06, 0.92, S * 24);
    f.dist *= 0.92; f.tz -= S * 1.2; return f;
  }
  setFog() { const S = this.S; const d = this.presets().dist; this.scene.fog.near = Math.max(S * 32, d * 1.25); this.scene.fog.far = Math.max(S * 104, d * 3.6); }
  applyView(snap) {
    if (!this.S || !this.A) return; const p = this.presets(); Object.assign(this.goal, p);
    if (snap) Object.assign(this.cam, { ...p, dist: p.dist * 1.5, pitch: p.pitch + 0.15 });
    this.setFog();
  }
  setView(v) {
    if (v !== 'tower' && v !== 'realm') return; if (v === this.view) return; this.view = v;
    if (!this.q) this.applyView(); else { this.goal.dist = v === 'tower' ? this.S * 7.5 : this.S * 13; this.goal.pitch = v === 'tower' ? 0.62 : 0.86; this.setFog(); }
    this.audio.sfx('whoosh');
  }
  focusOn(x, z, dist, pitch) { this.goal.tx = x; this.goal.tz = z; if (dist) this.goal.dist = dist; if (pitch) this.goal.pitch = pitch; }
  focus(t) {
    if (!this.ready || !t) return; const S = this.S, d = this.view === 'tower' ? S * 8 : S * 14; let p = null;
    if (t.kind === 'building') {
      const hx = this.hexOf(t.id); let x = 0, z = 0; hx.forEach(([q, r]) => { const a = this.ax(q, r); x += a.x / hx.length; z += a.z / hx.length; });
      const ext = Math.max(0, ...hx.map(([q, r]) => { const a = this.ax(q, r); return Math.hypot(a.x - x, a.z - z); }));
      p = { x, z }; if (ext > 0) { this.follow = false; this.focusOn(x, z, Math.max(d, ext * 1.9 + S * 5)); return; }
    }
    else if (t.kind === 'guild') { const h = this.halls.find((x) => x.tpl && x.tpl.id === t.templateId); if (h) p = h; }
    else if (t.kind === 'machine') { const f = this.forges.find((x) => x.m && x.m.providerId === t.providerId); if (f) p = f; }
    else if (t.kind === 'trophy') { const tr = this.trophies.find((x) => x.id === t.workflowId); if (tr) p = tr; }
    else if (t.kind === 'hero') { const h = this.heroes.find((x) => x.id === t.agentId); if (h) p = h; }
    // Look down steeply at places (pitch 1.1) so a tall neighbour, like the castle and its orb, can't block the view.
    if (p) { this.follow = false; this.focusOn(p.x, p.z, Math.min(this.goal.dist, t.kind === 'hero' ? S * 5 : d), t.kind === 'hero' ? undefined : 1.1); }
  }
  bindInput(el) {
    this.drag = null; this.keys = {};
    this.on(el, 'contextmenu', (e) => e.preventDefault());
    this.on(el, 'pointerdown', (e) => { this.drag = { x: e.clientX, y: e.clientY, b: e.button, moved: 0 }; try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ } });
    this.on(el, 'pointermove', (e) => {
      const r = el.getBoundingClientRect(); this.mouse = { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height, cx: e.clientX, cy: e.clientY };
      if (this.drag) {
        const dx = e.clientX - this.drag.x, dy = e.clientY - this.drag.y; this.drag.moved += Math.abs(dx) + Math.abs(dy); this.drag.x = e.clientX; this.drag.y = e.clientY;
        if (this.drag.b === 2 || e.shiftKey) { this.goal.yaw -= dx * 0.006; this.goal.pitch = Math.max(0.35, Math.min(1.35, this.goal.pitch + dy * 0.004)); }
        else if (this.drag.moved > 4) { const k = this.goal.dist * 0.0016, c = Math.cos(this.goal.yaw), s = Math.sin(this.goal.yaw); this.goal.tx -= (dx * c + dy * s) * k; this.goal.tz -= (-dx * s + dy * c) * k; this.follow = false; }
      }
      this.hoverDirty = true;
    });
    this.on(el, 'pointerup', () => { const d = this.drag; this.drag = null; if (d && d.moved < 5 && d.b === 0) this.click(this.pickAt()); });
    this.on(el, 'pointercancel', () => { this.drag = null; });
    this.on(el, 'pointerleave', () => { this.mouse = null; this.hoverDirty = true; });
    this.on(el, 'wheel', (e) => { e.preventDefault(); const S = this.S || 1; this.goal.dist = Math.max(S * 3.2, Math.min(S * 120, this.goal.dist * (1 + Math.sign(e.deltaY) * 0.1))); }, { passive: false });
    const typing = (e) => { const t = e.target; return t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable); };
    this.on(window, 'keydown', (e) => { if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return; this.keys[e.key.toLowerCase()] = true; });
    this.on(window, 'keyup', (e) => { this.keys[e.key.toLowerCase()] = false; });
    this.on(window, 'blur', () => { this.keys = {}; });
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(this.stage);
  }
  resize() {
    if (!this.renderer) return; const w = this.stage.clientWidth || 1, h = this.stage.clientHeight || 1;
    this.renderer.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
  pickAt() {
    if (!this.mouse || !this.camera) return null;
    this.ndc.set(this.mouse.x / this.mouse.w * 2 - 1, -(this.mouse.y / this.mouse.h) * 2 + 1); this.ray.setFromCamera(this.ndc, this.camera);
    const hit = this.ray.intersectObjects(this.picks, false); return hit.length ? hit[0].object.userData.pick : null;
  }
  /** Internal pick record → PickTarget for the HUD. */
  target(pk) {
    if (!pk) return null; const D = this.D;
    if (pk.kind === 'hero') return { kind: 'hero', agentId: pk.h.id };
    if (pk.kind === 'trophy') return { kind: 'trophy', workflowId: pk.d.id };
    if (pk.kind === 'guild') { const t = D && D.halls[pk.i]; return t ? { kind: 'guild', templateId: t.id } : { kind: 'building', id: 'b05' }; }
    if (pk.kind === 'machine') { const m = D && D.machines[pk.i]; return m ? { kind: 'machine', providerId: m.providerId } : { kind: 'building', id: 'b17' }; }
    return { kind: 'building', id: pk.id };
  }
  click(pk) {
    if (!pk || !this.ready) return; this.audio.sfx('tick');
    if (pk.kind === 'building' && pk.id === 'b02' && this.q) return; // a replay is running in the arena
    if (pk.pos && !this.q) { this.follow = false; this.focusOn(pk.pos[0], pk.pos[1], Math.min(this.goal.dist, this.S * (this.view === 'tower' ? 8 : 14))); }
    const t = this.target(pk); if (t) this.cb.onPick(t);
  }
  updCam(dt) {
    const g = this.goal, c = this.cam, S = this.S || 1; const K = this.keys || {}; const pan = g.dist * 0.9 * dt; const cy = Math.cos(g.yaw), sy = Math.sin(g.yaw);
    const mx = (K.d || K.arrowright ? 1 : 0) - (K.a || K.arrowleft ? 1 : 0), mz = (K.s || K.arrowdown ? 1 : 0) - (K.w || K.arrowup ? 1 : 0);
    if (mx || mz) { g.tx += (mx * cy + mz * sy) * pan; g.tz += (-mx * sy + mz * cy) * pan; this.follow = false; }
    if (K.q) g.yaw += dt * 1.4; if (K.e) g.yaw -= dt * 1.4; if (K.r) g.dist = Math.max(S * 3.2, g.dist * (1 - dt)); if (K.f) g.dist = Math.min(S * 120, g.dist * (1 + dt));
    const lim = S * 46; const L = Math.hypot(g.tx, g.tz); if (L > lim) { g.tx *= lim / L; g.tz *= lim / L; }
    const k = 1 - Math.exp(-dt * 4.2); c.tx += (g.tx - c.tx) * k; c.tz += (g.tz - c.tz) * k; c.dist += (g.dist - c.dist) * k; c.pitch += (g.pitch - c.pitch) * k; c.yaw = angLerp(c.yaw, g.yaw, k);
    const br = Math.sin(this.sim * 0.25) * 0.012; const sh = this.shake > 0 ? this.shake * S * 0.12 : 0; this.shake = Math.max(0, this.shake - dt * 2.2);
    const ty = (this.top || 0) + S * 0.3; const cp = Math.cos(c.pitch + br), sp = Math.sin(c.pitch + br);
    this.camera.position.set(c.tx + Math.sin(c.yaw) * cp * c.dist + (Math.random() - 0.5) * sh, ty + sp * c.dist + (Math.random() - 0.5) * sh, c.tz + Math.cos(c.yaw) * cp * c.dist);
    this.camera.lookAt(c.tx, ty, c.tz);
  }

  // ── lighting by local time ──
  hour() { const d = new Date(); return d.getHours() + d.getMinutes() / 60; }
  updSky() {
    const h = this.hour(); let i = 0; while (i < SKY.length - 2 && SKY[i + 1][0] <= h) i++; const a = SKY[i], b = SKY[i + 1], t = (h - a[0]) / (b[0] - a[0]);
    const mix = (x, y) => new THREE.Color(x).lerp(new THREE.Color(y), t), num = (x, y) => x + (y - x) * t;
    const el = Math.sin((h - 6) / 12 * Math.PI); const night = Math.max(0, Math.min(1, -el * 3 + 0.3)); this.night = night; this.audio.setNight(night);
    const az = (h / 24) * Math.PI * 2 + 0.6; const se = el > 0.05 ? el : Math.max(0.35, -el * 0.8);
    const dir = new THREE.Vector3(Math.cos(az) * Math.cos(Math.asin(Math.min(0.98, se))), Math.max(0.12, se), Math.sin(az) * Math.cos(Math.asin(Math.min(0.98, se)))).normalize(); if (el <= 0.05) dir.x *= -1;
    const S = this.S || 1, cx = this.cam.tx, cz = this.cam.tz; this.sun.position.set(cx + dir.x * S * 110, dir.y * S * 110, cz + dir.z * S * 110); this.sun.target.position.set(cx, 0, cz);
    const ext = Math.max(S * 9, this.cam.dist * 0.8); const sc = this.sun.shadow.camera;
    if (sc.right !== ext) { sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = S; sc.far = S * 280; sc.updateProjectionMatrix(); this.sun.shadow.bias = -0.0012; this.sun.shadow.normalBias = 0.06 * S; }
    this.sun.color.copy(mix(a[1], b[1])); this.sun.intensity = num(a[2], b[2]); this.hemi.color.copy(mix(a[3], b[3])); this.hemi.groundColor.copy(mix(a[4], b[4])); this.hemi.intensity = num(a[5], b[5]);
    this.fill.position.set(cx - dir.x * S * 60, S * 30, cz - dir.z * S * 60); this.fill.intensity = 0.25 + night * 0.15;
    this.skyU.top.value.copy(mix(a[6], b[6])); this.skyU.hor.value.copy(mix(a[7], b[7])); this.skyU.sunDir.value.copy(el > 0 ? dir : new THREE.Vector3(0, -1, 0)); this.skyU.sunCol.value.copy(this.sun.color); this.scene.fog.color.copy(this.skyU.hor.value);
    this.stars.material.opacity = night * 0.9; this.renderer.toneMappingExposure = 1.0 + night * 0.25;
    // Moon: at night the key light is moonlight; show the disc where it comes from.
    this.moon.material.opacity = night > 0.2 ? Math.min(1, (night - 0.2) * 2) : 0; this.moon.visible = night > 0.2;
    this.moon.position.set(this.camera.position.x + dir.x * 1150, Math.max(160, dir.y * 1150), this.camera.position.z + dir.z * 1150);
    // Painted cut-outs: tint with the light of the hour.
    if (this.cutoutMats) { const tint = new THREE.Color(1, 1, 1).lerp(this.sun.color, 0.3).multiplyScalar(0.5 + 0.5 * (1 - night)); this.cutoutMats.forEach((m) => m.color.copy(tint)); }
    this.updClock();
  }

  // ── loop ──
  loop() {
    if (!this.alive || !this.renderer) return; this.raf = requestAnimationFrame(() => this.loop());
    const raw = this.clock.getDelta(); const dt = Math.min(raw, 0.05);
    this.perfTick(raw);
    let sdt = dt; if (this.hitStop > 0) { this.hitStop -= dt; sdt *= 0.05; }
    if (this.q && !this.q.paused) sdt *= this.q.speed; else if (this.q && this.q.paused) sdt = 0;
    this.sim += sdt;
    for (let i = this.timers.length - 1; i >= 0; i--) if (this.sim >= this.timers[i].at) { const f = this.timers[i].fn; this.timers.splice(i, 1); f(); }
    if (this.S) {
      const S = this.S;
      if (!this.skyT || (this.skyT -= dt) < 0) { this.skyT = 1; this.updSky(); }
      if (this.q && this.q.phase === 'verdict' && !this.q.paused) this.q.vt = (this.q.vt || 0) + dt; // banner holds ~4.5 real seconds
      if (this.A) this.director(sdt);
      this.heroes.forEach((h) => this.updHero(h, sdt)); this.updProj(sdt);
      if (this.windU) this.windU.value += dt;
      if (this.orb) {
        this.orb.position.y = this.top + S * (3.6 + Math.sin(this.sim * 1.4) * 0.08); this.orb.rotation.y += dt * 0.6;
        this.orbL.intensity = 2 + Math.sin(this.sim * 3) * 0.4 + (this.sim < this.speakUntil ? 1.5 : 0);
        if (Math.random() < dt * 14) this.emit(this.fxA, { x: this.orb.position.x + (Math.random() - 0.5) * S * 0.3, y: this.orb.position.y, z: this.orb.position.z + (Math.random() - 0.5) * S * 0.3, vx: 0, vy: -S * 0.4, vz: 0, life: 1.2, r: 0.2, gg: 0.85, b: 0.95, s: S * 0.06, s1: 0 });
      }
      if (this.millBlade) this.millBlade.rotation.z += dt * 0.8;
      (this.clouds || []).forEach((o, i) => { o.position.x += dt * S * 0.15 * (1 + i % 3 * 0.3); if (o.position.x > S * 52) o.position.x = -S * 52; o.visible = this.view === 'realm'; });
      // Forges: fire = real memory load; offline = dark.
      this.forges.forEach((f, i) => {
        if (!f.lit) { f.L.intensity = 0; return; }
        const k = f.heat; f.L.intensity = (2 + Math.sin(this.sim * 9 + i) * 0.6) * (f.known ? 0.15 + k * 1.85 : 0.12) * (0.5 + this.night);
        if (f.known && k > 0 && Math.random() < dt * (1 + k * 16)) this.emit(this.fxN, { x: f.x + S * 0.25, y: this.top + S * 1.5, z: f.z, vx: S * 0.1, vy: S * (0.3 + k * 0.3), vz: 0, drag: 0.3, life: 3, r: 0.35, gg: 0.33, b: 0.32, a: 0.32, s: S * 0.25, s1: S * 0.9 });
        if (f.known && Math.random() < dt * k * 10) this.emit(this.fxA, { x: f.x + S * 0.25, y: this.top + S * 1.4, z: f.z, vx: (Math.random() - 0.5) * S * 0.4, vy: S * (0.8 + Math.random()), vz: (Math.random() - 0.5) * S * 0.4, g: -S * 0.4, life: 1.2, r: 1, gg: 0.55, b: 0.2, s: S * 0.05, s1: 0 });
      });
      (this.braziers || []).forEach((b) => { if (Math.random() < dt * 22) this.emit(this.fxA, { x: b.x + (Math.random() - 0.5) * S * 0.12, y: b.y, z: b.z + (Math.random() - 0.5) * S * 0.12, vx: 0, vy: S * (0.5 + Math.random() * 0.5), vz: 0, drag: 1, life: 0.55, r: 1, gg: 0.6, b: 0.22, s: S * 0.14, s1: S * 0.03 }); });
      if (this.arenaL) this.arenaL.intensity = 0.6 + this.night * 3 + Math.sin(this.sim * 11) * 0.2;
      this.trophies.forEach((t) => { if (t.glow > 0) { t.glow -= dt; if (Math.random() < dt * 20) this.emit(this.fxA, { x: t.x + (Math.random() - 0.5) * S * 0.3, y: this.top + S * 0.2, z: t.z, vx: 0, vy: S * 0.6, vz: 0, life: 1, r: 1, gg: 0.85, b: 0.35, s: S * 0.06, s1: 0 }); } });
      this.boats.forEach((b) => { b.g.position.y = this.top - S * 0.02 + Math.sin(this.sim * 1.3 + b.ph) * S * 0.015; b.g.rotation.z = Math.sin(this.sim * 0.9 + b.ph) * 0.04; });
      if (this.fw > 0) {
        this.fw -= dt;
        if (Math.random() < dt * 4) {
          const x = this.A.x + (Math.random() - 0.5) * this.AR, z = this.A.z + (Math.random() - 0.5) * this.AR, y = this.top + S * (3 + Math.random() * 1.5);
          const cs = [[1, 0.8, 0.3], [0.5, 0.85, 1], [0.75, 0.5, 1], [0.4, 1, 0.55]][Math.floor(Math.random() * 4)];
          for (let i = 0; i < 70; i++) { const a = Math.random() * 6.28, b = Math.random() * 3.14, v = S * (1.5 + Math.random() * 1.5); this.emit(this.fxA, { x, y, z, vx: Math.cos(a) * Math.sin(b) * v, vy: Math.cos(b) * v, vz: Math.sin(a) * Math.sin(b) * v, g: -S * 1.2, drag: 1.2, life: 1.2 + Math.random() * 0.6, r: cs[0], gg: cs[1], b: cs[2], s: S * 0.08, s1: S * 0.02 }); }
          this.audio.sfx('pop');
        }
      }
      this.updPool(this.fxA, sdt || dt * 0.05); this.updPool(this.fxN, sdt || dt * 0.05);
      this.updCam(dt); this.updCutouts(); this.updHover(); this.updLabels();
    }
    this.renderer.render(this.scene, this.camera);
  }
  updCutouts() {
    if (!this.cutouts.length) return; const cp = this.camera.position; const lim = 15 * Math.PI / 180;
    this.cutouts.forEach((c) => { const want = Math.atan2(cp.x - c.x, cp.z - c.z); const d = angDiff(c.base, want); c.m.rotation.y = c.base + Math.max(-lim, Math.min(lim, d)); });
  }
  perfTick(raw) {
    const P = this.perf; if (raw > 0.25) return; P.acc += raw; P.n++; P.cool -= raw;
    if (P.acc > 2) {
      const ms = P.acc / P.n * 1000; P.acc = 0; P.n = 0; if (P.cool > 0) return;
      if (ms > 26 && this.tier < TIERS.length - 1) { this.setTier(this.tier + 1); P.cool = 3; P.good = 0; }
      else if (ms < 13) { if (++P.good >= 3 && this.tier > 0) { this.setTier(this.tier - 1); P.good = 0; P.cool = 4; } }
      else P.good = 0;
    }
  }
  updHover() {
    if (!this.hoverDirty || this.drag) return; this.hoverDirty = false; const g = this.ready ? this.pickAt() : null; const prev = this.hoverPick;
    if (prev && prev !== g && prev.ring) prev.ring.visible = false; if (g && g.ring) g.ring.visible = true; this.hoverPick = g;
    this.renderer.domElement.style.cursor = g ? 'pointer' : 'grab';
    if (!g) { if (prev) this.cb.onHover(null); return; }
    if (prev !== g) this.audio.sfx('tick');
    const info = this.describe(g); this.cb.onHover({ ...info, x: this.mouse.cx, y: this.mouse.cy });
  }
  /** Hover card: "Fantasy · Plain", one live status line built only from data, and the old-UI features. */
  describe(pk) {
    const D = this.D || {}; const raw = D.raw || {};
    const bt = (id) => BUILDINGS.find((b) => b.id === id);
    const card = (id, sub) => { const b = bt(id); return { title: `${b.fantasy} · ${b.plain}`, sub: sub ?? b.outside, was: b.was.join(' · ') }; };
    if (pk.kind === 'hero') {
      const a = pk.h.agent || {};
      return { title: `${pk.h.name} · ${pk.h.cls.name}`, sub: `${a.role || 'Agent'} · seat model ${a.modelId || '—'}${pk.h.score == null ? '' : ` · signed off at ${pk.h.score}`}`, was: 'Agent seat in a panel (Studio · Panels)' };
    }
    if (pk.kind === 'trophy') {
      const v = verdictVM(pk.d); const b = bt('b04');
      return { title: `${b.fantasy} · ${b.plain}`, sub: `${pk.d.title} — ${v.word} · ${v.score} (${v.src})`, was: b.was.join(' · ') };
    }
    if (pk.kind === 'guild') { const t = D.halls?.[pk.i]; return card('b05', t ? `${t.title} · ${(t.agents || []).length} heroes` : 'No panel in this hall yet'); }
    if (pk.kind === 'machine') {
      const m = D.machines?.[pk.i]; if (!m) return card('b17', 'No machine at this forge');
      const gb = sumGb(m), n = Array.isArray(m.loaded) ? m.loaded.length : null;
      return card('b17', `${m.label}: ${fmtGb(gb)} GB of ${m.memoryGb ?? '—'} GB held · ${n == null ? '—' : n} model${n === 1 ? '' : 's'}${m.online ? '' : ' · offline'}`);
    }
    const id = pk.id, wf = D.workflows || [], cnt = (st) => wf.filter((w) => w.status === st).length;
    const list = (p, k) => (Array.isArray(raw[p]?.[k]) ? raw[p][k] : null);
    switch (id) {
      case 'b01': return card(id, D.providers ? statusSentence(D) : undefined);
      case 'b02': return card(id, this.q ? `Replaying “${this.q.d.title}”` : `${(D.done || []).length} finished debates · click to watch one`);
      case 'b03': return card(id, `${cnt('awaiting_input')} need you · ${cnt('running')} running · ${wf.length} debates`);
      case 'b04': return card(id, `${(D.done || []).length} answers`);
      case 'b06': return card(id, `${(D.templates || []).length} panels`);
      case 'b08': return card(id, D.health?.brain ? `Advisor brain: ${D.health.brain}` : undefined);
      case 'b09': { const r = list('/orchestrator/requests', 'requests'); return card(id, r ? `${r.length} requests · ${r.filter((x) => x.status === 'running' || x.status === 'queued').length} on the road` : undefined); }
      case 'b10': { const b = list('/orchestrator/batches', 'batches'); return card(id, b ? `${b.length} batches · ${b.filter((x) => x.status === 'completed').length} finished` : undefined); }
      case 'b11': { const s = list('/services/overview', 'services'); return card(id, s ? `${s.length} services · ${s.filter((x) => x.available).length} ready` : undefined); }
      case 'b12': { const a = list('/published-apis', 'apis'); return card(id, a ? `${a.length} published APIs · ${a.filter((x) => x.status === 'active').length} accepting calls` : undefined); }
      case 'b13': { const pr = D.providers || []; const models = new Set(pr.flatMap((p) => p.availableModels || [])); return card(id, pr.length ? `${models.size} models on ${pr.length} model servers` : undefined); }
      case 'b17': return card(id);
      case 'b18': { const pr = (D.providers || []).filter((p) => p.enabled !== false); return card(id, pr.length ? `${pr.filter((p) => p.status === 'online').length} of ${pr.length} model servers online` : undefined); }
      case 'b20': { const au = raw['/auth/status'] || {}; return card(id, `Version ${D.health?.version || '—'} · ${au.authRequired ? (au.authenticated ? 'signed in' : 'sign-in required') : 'open on this machine'}`); }
      default: return card(id);
    }
  }
  updLabels() {
    const v = this.tmpV, W = this.renderer.domElement.clientWidth, H = this.renderer.domElement.clientHeight;
    const proj = (x, y, z) => { v.set(x, y, z).project(this.camera); return v.z < 1 && Math.abs(v.x) < 1.2 && Math.abs(v.y) < 1.2 ? [(v.x + 1) / 2 * W, (1 - v.y) / 2 * H] : null; };
    this.heroes.forEach((h) => {
      const p = proj(h.x, this.top + this.HH * 1.18, h.z); if (!p) { h.el.style.display = 'none'; return; }
      h.el.style.display = 'flex'; h.el.style.left = p[0] + 'px'; h.el.style.top = p[1] + 'px';
      // Hero bar = the agent's own sign-off score this replay; hidden when there is none.
      if (h.score == null) h.bar.style.display = 'none'; else { h.bar.style.display = 'block'; h.fill.style.width = Math.max(0, Math.min(100, h.score)) + '%'; }
    });
    // Zoomed out, building plates shrink a little (quarter plates stay full size) so the realm view stays readable.
    const k = Math.max(0.68, Math.min(1, (this.S * 30) / Math.max(1e-3, this.cam.dist)));
    this.plates.forEach((t) => {
      const p = this.legend && proj(t.x, t.y, t.z); if (!p) { t.el.style.display = 'none'; return; }
      t.el.style.display = 'flex'; t.el.style.left = p[0] + 'px'; t.el.style.top = p[1] + 'px';
      const tf = t.district ? 'translate(-50%,-100%)' : `translate(-50%,-100%) scale(${k.toFixed(2)})`; if (t.el.style.transform !== tf) t.el.style.transform = tf;
    });
  }

  // ── public API ──
  pause(on) { if (!this.q) return; this.q.paused = !!on; this.emitQuest(); }
  setSpeed(x) { if (!this.q) return; this.q.speed = x === 2 ? 2 : 1; this.emitQuest(); }
  next() {
    const q = this.q; if (!q) return;
    if (q.phase === 'turn' && q.cur) { if (q.cur.sub === 'talk') q.t = 999; else q.cur.skip = true; }
    else if (q.phase === 'roundPause' || q.phase === 'ready') q.t = 999;
    else if (q.phase === 'verdict') q.vt = 999;
  }
  resume() {
    const q = this.q; if (!q || q.phase !== 'needs') return;
    if (q.needClar) q.done[q.needClar.id] = true; q.needClar = null;
    this.heroes.forEach((h) => { h.bang.style.display = 'none'; });
    this.cb.onNeeds(null); this.narrate('The party carries on.'); q.phase = 'roundPause'; q.t = 999;
  }
  dispose() {
    if (!this.alive) return; this.alive = false; this.ready = false;
    cancelAnimationFrame(this.raf); this.listeners.forEach((f) => f()); this.listeners = []; this.ro?.disconnect();
    this.audio.dispose();
    const mats = new Set(), geos = new Set(), texs = new Set();
    this.scene?.traverse((o) => {
      if (o.geometry) geos.add(o.geometry);
      const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      ms.forEach((m) => { mats.add(m); for (const k in m) { const v = m[k]; if (v && v.isTexture) texs.add(v); } });
      if (o.isInstancedMesh) o.dispose?.();
    });
    geos.forEach((g) => g.dispose()); mats.forEach((m) => m.dispose()); texs.forEach((t) => t.dispose());
    this.heroes.forEach((h) => h.mixer.stopAllAction());
    if (this.renderer) { this.renderer.dispose(); try { this.renderer.forceContextLoss(); } catch { /* ignore */ } this.renderer.domElement.remove(); this.renderer = null; }
    this.domEls.forEach((e) => e.remove()); this.domEls = []; this.plates = []; this.heroes = []; this.picks = []; this.cache = {}; this.scene = null;
  }
}

/** Create the 3D Citadel. Resolves once the world is built (onReady) or failed (onError); the engine is always safe to call. */
export async function createEngine3D(stage, labels, cb, opts) {
  const w = new World(stage, labels, cb, opts);
  try { await w.init(); } catch (e) { console.error('[citadel3d]', e); w.cb.onError('The realm failed to load: ' + (e && e.message ? e.message : String(e))); }
  const guard = (fn) => (...a) => { if (w.alive) return fn(...a); };
  return {
    setData: guard((D) => w.setData(D)),
    setView: guard((v) => w.setView(v)),
    setSound: guard((on) => w.audio.setOn(on)),
    setLegend: guard((on) => { w.legend = !!on; }),
    replay: guard((d, note) => { w.startReplay(d, note).catch((e) => console.warn('[citadel3d] replay', e)); }),
    pause: guard((on) => w.pause(on)),
    setSpeed: guard((x) => w.setSpeed(x)),
    next: guard(() => w.next()),
    end: guard(() => { if (w.q || w.loadingReplay) w.endQuest(); }),
    resume: guard(() => w.resume()),
    focus: guard((t) => w.focus(t)),
    unlockAudio: guard(() => w.audio.ensure()),
    dispose: () => w.dispose(),
  };
}
