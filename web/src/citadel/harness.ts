// Dev-only harness: run a world engine on live data with every callback logged.
// Open http://localhost:<vite port>/citadel-harness.html?world=3d   (or ?world=pixel)
import './ds/citadel.css';
import { loadCitadelData } from './shared/data.ts';
import type { CitadelEngine, CreateEngine } from './shared/engine.ts';

const dbg = document.getElementById('dbg')!;
const log = (k: string, v: unknown) => {
  const line = `${new Date().toISOString().slice(11, 19)} ${k} ${typeof v === 'string' ? v : JSON.stringify(v)?.slice(0, 300)}`;
  dbg.textContent = (line + '\n' + dbg.textContent).slice(0, 20000);
};

async function main() {
  const world = new URLSearchParams(location.search).get('world') || '3d';
  const create: CreateEngine = world === 'pixel'
    ? (await import('./worldPixel/enginePixel.js')).createEnginePixel
    : (await import('./world3d/engine3d.js')).createEngine3D;
  const D = await loadCitadelData((p, t) => log('data', `${p}% ${t}`));
  log('data', { done: D.done.length, templates: D.templates.length, machines: D.machines.length });
  const cb = Object.fromEntries(['onProgress', 'onReady', 'onError', 'onRoster', 'onQuest', 'onDialogue', 'onNarrate', 'onVerdict', 'onNeeds', 'onHover', 'onPick', 'onTier']
    .map((k) => [k, (...a: unknown[]) => { if (k !== 'onHover' && k !== 'onDialogue') log(k, a.length > 1 ? a : a[0]); }])) as never;
  const eng: CitadelEngine = await create(document.getElementById('stage')!, document.getElementById('labels')!, cb, { view: 'tower', sound: false, legend: true, modelBase: '/citadel/models/' });
  eng.setData(D);
  const ctl = document.getElementById('ctl')!;
  const btn = (label: string, fn: () => void) => { const b = document.createElement('button'); b.textContent = label; b.onclick = () => { eng.unlockAudio(); fn(); }; ctl.appendChild(b); };
  btn('replay latest', () => D.done[0] && eng.replay(D.done[0]));
  btn('pause', () => eng.pause(true)); btn('resume', () => eng.pause(false)); btn('2×', () => eng.setSpeed(2));
  btn('next', () => eng.next()); btn('end', () => eng.end()); btn('answered', () => eng.resume());
  btn('tower', () => eng.setView('tower')); btn('realm', () => eng.setView('realm'));
  btn('focus forge', () => eng.focus({ kind: 'building', id: 'b17' }));
  (window as unknown as { eng: CitadelEngine }).eng = eng;
}
main().catch((e) => log('FATAL', String(e?.stack || e)));
