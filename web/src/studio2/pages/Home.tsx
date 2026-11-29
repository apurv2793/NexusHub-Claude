import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { api, type Calendar, type Health, type LiveMetrics, type ServiceOverview, type Today, type TodayMachine, type TodayNeed } from '@/lib/api';
import { NotBuilt, Top } from '../frame';
import { homeApi, type CloudUsage, type QwenUsage, type TsNode } from '../api/home';
import '../mockup-css/home-final.css';
import './home.css';
import { PRODUCT_LIST, productOf } from '../../../../shared/products.ts';

// Home (spec: Home FINAL 18 Nov; mockup docs/superpowers/specs/mockups/home-final.html). Same markup, classes and
// behaviour as the mockup: status ticker, "N need you" table, Living Core with self-placing labels, day dial D2,
// R1 Ops column. Every number comes from the server; anything not measured reads "—".

const DAY = 86_400_000, UAE = 4 * 3600_000, FLOOR = 24;
/** Owner rule: 419c quiet hours, UAE (same as server/routes/machines.ts QUIET). */
const QUIET: Array<[number, number]> = [[4.5, 7.75], [18 + 10 / 60, 18.75]];
const COL = { done: '#00fff0', running: '#5affc0', failed: '#ff4d6d', needs: '#ff3df2', future: '#b69bff', quiet: '#3d4b58' };
const WORD = { done: 'done', running: 'running', failed: 'failed', needs: 'needs you', future: 'coming up', quiet: 'quiet hours' };
type St = keyof typeof COL;
const TOOL = { claude: '#ff9a5a', ali: '#ffd15a', gem: '#6fb6ff', kimi: '#3fe0d0', mac: '#9be7ff', c419: '#5affc0', grey: '#3d4b58' };
const PRODUCTS: Array<[string, RegExp, string]> = [['Manifold', /^manifold\./, '#5affc0'], ['Ashbound', /^ashbound\./, '#ffb35a'], ['CineForge', /^nexushub\.(content_video|screenplay)/, '#ff3df2'], ['Greyspace', /^greyspace\./, '#6fb6ff'], ['SIDESHOW', /^sideshow\./, '#b69bff']];
/** The five built in, then the ones made in NexusHub (step 10). */
const allProducts = (): Array<[string, RegExp, string]> => [...PRODUCTS, ...PRODUCT_LIST.filter((p) => p.custom).map((p): [string, RegExp, string] => [p.name, p.match, p.color])];
const prod = (id?: string | null): [string, string] => { const p = allProducts().find(([, re]) => !!id && re.test(id)); return p ? [p[0], p[2]] : ['NexusHub', '#00fff0']; };
const MAC = ['ollama-macbook', 'lmstudio-macbook'], E419 = 'ollama-419c';
const who = (provider?: string | null) => (provider === E419 ? '419c' : provider && MAC.includes(provider) ? 'Mac' : provider ?? '—');

const uaeDay = (ms: number) => Math.floor((ms + UAE) / DAY);
const dayStart = (n: number) => n * DAY - UAE;
const pad = (n: number) => String(n).padStart(2, '0');
const hm = (h: number) => { const t = Math.round(h * 60); return `${pad(Math.floor(t / 60) % 24)}:${pad(t % 60)}`; };
const ago = (ms: number) => (ms < 3600_000 ? `${Math.max(1, Math.round(ms / 60_000))}m` : ms < 2 * DAY ? `${Math.round(ms / 3600_000)}h` : `${Math.round(ms / DAY)}d`);
const dayLabel = (n: number) => new Date(n * DAY).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const clock = (ms: number) => `${new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Dubai' }).format(ms)} · ${hm(((ms + UAE) % DAY) / 3600_000)} UAE`;
const k = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : String(n));
/** "Ornith 1.5 35B (MoE)" → "Ornith 1.5 · 35B" */
const nice = (label: string) => { const s = label.replace(/\s*\(.*\)\s*/, '').replace(/^.*\//, ''); const m = /^(.*\S)\s+(\d+(?:\.\d+)?B)$/i.exec(s); return m ? `${m[1]} · ${m[2]}` : s; };
const WD = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const isoWeek = (n: number) => { const d = new Date(n * DAY); d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + 3); const y = Date.UTC(d.getUTCFullYear(), 0, 4); return 1 + Math.round((d.getTime() - y) / DAY / 7 - 3 / 7 + ((new Date(y).getUTCDay() + 6) % 7) / 7); };

type Data = { at: number; today: Today | null; live: LiveMetrics | null; cal: Calendar | null; health: Health | null; cloud: CloudUsage | null; qwen: QwenUsage | null; ts: TsNode[] | null; svc: ServiceOverview[] | null; err: string };

// ---------- needs you: each row is backed by a record from /api/v1/today; actions without a backend say so
// `to` is a Studio page; `href` loads a page outside Studio v2 (the classic Studio answers a run's questions).
type Action = { label: string; seen?: ['exam' | 'debate', string]; to?: string; href?: string; nb?: string };
/** The product page whose SERVICE KEYS module mints a key for this service (it opens the mint panel). */
const keysTo = (serviceId: string) => `/products/${productOf(prod(serviceId)[0])?.id ?? ''}?keys=${encodeURIComponent(serviceId)}`.replace('/?', '?');
type NeedRow = { key: string; what: string; short: string; sub: string; from: [string, string]; at: string | null; acts: Action[]; stops: boolean; area: string };
function needRow(n: TodayNeed): NeedRow {
  const base = { key: n.key, at: n.at, stops: n.stops, area: n.area };
  switch (n.kind) {
    case 'feed': return { ...base, what: n.title, short: n.title.split(' · ')[0], sub: n.why, from: ['NexusHub', '#00fff0'], acts: [{ label: 'Open ↗', to: n.link }] };
    case 'exam_stopped': return { ...base, what: `Exam ${n.status}: ${n.examTitle}`, short: `exam ${n.status}`, sub: `${n.modelLabel ?? '—'} · ${n.done}/${n.total} cases${n.error ? ` · ${n.error}` : ''}`, from: prod(n.useCase), acts: [{ label: 'Seen', seen: ['exam', n.runId] }, { label: 'Models ↗', to: '/models' }] };
    case 'failed_debate': return { ...base, what: `Run failed: ${n.title}`, short: 'run failed', sub: n.error ?? 'no error message kept', from: ['NexusHub', '#00fff0'], acts: [{ label: 'Seen', seen: ['debate', n.workflowId] }] };
    case 'debate_question': return { ...base, what: `Answer ${n.questions} question${n.questions === 1 ? '' : 's'}: ${n.title}`, short: 'answer questions', sub: 'the run waits for you', from: ['NexusHub', '#00fff0'], acts: [{ label: 'Answer ↗', href: `/classic/runs/${encodeURIComponent(n.workflowId)}` }] };
    case 'candidate_ready': return { ...base, what: `Decide on ${n.modelLabel}`, short: `decide on ${n.modelLabel.replace(/\s*\(.*\)/, '')}`, sub: `candidate · ${n.exams} exams done`, from: ['NexusHub', '#00fff0'], acts: [{ label: 'Decide ↗', to: '/models' }] };
    case 'provider_off': return { ...base, what: `${n.name} is switched off`, short: `${n.name.replace(/\s*[(·—].*/, '')} off`, sub: n.hasKey ? 'key file present' : 'no key file', from: ['NexusHub', '#00fff0'], acts: [{ label: 'Models ↗', to: '/models' }] };
    case 'missing_key': return { ...base, what: `${n.label}: no caller key yet`, short: 'no caller key', sub: 'live, but nothing can call it', from: prod(n.serviceId), acts: [{ label: 'Make key ↗', to: keysTo(n.serviceId) }] };
  }
}

// ---------- running work (the machines' work lists, once each)
type Run = { id: string; who: string; color: string; title: string; provider: string | null; model: string | null; ref?: string; startedAt: string | null; progress?: { done: number; total: number }; waiting: boolean };
function runsOf(t: Today | null): Run[] {
  const out = new Map<string, Run>();
  const add = (m: TodayMachine | null, w: Today['elsewhere'][number]) => {
    if (out.has(w.id)) return;
    const claude = w.ref === 'claude.assist', p = m?.providerId ?? null;
    out.set(w.id, { id: w.id, who: claude ? 'Claude' : m ? who(p) : 'elsewhere', color: claude ? TOOL.claude : p === E419 ? TOOL.c419 : p ? TOOL.mac : TOOL.gem, title: w.title, provider: p, model: w.model ?? null, ref: w.ref, startedAt: w.startedAt ?? null, progress: w.progress, waiting: !!w.waiting });
  };
  for (const m of t?.machines ?? []) for (const w of m.work) add(m, w);
  for (const w of t?.elsewhere ?? []) add(null, w);
  return [...out.values()];
}

// ---------- day dial items: [start h, end h] in that UAE day
type It = { s: number; e: number; st: St; pl: boolean; name: string; who: string; res: string };
function dayItems(d: Data, n: number, needs: NeedRow[], runs: Run[]): It[] {
  const now = d.at, t0 = dayStart(n), out: It[] = [];
  const st = (a: number, b: number): St => (b <= now ? 'done' : a > now ? 'future' : 'running');
  const span = (a: number, b: number, s: St, pl: boolean, name: string, w: string, res = '') => {
    if (b < t0 || a >= t0 + DAY || Number.isNaN(a)) return;
    out.push({ s: Math.max(0, (a - t0) / 3600_000), e: Math.min(24, (b - t0) / 3600_000), st: s, pl, name, who: w, res });
  };
  for (const [a, b] of QUIET) span(t0 + a * 3600_000, t0 + b * 3600_000, 'quiet', true, 'Manifold quiet hours', '419c', 'no heavy work');
  for (const b of d.cal?.bookings ?? []) { const a = Date.parse(b.start), e = Date.parse(b.end); span(a, e, st(a, e), true, b.what, who(b.provider), b.effect ?? ''); }
  for (const r of d.cal?.recurring ?? []) {
    const m = /^(\w+day) (\d\d):(\d\d)(?:, (even|odd) ISO weeks)?/.exec(r.when);
    if (!m || WD.indexOf(m[1]) !== new Date(n * DAY).getUTCDay() || (m[4] && (isoWeek(n) % 2 === 0) !== (m[4] === 'even'))) continue;
    const a = t0 + (+m[2] + +m[3] / 60) * 3600_000, e = a + (r.approxHours ?? 0.25) * 3600_000;
    span(a, e, st(a, e), true, r.what, who(r.provider), r.effect ?? '');
  }
  if (n <= uaeDay(now)) { // what happened (tomorrow shows planned items only)
    const failedNeeds = new Set((d.today?.needsYou ?? []).flatMap((x) => (x.kind === 'failed_debate' ? [x.workflowId] : [])));
    for (const r of d.today?.recent ?? []) {
      const a = Date.parse(r.at);
      if (r.kind === 'exam') span(a, a, 'done', false, `Exam: ${r.examTitle}`, r.modelLabel ?? r.targetLabel, `${r.metric} ${r.value ?? '—'}${r.errors ? ` · ${r.errors} errors` : ''}`);
      if (r.kind === 'debate' && !failedNeeds.has(r.workflowId)) span(a, a, r.status === 'failed' ? 'failed' : 'done', false, r.title, r.viaService ? 'Think Tank' : 'Debate', r.verdict ?? r.status);
      if (r.kind === 'service_failures') span(a, a, 'failed', false, `${r.label}: ${r.failed} of ${r.calls} calls failed`, r.label, Object.entries(r.byOutcome).map(([o, c]) => `${o} ${c}`).join(' · '));
    }
    for (const x of needs) if (x.at) { const a = Date.parse(x.at); span(a, a, 'needs', false, x.what, x.from[0], 'waiting for you'); }
    for (const r of runs) if (!r.waiting) { const a = r.startedAt ? Date.parse(r.startedAt) : now; span(a, now, 'running', false, r.title, r.who, r.progress ? `${r.progress.done}/${r.progress.total}` : ''); }
    if (d.live?.backup.at) { const a = Date.parse(d.live.backup.at); span(a, a, 'done', true, 'Backup', 'NexusHub', d.live.backup.line ?? ''); }
  }
  return out.sort((x, y) => x.s - y.s);
}
const pt = (c: number, r: number, h: number) => { const a = ((h % 12) / 12) * 2 * Math.PI - Math.PI / 2; return [c + r * Math.cos(a), c + r * Math.sin(a)]; };
const arcD = (c: number, r: number, h1: number, h2: number) => { const [x1, y1] = pt(c, r, h1), [x2, y2] = pt(c, r, h2); return `M${x1.toFixed(2)} ${y1.toFixed(2)} A${r} ${r} 0 ${h2 - h1 > 6 ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`; };
const when = (it: It) => (it.e - it.s < 0.02 ? hm(it.s) : `${hm(it.s)}–${hm(it.e)}`);

// ---------- Living Core branches (S3 status code)
type BSt = 'run' | 'idle' | 'wait' | 'off' | 'fail' | 'needs';
const BCLS: Record<BSt, string> = { run: 'on', idle: 'idle', wait: 'wait', off: 'off', fail: 'err', needs: 'on' };
const ICON: Record<BSt, string> = { run: '▶', idle: '‖', wait: '⧗', off: '○', fail: '✕', needs: '!' };
const BWORD: Record<BSt, string> = { run: 'running', idle: 'idle', wait: 'waiting', off: 'off', fail: 'failed', needs: 'needs you' };
type Branch = { k: string; d: string; st: BSt; color: string; tipAt: [number, number] | null; anchor: [number, number, number]; big: boolean; a: string; b: string; tip: string; to: string; spark?: 'in' | 'out' };
const hexPts = (x: number, y: number) => `${x},${y - 14} ${x + 12},${y - 7} ${x + 12},${y + 7} ${x},${y + 14} ${x - 12},${y + 7} ${x - 12},${y - 7}`;
const NODE: Record<'mac' | 'c419', [number, number]> = { mac: [190, 465], c419: [530, 465] };
const SLOTS: Record<'mac' | 'c419', Array<[number, number]>> = { mac: [[100, 580], [225, 595], [290, 548], [40, 515]], c419: [[450, 595], [560, 605], [655, 560], [680, 480]] };
const sub = ([nx, ny]: [number, number], [tx, ty]: [number, number]) => `M${nx} ${ny} C ${(nx + (tx - nx) * 0.3).toFixed(0)} ${(ny + (ty - ny) * 0.4).toFixed(0)}, ${(nx + (tx - nx) * 0.65).toFixed(0)} ${(ny + (ty - ny) * 0.75).toFixed(0)}, ${tx} ${ty}`;

/** The mockup's label placement: each label tries 32 spots around its anchor (4 distances × 8 directions, outward
 *  first) and takes the first that touches no branch, icon, the nucleus or another label. Measured after the fonts. */
type Lab = { k: string; ax: number; ay: number; r: number; big: boolean; a: string; b: string };
const NS = 'http://www.w3.org/2000/svg';
function placeLabels(svg: SVGSVGElement, g: SVGGElement, labs: Lab[]) {
  g.replaceChildren();
  const pts: Array<[number, number]> = [];
  svg.querySelectorAll<SVGPathElement>('path.b').forEach((p) => { const L = p.getTotalLength(); for (let s = 0; s <= L; s += 4) { const q = p.getPointAtLength(s); pts.push([q.x, q.y]); } });
  const boxes = labs.map(({ ax, ay, r }) => [ax - r - 2, ay - r - 2, ax + r + 2, ay + r + 2]);
  boxes.push([280, 250, 440, 410], [30, 310, 260, 356]); // nucleus, hemisphere captions
  const hit = (b: number[], o: number[]) => !(b[2] < o[0] || b[0] > o[2] || b[3] < o[1] || b[1] > o[3]);
  const inBox = (b: number[]) => pts.filter(([x, y]) => x > b[0] && x < b[2] && y > b[1] && y < b[3]).length;
  const placed: number[][] = [], PAD = 3;
  for (const L of labs) {
    const grp = document.createElementNS(NS, 'g'); g.appendChild(grp);
    const halo = 'paint-order:stroke;stroke:#04101a;stroke-width:4px;stroke-linejoin:round';
    const t1 = document.createElementNS(NS, 'text'), t2 = document.createElementNS(NS, 'text');
    t1.setAttribute('class', L.big ? 'cl' : 'cs'); t1.setAttribute('style', (L.big ? '' : 'fill:#dffcff;font-size:10.5px;') + halo); t1.textContent = L.a;
    t2.setAttribute('class', 'cs'); t2.setAttribute('style', halo); t2.textContent = L.b;
    grp.append(t1, t2);
    const w = Math.max(t1.getComputedTextLength(), t2.getComputedTextLength()), lh1 = L.big ? 12 : 11, lh2 = 11, h = lh1 + lh2 + 2;
    const ox = L.ax - 360, oy = L.ay - 330, n = Math.hypot(ox, oy) || 1, gap = L.r + 8;
    const cands: Array<{ box: number[]; x0: number; y0: number; score: number }> = [];
    [1, 1.9, 2.9, 4].forEach((m, mi) => [[1, 0], [-1, 0], [0, -1], [0, 1], [1, -1], [1, 1], [-1, -1], [-1, 1]].forEach(([dx, dy]) => {
      const G = gap * m, x0 = dx > 0 ? L.ax + G : dx < 0 ? L.ax - G - w : L.ax - w / 2, y0 = dy < 0 ? L.ay - G - h : dy > 0 ? L.ay + G : L.ay - h / 2;
      cands.push({ box: [x0 - PAD, y0 - PAD, x0 + w + PAD, y0 + h + PAD], x0, y0, score: mi * 10 - (dx * ox / n + dy * oy / n) / Math.hypot(dx, dy) });
    }));
    cands.sort((p, q) => p.score - q.score);
    const ok = (c: (typeof cands)[number]) => c.box[0] >= 0 && c.box[1] >= 18 && c.box[2] <= 720 && c.box[3] <= 660 && !boxes.some((o) => hit(c.box, o)) && !placed.some((o) => hit(c.box, o)) && !inBox(c.box);
    const best = cands.find(ok) ?? cands.map((c) => ({ c, n: inBox(c.box) + placed.filter((o) => hit(c.box, o)).length * 50 + boxes.filter((o) => hit(c.box, o)).length * 100 + (c.box[0] < 0 || c.box[2] > 720 || c.box[3] > 660 ? 999 : 0) })).sort((p, q) => p.n - q.n)[0].c;
    t1.setAttribute('x', String(best.x0)); t1.setAttribute('y', String(best.y0 + lh1 - 2)); t2.setAttribute('x', String(best.x0)); t2.setAttribute('y', String(best.y0 + lh1 + lh2));
    placed.push(best.box);
  }
}

export function Home() {
  const nav = useNavigate();
  const [d, setD] = useState<Data>(() => ({ at: Date.now(), today: null, live: null, cal: null, health: null, cloud: null, qwen: null, ts: null, svc: null, err: '' }));
  const load = useCallback(async () => {
    const r = await Promise.allSettled([api.today(), api.liveMetrics(), api.calendar(), api.health(), homeApi.cloudUsage(), homeApi.qwenToday(), homeApi.tsNodes(), api.servicesOverview()]);
    const v = <T,>(x: PromiseSettledResult<T>, prev: T) => (x.status === 'fulfilled' ? x.value : prev);
    setD((p) => ({
      at: Date.now(), today: v(r[0], p.today), live: v(r[1], p.live), cal: v(r[2], p.cal), health: v(r[3], p.health), cloud: v(r[4], p.cloud), qwen: v(r[5], p.qwen),
      ts: r[6].status === 'fulfilled' ? r[6].value.nodes : p.ts, svc: r[7].status === 'fulfilled' ? r[7].value.services : p.svc,
      err: r.some((x) => x.status === 'rejected') ? 'Some data could not be read; what is shown may be out of date.' : '',
    }));
  }, []);
  useEffect(() => { const first = setTimeout(load, 0), t = setInterval(load, 15_000); return () => { clearTimeout(first); clearInterval(t); }; }, [load]);

  const [di, setDi] = useState(1); // 0 yesterday · 1 today · 2 tomorrow
  const [filter, setFilter] = useState<St | null>(null);
  const [hl, setHl] = useState<number | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number; body: ReactNode } | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [chip, setChip] = useState('all'); // phase 10 (HM-3): Inbox chips, default All
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [toast, setToast] = useState('');
  const flash = (t: string) => { setToast(t); setTimeout(() => setToast(''), 2600); };
  const dialRef = useRef<SVGSVGElement>(null), listRef = useRef<HTMLDivElement>(null), coreRef = useRef<SVGSVGElement>(null), labRef = useRef<SVGGElement>(null);

  useEffect(() => { // wheel on the dial moves through the days (not passive: the page must not scroll)
    const el = dialRef.current; if (!el) return;
    const w = (e: WheelEvent) => { e.preventDefault(); setDi((x) => Math.max(0, Math.min(2, x + (e.deltaY > 0 ? 1 : -1)))); };
    el.addEventListener('wheel', w, { passive: false });
    return () => el.removeEventListener('wheel', w);
  }, []);
  useEffect(() => { // I opens the Inbox, Esc closes it
    const kd = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName)) return;
      if (e.key === 'i' || e.key === 'I') setDrawer((o) => !o);
      if (e.key === 'Escape') setDrawer(false);
    };
    addEventListener('keydown', kd);
    return () => removeEventListener('keydown', kd);
  }, []);

  const { today, live, health, cloud, qwen, ts, svc, at } = d;
  const needs = (today?.needsYou ?? []).map(needRow);
  // Phase 10 (HM-3): the Inbox's chips and its two groups. Settings items show under All only.
  const CHIPS: Array<[string, string]> = [['all', 'All'], ['chats', 'Chats'], ['projects', 'Projects'], ['models', 'Models']];
  const inChip = (r: NeedRow) => chip === 'all' || r.area === chip;
  const runs = runsOf(today);
  const running = runs.filter((r) => !r.waiting);
  const byService = (re: RegExp) => (live?.day.byService ?? []).filter((s) => re.test(s.key));
  const calls = (re: RegExp) => (live ? byService(re).reduce((n, s) => n + s.calls, 0) : null);
  const fails = (re: RegExp) => (live ? byService(re).reduce((n, s) => n + Object.values(s.failures).reduce((a, b) => a + b, 0), 0) : null);
  const elapsed = (r: Run) => (r.startedAt ? ago(at - Date.parse(r.startedAt)) : '—');
  const oldest = needs.filter((n) => n.at).map((n) => Date.parse(n.at!)).sort((a, b) => a - b)[0];

  // machines and memory (free = total minus loaded models' sizes, as on Machines; null when a size isn't reported)
  const mach = (ids: string[]) => (today?.machines ?? []).filter((m) => ids.includes(m.providerId));
  const loaded = (ids: string[]) => mach(ids).flatMap((m) => (m.loaded ?? []).map((l) => ({ ...l, provider: m.providerId })));
  const total = (ids: string[]) => mach(ids)[0]?.memoryGb ?? null;
  const free = (ids: string[]) => { const t = total(ids), l = loaded(ids); return t === null || !mach(ids).length || l.some((x) => x.gb == null) || mach(ids).some((m) => m.loaded === null) ? null : t - l.reduce((n, x) => n + (x.gb ?? 0), 0); };
  const online = (ids: string[]) => (today ? mach(ids).some((m) => m.state === 'online' || m.state === 'struggling') : null);
  const machSt = (ids: string[]): BSt => { const m = mach(ids); if (!m.length) return 'off'; if (running.some((r) => r.provider && ids.includes(r.provider))) return 'run'; if (m.some((x) => x.state === 'online')) return 'idle'; if (m.some((x) => x.state === 'struggling')) return 'wait'; return m.some((x) => x.state === 'down') ? 'fail' : 'off'; };

  // ---------- branches
  const claudeCalls = calls(/^claude\.assist$/), claudeRun = running.find((r) => r.ref === 'claude.assist');
  const localOnly = health?.localOnly ?? today?.localOnly ?? null;
  // Phase 10 (HM-2): a tool whose turn waits for the owner pulses, and its line says so.
  const waits = (key: string) => (today?.needsYou ?? []).some((n) => n.kind === 'feed' && n.tool === key);
  const W8 = '⏎ waiting for you';
  const cloudB: Branch[] = [
    { k: 'claude', d: 'M360 330 C 320 250, 220 190, 120 110', st: claudeRun ? 'run' : waits('cloud:claude') ? 'needs' : 'idle', color: TOOL.claude, tipAt: [120, 110], anchor: [120, 110, 14], big: true, a: 'CLAUDE', b: claudeRun ? `running · ${elapsed(claudeRun)}` : waits('cloud:claude') ? W8 : `idle · ${claudeCalls ?? '—'} today`, tip: `Claude Code (subscription) · hand-offs through NexusHub today: ${claudeCalls ?? '—'} · plan window not measured`, to: '/models' },
    { k: 'kimi', d: 'M360 330 C 345 240, 300 160, 280 70', st: 'off', color: TOOL.grey, tipAt: [280, 70], anchor: [280, 70, 14], big: true, a: 'KIMI', b: localOnly ? 'off · local-only' : 'off', tip: localOnly ? 'switched off by you: NexusHub runs local-only' : 'not used by NexusHub now', to: '/models' },
    { k: 'gemini', d: 'M360 330 C 375 240, 420 160, 440 70', st: waits('cloud:gemini') ? 'needs' : 'idle', color: TOOL.gem, tipAt: [440, 70], anchor: [440, 70, 14], big: true, a: 'ANTIGRAVITY', b: waits('cloud:gemini') ? W8 : 'you drive · usage —', tip: 'Antigravity (Gemini, Claude, GPT-OSS): you drive it in its terminal; its usage cannot be measured', to: '/models' },
    { k: 'alibaba', d: 'M360 330 C 400 250, 500 190, 600 110', st: waits('cloud:alibaba') ? 'needs' : qwen?.found ? 'idle' : 'off', color: qwen?.found ? TOOL.ali : TOOL.grey, tipAt: [600, 110], anchor: [600, 110, 14], big: true, a: 'QWEN · ALIBABA', b: waits('cloud:alibaba') ? W8 : !qwen ? '—' : qwen.found ? `idle · ${qwen.totals.requests} asks today` : 'not set up', tip: qwen?.found ? `${qwen.plan ?? 'Token Plan'} · paste only · ${qwen.totals.requests} asks today (credits per ask vary)` : 'Qwen Code usage not found on this Mac', to: '/models' },
  ];
  const localB: Branch[] = [];
  for (const [key, ids, color, name] of [['mac', MAC, TOOL.mac, 'MAC'], ['c419', [E419], TOOL.c419, '419c']] as const) {
    const st = machSt([...ids]), f = free([...ids]), l = loaded([...ids]), node = NODE[key];
    localB.push({ k: key, d: key === 'mac' ? 'M360 330 C 320 390, 250 430, 190 465' : 'M360 330 C 400 390, 470 430, 530 465', st, color: st === 'off' ? TOOL.grey : color, tipAt: null, anchor: [node[0], node[1], 6], big: true, a: name,
      b: `${l.length} loaded · ${f === null ? 'mem —' : `${f.toFixed(1)} GB free`}`, tip: `${mach([...ids]).map((m) => `${m.label}: ${m.state.replace('_', ' ')}`).join(' · ') || 'not in the fleet list'} · free = memory minus loaded models${f === null ? ' (a loaded model does not report its size)' : ''}`, to: '/machines', spark: st === 'run' ? 'out' : undefined });
    l.slice(0, 4).forEach((m, i) => {
      const r = runs.find((x) => x.provider === m.provider && x.model === m.model);
      const s: BSt = r ? (r.waiting ? 'wait' : 'run') : 'idle';
      localB.push({ k: `${key}-${m.model}`, d: sub(node, SLOTS[key][i]), st: s, color, tipAt: SLOTS[key][i], anchor: [...SLOTS[key][i], 14], big: false, a: nice(m.label ?? m.model),
        b: r ? `${BWORD[s]} · ${r.progress ? `${r.progress.done}/${r.progress.total}` : elapsed(r)}` : `idle · ${m.gb == null ? 'size —' : `${m.gb} GB`}`,
        tip: `${m.model} on ${who(m.provider)} · loaded${r ? ` · ${r.title}` : ''}`, to: '/models', spark: s === 'run' ? 'out' : undefined });
    });
  }
  for (const b of cloudB) if (b.st === 'run') b.spark = 'in';
  const branches = [...cloudB, ...localB];
  const labs: Lab[] = branches.map((b) => ({ k: b.k, ax: b.anchor[0], ay: b.anchor[1], r: b.anchor[2], big: b.big, a: b.a, b: b.b }));
  const labKey = JSON.stringify(labs);
  useLayoutEffect(() => {
    const svg = coreRef.current, g = labRef.current; if (!svg || !g) return;
    const L = JSON.parse(labKey) as Lab[], go = () => placeLabels(svg, g, L);
    go(); document.fonts?.ready.then(go); // re-measure once the real fonts are in
  }, [labKey]);

  const showTip = (e: { clientX: number; clientY: number }, body: ReactNode) => setTip({ x: Math.min(e.clientX + 16, innerWidth - 300), y: Math.min(e.clientY + 14, innerHeight - 160), body });
  const tipHead = (title: string, word: string, color: string) => <h5>{title}<span className="s" style={{ background: color }}>{word}</span></h5>;

  // ---------- dial
  const dayN = uaeDay(at) - 1 + di;
  const items = dayItems(d, dayN, needs, runs);
  const nowH = di === 1 ? ((at + UAE) % DAY) / 3600_000 : undefined;
  const actTip = (it: It) => <>{tipHead(it.name, WORD[it.st], COL[it.st])}<div className="k">when</div>{when(it)} · {it.pl ? 'planned' : 'unplanned'}<div className="k">who</div>{it.who}{it.res && <><div className="k">result</div>{it.res}</>}</>;
  const link = (i: number | null) => { setHl(i); if (i !== null) listRef.current?.querySelector(`.row[data-i="${i}"]`)?.scrollIntoView({ block: 'nearest' }); };
  const c = 200, R = { am: { p: 104, u: 90 }, pm: { p: 152, u: 138 } };
  const real = items.filter((x) => x.st !== 'quiet');

  // ---------- products today
  const products = allProducts().map(([name, re]) => {
    const n = needs.filter((x) => x.from[0] === name).length, f = fails(re), cl = calls(re), problem = (svc ?? []).find((s) => re.test(s.id) && s.problem)?.problem;
    const [col, text] = problem ? [COL.failed, '1 problem'] : f ? [COL.failed, `${f} failed today`] : n ? [COL.needs, `${n} need${n === 1 ? 's' : ''} you`] : cl ? [COL.running, `ok · ${cl} calls today`] : [COL.quiet, cl === null ? '—' : 'idle · no calls today'];
    return { name, col, text, full: problem ?? text };
  });

  // ---------- plan usage, health
  const localCalls = live ? live.day.total.calls - (claudeCalls ?? 0) : null;
  const capped = (cloud?.providers ?? []).filter((p) => p.dailyTokenCap);
  const n419 = ts?.find((x) => x.id === 'ts-419c');
  const f419 = free([E419]), t419 = total([E419]), fMac = free(MAC), tMac = total(MAC);
  const gate = { ok: live ? byService(/^manifold\./).reduce((n, s) => n + s.ok, 0) : null, failed: fails(/^manifold\./) };
  const backupAt = live?.backup.at ? hm(((Date.parse(live.backup.at) + UAE) % DAY) / 3600_000) : null;
  const chips: Array<[string, boolean | null]> = [
    ['Mac awake', online(MAC)], ['419c', online([E419]) === null ? null : !!online([E419]) && (f419 === null || f419 >= FLOOR)],
    ['tunnel', n419 ? n419.status === 'connected' : null], ['gate', gate.failed === null ? null : gate.failed === 0], [`backup ${backupAt ?? ''}`.trim(), backupAt ? true : null],
  ];
  const okN = chips.filter(([, v]) => v === true).length, badN = chips.filter(([, v]) => v === false).length;

  // ---------- needs-you actions
  const act = (a: Action, row: NeedRow, g?: string) => {
    if (a.nb) return <span key={a.label}><button className="btn ok" disabled>{a.label}</button><NotBuilt what={a.nb} /></span>;
    if (a.href) return <button key={a.label} className="btn ok" data-guide={g} onClick={(e) => { e.stopPropagation(); window.location.assign(a.href!); }}>{a.label}</button>;
    if (a.to) return <button key={a.label} className="btn ok" data-guide={g} onClick={(e) => { e.stopPropagation(); nav(a.to!); }}>{a.label}</button>;
    return <button key={a.label} className="btn no" data-guide={g} onClick={async (e) => {
      e.stopPropagation();
      try { await api.markSeen(a.seen![0], a.seen![1]); flash(`Seen: ${row.what}`); } catch (x) { flash(`Could not mark it seen: ${x instanceof Error ? x.message : x}`); }
      await load();
    }}>{a.label}</button>;
  };
  const firstSeen = needs.slice(0, 3).findIndex((r) => r.acts.some((a) => a.seen)), firstGo = needs.slice(0, 3).findIndex((r) => r.acts.some((a) => a.to));
  const nPicked = needs.filter((r) => picked[r.key]).length;

  // ---------- ticker
  const tk = (key: string, color: string, tag: string, bold: ReactNode, rest?: ReactNode, pulse = false) => (
    <span key={key} className="tk" style={{ color }}><span className={`lt${pulse ? ' p' : ''}`} /><span className="tg">{tag}</span><b style={{ color: '#dffcff' }}>{bold}</b>{rest}</span>);
  const upcoming = [0, 1].flatMap((o) => dayItems(d, uaeDay(at) + o, [], []).filter((x) => x.st === 'future').map((x) => `${hm(x.s)} ${x.name.replace(/\s*\(.*\)/, '')}`)).slice(0, 2);
  const done = (today?.recent ?? []).filter((r) => r.kind !== 'service_failures' && !(r.kind === 'debate' && r.status === 'failed')).slice(0, 3);
  const failed = [...(today?.recent ?? []).filter((r) => r.kind === 'service_failures' || (r.kind === 'debate' && r.status === 'failed')), ...(today?.needsYou ?? []).filter((n) => n.kind === 'failed_debate')].slice(0, 2);
  const tickerItems = [
    today && health && tk('o', badN ? COL.failed : COL.running, 'overall', badN ? `${badN} need${badN === 1 ? 's' : ''} a look` : 'All systems up', <span className="muted small">{okN}/{chips.length} health ok</span>),
    needs.length > 0 && tk('n', COL.needs, 'needs you', <span style={{ color: '#ff9ff5' }}>{needs.length} waiting</span>, oldest ? <span className="muted small">oldest {ago(at - oldest)}</span> : null, true),
    ...running.map((r) => tk(`r${r.id}`, r.color, 'running', `${r.who} · ${r.title}`, r.progress ? <><span className="pb"><i style={{ width: `${(r.progress.done / Math.max(1, r.progress.total)) * 100}%` }} /></span><span className="muted small">{r.progress.done}/{r.progress.total}</span></> : <span className="muted small">{elapsed(r)}</span>, true)),
    ...runs.filter((r) => r.waiting).map((r) => tk(`w${r.id}`, TOOL.ali, 'waiting', `${r.who} · ${r.title}`, <span className="muted small">queued</span>, true)),
    ...done.map((r) => tk(`d${r.key}`, COL.done, 'done', r.kind === 'exam' ? r.examTitle.replace(/\s*[—:(].*/, '') : r.kind === 'debate' ? r.title : '', <span className="muted small">{r.kind === 'exam' ? `${r.metric} ${r.value ?? '—'}` : r.kind === 'debate' ? (r.verdict ?? r.status) : ''}</span>)),
    ...failed.map((r) => tk(`f${r.key}`, COL.failed, 'failed', r.kind === 'service_failures' ? r.label : r.kind === 'exam' ? r.examTitle : r.title, <span className="muted small">{r.at ? hm(((Date.parse(r.at) + UAE) % DAY) / 3600_000) : ''}{r.kind === 'service_failures' ? ` · ${r.failed} of ${r.calls}` : ''}</span>)),
    upcoming.length > 0 && tk('x', COL.future, 'next', upcoming.join(' · ')),
  ].filter(Boolean);

  const needItem = (r: NeedRow, i: number) => (
    <div className="item" key={r.key}><span className="ell" title={r.what}>{r.from[0]} · {r.short}</span>
      <span style={{ display: 'flex', gap: 4, flexShrink: 0 }}>{r.acts.map((a) => act(a, r, i === firstSeen && a.seen ? 'n-seen' : i === firstGo && a.to ? 'n-go' : undefined))}</span></div>);
  const gauge = (key: string, name: string, t: number | null, f: number | null, color: string, floor: boolean) => {
    const P = (fr: number, r = 48) => [60 - r * Math.cos(Math.PI * fr), 70 - r * Math.sin(Math.PI * fr)].map((x) => x.toFixed(1)).join(' ');
    const used = t && f !== null ? Math.min(1, Math.max(0.001, (t - f) / t)) : null, low = f !== null && f < FLOOR;
    return (<div className="g" data-t={key} onMouseMove={(e) => showTip(e, <>{tipHead(`${name} memory`, f === null ? 'not measured' : low ? 'below the floor' : 'ok', f === null ? TOOL.grey : low ? COL.failed : color)}{f === null ? 'free memory is not measured yet (a loaded model does not report its size)' : `${f.toFixed(1)} GB free of ${t} (memory minus loaded models)`}{floor && ` · floor ${FLOOR} GB`}</>)} onMouseLeave={() => setTip(null)}>
      <svg viewBox="0 0 120 96"><path d="M12 70 A48 48 0 0 1 108 70" fill="none" stroke="rgba(0,255,240,.12)" strokeWidth="10" />
        {used !== null && <path d={`M12 70 A48 48 0 0 1 ${P(used)}`} fill="none" stroke={low ? 'var(--red)' : color} strokeWidth="10" />}
        {floor && t && <path d={`M${P((t - FLOOR) / t, 55)} L${P((t - FLOOR) / t, 41)}`} stroke="var(--mg)" strokeWidth="3" style={{ filter: 'drop-shadow(0 0 3px var(--mg))' }} />}
        <text x="60" y="60" textAnchor="middle" style={{ fontFamily: 'Unbounded', fontSize: 14, fill: '#e8fdff' }}>{f === null ? '—' : f.toFixed(1)}</text>
        <text x="60" y="92" textAnchor="middle" className="cs">{f === null ? 'not measured' : `GB free of ${t}`}</text></svg><div className="small">{name}</div></div>);
  };
  const usage = (key: string, dot: ReactNode, right: string, fill: number | null, color: string, extra?: ReactNode) => (
    <div className="item" style={{ display: 'block' }} key={key}><div style={{ display: 'flex', justifyContent: 'space-between' }}><span>{dot}</span><span className="muted small">{right}</span></div>
      <div className="bar">{fill !== null && <i style={{ width: `${Math.min(100, fill * 100)}%`, background: color }} />}{extra}</div></div>);
  const dot = (color: string) => <span className="dot" style={{ background: color }} />;

  return (
    <div className="m-home" style={{ display: 'contents' }}>
      <main className="main" style={{ gridRow: '-3 / -1', minWidth: 0 }}>
        <Top>
          <div className="ticker" data-guide="ticker" title="hover to pause"><div className="track">{[0, 1].map((n) => <div className="seq" key={n}>{tickerItems}</div>)}</div></div>
          <span className="sub">{clock(at)}</span>
          <div className="right"><div className="ny">
            <span className="kbd m" data-guide="inbox" onClick={() => setDrawer(true)}><b>{today ? needs.length : '—'}</b> need you ▾</span>
            <div className="pop"><div className="ph"><b>Needs you · {needs.length}</b><span className="muted small">select what to work on, or act right here</span></div>
              <table><thead><tr><th></th><th>What</th><th>From</th><th>Waiting</th><th>Action</th></tr></thead><tbody>
                {needs.map((r) => <tr key={r.key}><td><input type="checkbox" checked={!!picked[r.key]} onChange={(e) => setPicked((p) => ({ ...p, [r.key]: e.target.checked }))} /></td>
                  <td>{r.what}<div className="muted small">{r.sub}</div></td><td style={{ whiteSpace: 'nowrap' }}>{dot(r.from[1])}{r.from[0]}</td><td>{r.at ? ago(at - Date.parse(r.at)) : '—'}</td>
                  <td><span style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>{r.acts.map((a) => act(a, r))}</span></td></tr>)}
                {!needs.length && <tr><td /><td colSpan={4} className="muted">{today ? 'Nothing needs you right now.' : '—'}</td></tr>}
              </tbody></table>
              <div className="pf"><span className="muted small">↗ opens the page it belongs to · quick yes/no stays here</span><span><button className="btn ok" id="go" disabled>{nPicked ? `Work on ${nPicked} selected in Workspace →` : 'Select items to work on'}</button><NotBuilt what="Workspace hand-off" /></span></div></div>
          </div></div>
        </Top>

        <section className="col" id="leftCol">
          <div className="panel"><div className="lbl">Products today <span className="r">{products.length}</span></div>
            {products.map((p) => <div className="item" key={p.name} title={p.full}><span style={{ whiteSpace: 'nowrap' }}>{dot(p.col)}{p.name}</span><span className="muted small ell" style={{ minWidth: 0 }}>{p.text}</span></div>)}</div>
          <div className="panel" id="dialPanel" data-guide="dial">
            <div className="dhead"><span className="lbl" style={{ margin: 0 }}>Activity</span><span className="day">
              <button data-guide="day-prev" disabled={di === 0} onClick={() => setDi((x) => Math.max(0, x - 1))}>◀</button>
              <span>{dayLabel(dayN)} · {['yesterday', 'today', 'tomorrow'][di]}</span>
              <button data-guide="day-next" disabled={di === 2} onClick={() => setDi((x) => Math.min(2, x + 1))}>▶</button></span></div>
            <svg className="dial" viewBox="0 0 400 400" ref={dialRef}>
              {[R.am, R.pm].map((r) => <g key={r.p}><circle cx={c} cy={c} r={r.p} fill="none" stroke="rgba(0,255,240,.10)" strokeWidth={12} /><circle cx={c} cy={c} r={r.u} fill="none" stroke="rgba(0,255,240,.06)" strokeWidth={6} /></g>)}
              {Array.from({ length: 12 }, (_, i) => { const big = i % 3 === 0, [x1, y1] = pt(c, 166, i), [x2, y2] = pt(c, big ? 176 : 171, i), [tx, ty] = pt(c, 188, i), [ix, iy] = pt(c, 72, i);
                return <g key={i}><line x1={x1} y1={y1} x2={x2} y2={y2} stroke="rgba(0,255,240,.5)" strokeWidth={big ? 2 : 1} />
                  {big && <><text x={tx} y={ty + 4} textAnchor="middle" className="cs" style={{ fontSize: 12 }}>{pad(i + 12)}</text><text x={ix} y={iy + 4} textAnchor="middle" className="cs" style={{ fontSize: 11, opacity: 0.8 }}>{pad(i)}</text></>}</g>; })}
              {([['PM', 145, '#ff7af5'], ['AM', 97, '#00fff0']] as const).map(([t, r, col]) => { const [x, y] = pt(c, r, 11.5); return <text key={t} x={x} y={y + 4} textAnchor="middle" style={{ fontFamily: 'Chakra Petch', fontSize: 12, fontWeight: 600, letterSpacing: '.14em', fill: col }}>{t}</text>; })}
              {items.map((it, i) => { const am = it.s < 12, r = am ? R.am : R.pm, from = am ? 0 : 12, quiet = it.st === 'quiet';
                return <path key={i} d={arcD(c, it.pl ? r.p : r.u, it.s - from, Math.max(Math.min(it.e, from + 12) - from, it.s - from + 0.15))} fill="none" stroke={COL[it.st]} strokeWidth={quiet ? (it.pl ? 5 : 3) : it.pl ? 12 : 6}
                  strokeOpacity={it.st === 'future' ? 0.45 : undefined} strokeDasharray={quiet ? '2 3' : undefined} style={{ color: COL[it.st] }}
                  className={`arc${it.st === 'running' || it.st === 'needs' ? ' pulse' : ''}${filter && it.st !== filter ? ' dim' : ''}${hl === i ? ' hl' : ''}`}
                  onMouseMove={(e) => { showTip(e, actTip(it)); if (hl !== i) link(i); }} onMouseLeave={() => { setTip(null); setHl(null); }} />; })}
              {nowH !== undefined && (() => { // the hand is an arrow that reaches the ring of the current half (owner, 20 Nov): AM = inner, PM = outer
                const h = nowH % 12, am = nowH < 12, tipR = (am ? R.am.p : R.pm.p) + 6, col = am ? '#00fff0' : '#ff7af5';
                const [tx, ty] = pt(c, tipR, h), [bx, by] = pt(c, tipR - 16, h), [sx, sy] = pt(c, 34, h);
                const ux = (tx - bx) / 16, uy = (ty - by) / 16; // unit vector along the hand
                return <g style={{ filter: `drop-shadow(0 0 5px ${col})` }} pointerEvents="none">
                  <line x1={sx} y1={sy} x2={bx} y2={by} stroke="#fff" strokeWidth={2.5} strokeLinecap="round" />
                  <path d={`M${tx} ${ty} L${bx - uy * 7} ${by + ux * 7} L${bx + uy * 7} ${by - ux * 7} Z`} fill={col} stroke="#fff" strokeWidth={1} /></g>; })()}
              <circle cx={c} cy={c} r={34} fill="rgba(0,255,240,.08)" stroke="rgba(0,255,240,.4)" />
              <text x={c} y={c + 2} textAnchor="middle" style={{ fontFamily: 'Unbounded', fontSize: 17, fill: '#e8fdff' }}>{nowH !== undefined ? hm(nowH) : dayLabel(dayN).split(' ')[0]}</text>
              <text x={c} y={c + 17} textAnchor="middle" className="cs">{nowH !== undefined ? 'now' : dayLabel(dayN).split(' ')[1]}</text>
            </svg>
            <div className="lanes">{(['running', 'done', 'failed', 'needs', 'future'] as const).map((st) => (
              <div key={st} className={`lane${filter === st ? ' on' : ''}`} data-guide={`lane-${st}`} aria-current={filter === st ? 'true' : undefined} onClick={() => setFilter(filter === st ? null : st)}>
                <b style={{ color: COL[st] }}>{real.filter((x) => x.st === st).length}</b>{WORD[st]}</div>))}</div>
            <div className="list" ref={listRef}>{items.map((it, i) => (
              <div key={i} data-i={i} className={`row${filter && it.st !== filter ? ' dim' : ''}${hl === i ? ' hl' : ''}`} onMouseMove={(e) => { showTip(e, actTip(it)); if (hl !== i) setHl(i); }} onMouseLeave={() => { setTip(null); setHl(null); }}>
                <span className="tm">{when(it)}</span><span className="d" style={{ background: COL[it.st] }} /><span className="ell">{it.name}{!it.pl && <span className="muted small"> · unplanned</span>}</span></div>))}
              {!items.length && <div className="muted small" style={{ padding: 4 }}>Nothing on this day.</div>}</div>
          </div>
        </section>

        <section className="core" data-guide="core"><svg viewBox="0 0 720 660" preserveAspectRatio="xMidYMid meet" ref={coreRef}>
          <line x1="40" y1="330" x2="680" y2="330" stroke="rgba(0,255,240,.12)" strokeDasharray="2 7" />
          <text x="44" y="320" className="hemi">CLOUD · SUBSCRIPTIONS</text><text x="44" y="348" className="hemi">LOCAL · YOUR MACHINES</text>
          {branches.map((b) => <path key={b.k} id={`b-${b.k}`} className={`b ${BCLS[b.st]}`} d={b.d} style={{ stroke: b.st === 'fail' ? 'var(--red)' : b.st === 'needs' ? 'var(--mg)' : b.st === 'off' ? undefined : b.color, color: b.color }}
            onClick={() => nav(b.to)} onMouseMove={(e) => showTip(e, <>{tipHead(b.a, BWORD[b.st], b.st === 'off' ? TOOL.grey : b.color)}{b.tip}</>)} onMouseLeave={() => setTip(null)}><title>{`${b.a}: ${BWORD[b.st]} (click to open ${b.to.slice(1)})`}</title></path>)}
          {branches.filter((b) => b.spark).map((b) => <circle key={b.k} r={b.spark === 'in' ? 4 : 3.5} fill="#fff" style={{ filter: `drop-shadow(0 0 7px ${b.color})` }}>
            <animateMotion dur={b.spark === 'in' ? '2.4s' : '2s'} repeatCount="indefinite" {...(b.spark === 'in' ? { keyPoints: '1;0', keyTimes: '0;1', calcMode: 'linear' } : {})}><mpath href={`#b-${b.k}`} /></animateMotion></circle>)}
          <g className="hex">{branches.filter((b) => b.tipAt).map((b) => { const [x, y] = b.tipAt!, col = b.st === 'off' ? '#3d4b58' : b.st === 'fail' ? 'var(--red)' : b.st === 'needs' ? 'var(--mg)' : b.color, solid = b.st === 'run' || b.st === 'needs';
            return <g key={b.k}><polygon points={hexPts(x, y)} fill={solid ? col : 'none'} stroke={solid ? undefined : col} /><text x={x} y={y + 4} textAnchor="middle" style={{ fill: solid ? '#001' : b.st === 'off' ? '#667' : col }}>{ICON[b.st]}</text></g>; })}</g>
          <g ref={labRef} />
          <circle className="rip" cx="360" cy="330" r="12" /><circle className="rip" cx="360" cy="330" r="12" style={{ animationDelay: '1.8s' }} />
          <g className="ring"><circle cx="360" cy="330" r="56" fill="none" stroke="var(--cy)" strokeOpacity=".5" strokeDasharray="4 9" /></g>
          <g className="ring2"><circle cx="360" cy="330" r="74" fill="none" stroke="var(--mg)" strokeOpacity=".35" strokeDasharray="34 14 4 14" /></g>
          <circle cx="360" cy="330" r="30" fill="var(--cy)" opacity=".88" style={{ filter: 'drop-shadow(0 0 18px var(--cy))' }} />
          <text x="360" y="328" textAnchor="middle" style={{ fontFamily: 'Unbounded', fontSize: 15, fill: '#001417', fontWeight: 500 }}>{today ? running.length : '—'}</text>
          <text x="360" y="342" textAnchor="middle" style={{ fontFamily: "'JetBrains Mono'", fontSize: 9, fill: '#001417' }}>busy</text>
        </svg></section>

        <section className="col" id="rightCol">
          <div className="panel" data-guide="running">{running.length > 0 && <svg className="edge" viewBox="0 0 100 100" preserveAspectRatio="none"><polygon points="0,0 94,0 100,6 100,100 6,100 0,94" /></svg>}
            <div className="lbl">Running now <span className="r">{today ? running.length : '—'}</span></div>
            {running.map((r) => r.progress
              ? <div className="item" style={{ display: 'block' }} key={r.id}><div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><span className="ell">{dot(r.color)}{r.who} · {r.title}</span><span className="muted small">{r.progress.done} / {r.progress.total}</span></div><div className="bar"><i style={{ width: `${(r.progress.done / Math.max(1, r.progress.total)) * 100}%`, background: r.color }} /></div></div>
              : <div className="item" key={r.id}><span className="ell">{dot(r.color)}{r.who} · {r.title}</span><span className="muted small">{elapsed(r)}</span></div>)}
            {today && !running.length && <div className="item"><span className="muted small">Nothing running right now.</span></div>}</div>
          <div className="panel" data-guide="needs">{needs.length > 0 && <svg className="edge m" viewBox="0 0 100 100" preserveAspectRatio="none"><polygon points="0,0 94,0 100,6 100,100 6,100 0,94" /></svg>}
            <div className="lbl" style={{ color: '#ff7af5' }}>Needs you <span className="r" style={{ cursor: 'pointer' }} data-guide="see-all" onClick={() => setDrawer(true)}>{needs.length} · see all</span></div>
            {needs.slice(0, 3).map(needItem)}
            {today && !needs.length && <div className="item"><span className="muted small">Nothing needs you.</span></div>}</div>
          <div className="panel" data-guide="memory"><div className="lbl">Memory <span className="r">floor ▍{FLOOR} GB on 419c</span></div>
            <div className="gauges">{gauge('memmac', 'Mac', tMac, fMac, TOOL.mac, false)}{gauge('mem419', '419c', t419, f419, TOOL.c419, true)}</div></div>
          <div className="panel" data-guide="usage"><div className="lbl">Plan usage today</div>
            {usage('claude', <>{dot(TOOL.claude)}Claude</>, `${claudeCalls ?? '—'} hand-offs · measured · window —`, null, TOOL.claude)}
            {usage('ali', <>{dot(TOOL.ali)}Alibaba Token Plan</>, qwen?.found ? `${qwen.totals.requests} asks · attributed by time · limit —` : '—', null, TOOL.ali)}
            {capped.map((p) => usage(p.id, <>{dot(TOOL.ali)}{p.name.replace(/\s*\(.*\)/, '')}</>, `${k(p.usedToday)} / ${k(p.dailyTokenCap!)} tokens${p.enabled ? '' : ' · off'}`, p.usedToday / p.dailyTokenCap!, TOOL.ali))}
            {usage('kimi', <>{dot(TOOL.kimi)}Kimi</>, localOnly ? 'off · local-only' : '—', null, TOOL.kimi)}
            {usage('gemini', <>{dot(TOOL.gem)}Antigravity</>, '— · not measurable (you drive it)', null, TOOL.gem)}
            {usage('local', <>{dot(TOOL.c419)}Local</>, localCalls === null ? '—' : `${localCalls} calls · free`, localCalls === null ? null : 1, TOOL.c419)}</div>
          <div className="panel" data-guide="health"><div className="lbl">Health <span className="r">{today ? `${okN} / ${chips.length} ok` : '—'}</span></div>
            <div className="chips">{chips.map(([t, v]) => <span key={t} style={v === false ? { borderColor: 'var(--red)', color: '#ffb3c1' } : v === null ? { borderColor: '#3d4b58', color: '#7fb6be' } : undefined}>{t} {v === true ? '✓' : v === false ? '✗' : '—'}</span>)}</div>
            <div style={{ marginTop: 8 }}>
              <div className="hl-row"><span>419c ↔ Mac tunnel</span><span className="muted small">{n419 ? `${n419.status === 'connected' ? (n419.meshType === 'direct_p2p' ? 'direct' : 'relay') : n419.status}${n419.pingMs ? ` · ${n419.pingMs} ms` : ''}` : '—'}</span></div>
              <div className="hl-row"><span>Gate (Manifold calls)</span><span className="muted small">{gate.ok === null ? '—' : `${gate.ok} ok · ${gate.failed} failed today`}</span></div>
              <div className="hl-row"><span>Last backup</span><span className="muted small">{backupAt ? `${backupAt}${live?.backup.line ? ` · ${live.backup.line.slice(0, 30)}` : ''}` : '—'}</span></div>
              {d.err && <div className="hl-row"><span className="small" style={{ color: '#ffd15a' }}>{d.err}</span><span /></div>}</div></div>
        </section>
      </main>

      {drawer && <aside className="drawer open" aria-label="Inbox"><h2>Inbox · {needs.length} <span className="kbd" style={{ float: 'right' }} data-guide="dr-close" onClick={() => setDrawer(false)}>esc</span></h2>
        <div className="chips" data-guide="nd-chips" style={{ marginBottom: 8 }}>{CHIPS.map(([k, l]) => { const n = needs.filter((r) => k === 'all' || r.area === k), s = n.filter((r) => r.stops).length;
          return <span key={k} role="button" data-guide={`nd-chip-${k}`} style={{ cursor: 'pointer', ...(chip === k ? { borderColor: 'var(--cy)', color: 'var(--cy)' } : {}) }} onClick={() => setChip(k)}>{l} {n.length}{s ? ` · ⛔ ${s}` : ''}</span>; })}</div>
        {([[true, '⛔ Stopping a run', 'longest waiting first'], [false, '☕ When you have time', '']] as const).map(([stops, head, note]) => { const rows = needs.filter((r) => r.stops === stops && inChip(r)), seenKey = needs.find((r) => inChip(r) && r.acts.some((a) => a.seen))?.key;
          return <div className="panel" key={head} data-guide={stops ? 'nd-stop' : 'nd-later'}><div className="lbl" style={{ color: stops ? '#ff7af5' : undefined }}>{head} <span className="r">{rows.length}{note ? ` · ${note}` : ''}</span></div>
            {rows.map((r) => <div className="item" key={r.key}><span style={{ minWidth: 0 }}>{r.from[0]} · {r.what}<br /><span className="muted small">{r.sub}{r.at ? ` · waiting ${ago(at - Date.parse(r.at))}` : ''}</span></span>
              <span style={{ display: 'flex', gap: 4, flexShrink: 0 }}>{r.acts.map((a) => act(a, r, r.key === seenKey && a.seen ? 'dr-seen' : undefined))}</span></div>)}
            {!rows.length && <div className="item"><span className="muted small">{stops ? 'No run is waiting for you.' : 'Nothing else.'}</span></div>}</div>; })}
        <p className="muted small" style={{ marginTop: 12 }}>Press I to open or close · Esc closes</p></aside>}
      <div className="tip" style={{ opacity: tip ? 1 : 0, left: tip?.x ?? 0, top: tip?.y ?? 0 }}>{tip?.body}</div>
      <div className={`toast${toast ? ' show' : ''}`} role="status">{toast}</div>
    </div>
  );
}
