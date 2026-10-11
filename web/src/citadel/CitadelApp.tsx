// The Citadel at /citadel (docs/CITADEL-PLAN.md). Owns live data, the chosen world (3D on desktop, Pixel on
// phones, D2), the HUD state and every action. Worlds only render and report through EngineCallbacks.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './ds/citadel.css';
import './ds/hud.css';
import { buildingById } from './shared/buildings.ts';
import { act, loadCitadelData, nodeFor } from './shared/data.ts';
import type { VerdictVM } from './shared/director.ts';
import { statusSentence } from './shared/director.ts';
import type { CitadelEngine, CreateEngine, DialogueVM, EngineCallbacks, HoverVM, PickTarget, QuestVM, RosterRow } from './shared/engine.ts';
import type { CitadelData, CClarification, CWorkflow } from './shared/types.ts';
import { HoverCard, Loading, OrbDock, QuestCard, Roster, TopBar, VerdictBanner, type Stat, type World } from './hud/Hud.tsx';
import { Confirm, ListView, Panel, type ConfirmState, type PanelActions, type PanelState } from './hud/Panels.tsx';

const PREFS = 'nx-citadel';
interface Prefs { world?: World; view: 'tower' | 'realm'; sound: boolean; legend: boolean }
const loadPrefs = (): Prefs => {
  try { return { view: 'tower', sound: false, legend: true, ...JSON.parse(localStorage.getItem(PREFS) || '{}') }; } catch { return { view: 'tower', sound: false, legend: true }; }
};
const savePrefs = (p: Prefs) => { try { localStorage.setItem(PREFS, JSON.stringify(p)); } catch { /* private window: prefs just don't stick */ } };

/** D2: phones and narrow or touch-first screens get the Pixel world unless the owner picked one. */
const autoWorld = (): World =>
  window.matchMedia('(max-width: 767px)').matches || window.matchMedia('(pointer: coarse)').matches ? 'pixel' : '3d';

const loaders: Record<World, () => Promise<CreateEngine>> = {
  '3d': () => import('./world3d/engine3d.js').then((m) => m.createEngine3D),
  pixel: () => import('./worldPixel/enginePixel.js').then((m) => m.createEnginePixel),
};

function clockLine(): string {
  const d = new Date();
  const h = d.getHours() + d.getMinutes() / 60;
  const part = h < 5 ? 'NIGHT' : h < 7.5 ? 'DAWN' : h < 17 ? 'DAY' : h < 19.5 ? 'DUSK' : 'NIGHT';
  return `${part} · ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

export default function CitadelApp() {
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const world: World = prefs.world || autoWorld();
  const [D, setD] = useState<CitadelData | null>(null);
  const [progress, setProgress] = useState<{ pct: number; text: string }>({ pct: 0, text: 'OPENING THE GATES' });
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [roster, setRoster] = useState<RosterRow[]>([]);
  const [quest, setQuest] = useState<QuestVM | null>(null);
  const [dlg, setDlg] = useState<DialogueVM | null>(null);
  const [narr, setNarr] = useState<Array<{ text: string; color?: string }>>([{ text: 'Welcome back.' }]);
  const [talking, setTalking] = useState(false);
  const [verdict, setVerdict] = useState<VerdictVM | null>(null);
  const [needs, setNeeds] = useState<{ workflowId: string; who: string; clarification: CClarification } | null>(null);
  const [hover, setHover] = useState<HoverVM | null>(null);
  const [panel, setPanel] = useState<PanelState | null>(null);
  const [listOpen, setListOpen] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [tier, setTier] = useState('');
  const [clock, setClock] = useState(clockLine);
  const stage = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const eng = useRef<CitadelEngine | null>(null);
  const dataRef = useRef<CitadelData | null>(null);

  const updatePrefs = useCallback((patch: Partial<Prefs>) => setPrefs((p) => { const n = { ...p, ...patch }; savePrefs(n); return n; }), []);
  const narrate = useCallback((text: string, color?: string) => {
    setNarr((n) => (n[n.length - 1]?.text === text ? n : [...n.slice(-5), { text, color }]));
    setTalking(true);
    window.setTimeout(() => setTalking(false), 1600);
  }, []);

  // Live data: load once, refresh every 30 s, push into the world in place.
  const refresh = useCallback(async (first = false) => {
    try {
      const d = await loadCitadelData(first ? (pct, text) => setProgress({ pct: Math.round(pct * 0.5), text }) : undefined);
      dataRef.current = d;
      setD(d);
      eng.current?.setData(d);
    } catch (e) {
      if (first) setError(`Could not read NexusHub: ${(e as Error).message}`);
    }
  }, []);
  useEffect(() => { const prev = document.title; document.title = 'NexusHub · The Citadel'; return () => { document.title = prev; }; }, []);
  useEffect(() => { refresh(true); const t = window.setInterval(() => refresh(false), 30_000); return () => window.clearInterval(t); }, [refresh]);
  useEffect(() => { const t = window.setInterval(() => setClock(clockLine()), 20_000); return () => window.clearInterval(t); }, []);

  // The world: (re)created when the owner switches 3D ↔ Pixel.
  useEffect(() => {
    let disposed = false;
    let created: CitadelEngine | null = null;
    setReady(false);
    setRoster([]); setQuest(null); setDlg(null); setVerdict(null); setNeeds(null); setHover(null);
    const cb: EngineCallbacks = {
      onProgress: (pct, text) => setProgress({ pct: 50 + Math.round(pct * 0.5), text }),
      onReady: () => setReady(true),
      onError: (m) => setError(m),
      onRoster: setRoster,
      onQuest: setQuest,
      onDialogue: setDlg,
      onNarrate: narrate,
      onVerdict: setVerdict,
      onNeeds: (n) => {
        setNeeds(n);
        if (n) setPanel({ kind: 'replay-needs', workflowId: n.workflowId, clarification: n.clarification, who: n.who });
      },
      onHover: setHover,
      onPick: (t: PickTarget) => setPanel(t.kind === 'building' ? { kind: 'building', id: t.id } : t),
      onTier: setTier,
    };
    (async () => {
      try {
        const create = await loaders[world]();
        if (disposed || !stage.current || !labels.current) return;
        created = await create(stage.current, labels.current, cb, { view: prefs.view, sound: prefs.sound, legend: prefs.legend, modelBase: '/citadel/models/' });
        if (disposed) { created.dispose(); return; }
        eng.current = created;
        if (dataRef.current) created.setData(dataRef.current);
      } catch (e) {
        setError(`The ${world === '3d' ? '3D' : 'Pixel'} world could not start: ${(e as Error).message}`);
      }
    })();
    return () => { disposed = true; created?.dispose(); if (eng.current === created) eng.current = null; };
    // Only the world choice rebuilds the engine; view/sound/legend are pushed below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world, narrate]);
  useEffect(() => { eng.current?.setView(prefs.view); }, [prefs.view]);
  useEffect(() => { eng.current?.setSound(prefs.sound); }, [prefs.sound]);
  useEffect(() => { eng.current?.setLegend(prefs.legend); }, [prefs.legend]);
  useEffect(() => {
    if (ready && D) narrate(`Welcome back. ${statusSentence(D)} ${window.matchMedia('(pointer: coarse)').matches ? 'Tap a room to open it' : 'Hover a building to see what it holds; click it to go in'}, or watch a quest.`);
  }, [ready, D !== null]); // eslint-disable-line react-hooks/exhaustive-deps

  // Browsers allow sound only after a gesture; Esc closes the top-most thing.
  useEffect(() => {
    const unlock = () => eng.current?.unlockAudio();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { if (confirm) setConfirm(null); else if (listOpen) setListOpen(false); else setPanel(null); } };
    window.addEventListener('pointerdown', unlock);
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', key); };
  }, [confirm, listOpen]);

  const replay = useCallback((d: CWorkflow) => { eng.current?.replay(d); }, []);

  const actions: PanelActions = useMemo(() => ({
    open: (p) => { setPanel(p); if (p.kind === 'building') eng.current?.focus({ kind: 'building', id: p.id }); },
    close: () => setPanel(null),
    replay,
    resumeReplay: () => { setNeeds(null); eng.current?.resume(); },
    startQuest: async (templateId, question, dryRun) => {
      try {
        const r = await act.startQuest(templateId, question, dryRun);
        const w = r.workflow;
        narrate(`Quest started${dryRun ? ' (practice run)' : ''}: “${w.title.slice(0, 70)}”. Live play in the arena comes in phase 1; follow it in Studio meanwhile.`, 'var(--gn)');
        setPanel(null);
        window.setTimeout(() => refresh(false), 1500);
      } catch (e) {
        narrate(`The quest could not start: ${(e as Error).message}`, 'var(--fail)');
      }
    },
    rate: async (workflowId, value) => {
      try { await act.rate(workflowId, value); narrate(value === 'up' ? 'Marked useful. It now counts as a sealed answer for training.' : 'Marked not useful.', 'var(--go)'); await refresh(false); }
      catch (e) { narrate(`Could not save your rating: ${(e as Error).message}`, 'var(--fail)'); }
    },
    answer: async (workflowId, text) => {
      try { await act.answer(workflowId, text); narrate(text ? 'Answer sent; the panel continues.' : 'They will continue without you.', 'var(--gn)'); await refresh(false); }
      catch (e) { narrate(`Could not send the answer: ${(e as Error).message}`, 'var(--fail)'); }
    },
    freeGpu: (providerId) => {
      const m = dataRef.current?.machines.find((x) => x.providerId === providerId);
      const node = nodeFor(providerId);
      if (!node) { narrate('This machine cannot free its memory from here.', 'var(--fail)'); return; }
      setConfirm({
        title: `Bank the fire on ${m?.label || providerId}?`,
        body: `This unloads every model from ${m?.label || providerId}'s memory. It interrupts live work: v1.3 trading calls and any running debate on this machine will fail or wait while models reload.`,
        cta: 'Free GPU memory',
        run: async () => {
          try { await act.freeGpu(node); narrate(`The fire on ${m?.label || providerId} is banked: models unloaded.`, 'var(--am)'); await refresh(false); }
          catch (e) { narrate(`Could not free memory: ${(e as Error).message}`, 'var(--fail)'); }
        },
      });
    },
  }), [narrate, refresh, replay]);

  const runCommand = useCallback((raw: string) => {
    const q = raw.toLowerCase();
    const d = dataRef.current;
    const latest = d?.done[0];
    const open = (id: string) => actions.open({ kind: 'building', id });
    if (/^(help|\?)$/.test(q)) return narrate('Try: watch · forge · trophy · guild · list · home · gate · tower · realm · names. Anything else starts a quest with that question.');
    if (/^tower$/.test(q)) return updatePrefs({ view: 'tower' });
    if (/^realm$/.test(q)) return updatePrefs({ view: 'realm' });
    if (/^(list|everything|buildings)$/.test(q)) return setListOpen(true);
    if (/^(names|legend)$/.test(q)) return updatePrefs({ legend: !prefs.legend });
    if (/watch|replay|arena/.test(q)) { if (latest) replay(latest); else narrate('No finished debate to replay yet.'); return; }
    if (/free|purge|bank/.test(q)) return open('b17');
    if (/forge|machine|gpu|memory/.test(q)) return open('b17');
    if (/trophy|verdict|answer|last/.test(q)) return latest ? actions.open({ kind: 'trophy', workflowId: latest.id }) : open('b04');
    if (/guild|panel|template/.test(q)) return open('b05');
    if (/home|keep|oracle|status|needs/.test(q)) return open('b01');
    if (/gate|settings|sign/.test(q)) return open('b20');
    const tpl = d?.halls[0] || d?.templates[0];
    if (tpl) actions.open({ kind: 'guild', templateId: tpl.id, prefill: raw });
  }, [actions, narrate, prefs.legend, replay, updatePrefs]);

  const stats: Stat[] = useMemo(() => {
    if (!D) return [];
    const pr = D.providers.filter((p) => p.enabled !== false);
    const up = pr.filter((p) => p.status !== 'offline').length;
    const mOn = D.machines.filter((m) => m.online !== false).length;
    const vram = D.monitor.summary?.totalVramUsedMb;
    return [
      { label: 'MACHINES', value: `${mOn}/${D.machines.length}`, color: mOn === D.machines.length ? 'var(--gn)' : 'var(--am)' },
      { label: 'SERVERS', value: `${up}/${pr.length}`, color: up === pr.length ? 'var(--gn)' : 'var(--am)' },
      { label: 'GPU', value: vram == null ? '—' : `${(vram / 1024).toFixed(1)} GB`, color: 'var(--am)' },
      { label: 'TROPHIES', value: String(D.done.length), color: 'var(--go)' },
    ];
  }, [D]);

  const latest = D?.done[0];
  const party = D?.halls[0]?.title || '';

  return (
    <div className="citadel cz-root">
      <div ref={stage} className="cz-stage" style={{ cursor: hover ? 'pointer' : 'default' }} />
      <div className="cz-vignette" />
      <div ref={labels} className="cz-labels" />
      <div className="cz-top">
        <TopBar world={world} view={prefs.view} stats={stats} clock={clock} tier={tier} sound={prefs.sound} legend={prefs.legend}
          onWorld={(w) => updatePrefs({ world: w })} onView={(v) => updatePrefs({ view: v })}
          onSound={() => updatePrefs({ sound: !prefs.sound })} onLegend={() => updatePrefs({ legend: !prefs.legend })} onList={() => setListOpen(true)} />
        <div className="cz-row">
          <Roster rows={roster} party={party} onPick={(agentId) => { eng.current?.focus({ kind: 'hero', agentId }); setPanel({ kind: 'hero', agentId }); }} />
          <span className="cz-spacer" />
          <div className="cz-right">
            {needs && <button type="button" className="cz-needs" onClick={() => setPanel({ kind: 'replay-needs', ...needs })}>! {needs.who} asked a question</button>}
            {quest && (
              <QuestCard q={quest} dlg={dlg} studioHref={`/studio/runs/${quest.workflowId}`}
                onPause={() => eng.current?.pause(!quest.paused)} onSpeed={() => eng.current?.setSpeed(quest.speed === 1 ? 2 : 1)}
                onNext={() => eng.current?.next()} onEnd={() => eng.current?.end()} />
            )}
          </div>
        </div>
      </div>
      {verdict && <VerdictBanner v={verdict} />}
      {hover && !panel && <HoverCard h={hover} />}
      <OrbDock narr={narr} talking={talking}
        onOrb={() => D && narrate(statusSentence(D))}
        onCommand={runCommand}
        chips={[
          { label: 'START A QUEST', run: () => actions.open({ kind: 'building', id: 'b01' }) },
          { label: 'WATCH A QUEST', run: () => (latest ? replay(latest) : actions.open({ kind: 'building', id: 'b02' })) },
          { label: 'LAST ANSWER', run: () => (latest ? actions.open({ kind: 'trophy', workflowId: latest.id }) : actions.open({ kind: 'building', id: 'b04' })) },
          { label: 'THE FORGE', run: () => actions.open({ kind: 'building', id: 'b17' }) },
          { label: 'LIST VIEW', run: () => setListOpen(true) },
        ]} />
      {panel && D && <Panel s={panel} D={D} roster={roster} a={actions} />}
      {listOpen && <ListView onClose={() => setListOpen(false)} onPick={(id) => { setListOpen(false); if (buildingById(id)) actions.open({ kind: 'building', id }); }} />}
      {confirm && <Confirm c={confirm} onClose={() => setConfirm(null)} />}
      {(!ready || !D || error) && <Loading pct={progress.pct} text={progress.text} error={error} />}
    </div>
  );
}
