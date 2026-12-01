import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { api, req, type ExamBoard, type FleetLoad, type Health, type ModelPlatform, type RegisterModel } from '@/lib/api';
import { Top } from '../frame';
import { useFrame } from '../frameCtx';
import { cli, ws } from '../api/workspace';
import { agyFamilies } from '../../../../shared/runPlan.ts';
import { canPromote, VERDICT_WORDS, type Verdict } from '../../../../shared/trial.ts';

// Models (spec: Models FINAL layout + features, 19 Nov; mockup docs/superpowers/specs/mockups/models-guide.html).
// Same markup and classes as the mockup (MO2 Wall + MO3 Use-case map), filled from the live register and registry.
// Every number shows its source or "—". YUGA models are never listed, offered or touched.

const LC = '#5affc0';
const CLOUD: Array<[string, string, string]> = [['☁ Claude', '#ff9a5a', 'Claude Code · subscription'], ['☁ Alibaba', '#ffd15a', 'Token Plan · paste only'], ['☁ Antigravity', '#6fb6ff', 'you drive · paste only'], ['☁ Kimi', '#3fe0d0', 'off · local-only setting']];
const norm = (id: string) => id.replace(/:latest$/, '');
const isYuga = (m: RegisterModel) => !!m.roleLock?.some((u) => u.startsWith('yuga.')) || /koinon/i.test(m.id);
const whereText = (p?: string) => !p ? '—' : `${p.includes('419c') ? '419c' : p.includes('macbook') ? 'Mac' : p} · ${p.startsWith('lmstudio') ? 'LM Studio' : p.startsWith('ollama') ? 'Ollama' : p.split('-')[0]}`;
const whereOf = (m: RegisterModel) => (m.id.startsWith('laya') && !m.where.length ? 'Mac · Laya service' : whereText(m.where[0]?.provider));
const short = (m: RegisterModel) => m.label.split(' ')[0].toLowerCase();
const pct = (v: number | null) => (v === null ? '—' : v <= 1 ? `${Math.round(v * 100)}%` : String(v));
const day = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '—');

type Ov = null | 'src' | 'chat' | 'exam' | 'cmp' | 'conf' | 'dl' | 'gate' | 'ret' | 'trial';
type Dep = ModelPlatform['deployments'][number];

export function Models() {
  const { sit } = useFrame();
  const [d, setD] = useState<{ reg: RegisterModel[]; plat: ModelPlatform | null; fleet: FleetLoad | null; board: ExamBoard | null; health: Health | null; err: string }>(
    { reg: [], plat: null, fleet: null, board: null, health: null, err: '' });
  const load = useCallback(async () => {
    const r = await Promise.allSettled([api.modelRegister(), api.modelPlatform(), api.fleetLoad(), api.exams(), api.health()]);
    const v = <T,>(x: PromiseSettledResult<T>, prev: T) => (x.status === 'fulfilled' ? x.value : prev);
    setD((p) => ({
      reg: v(r[0], { models: p.reg }).models, plat: v(r[1], p.plat), fleet: v(r[2], p.fleet), board: v(r[3], p.board), health: v(r[4], p.health),
      err: r.some((x) => x.status === 'rejected') ? 'Some data could not be read; what is shown may be out of date.' : '',
    }));
  }, []);
  const { reg, plat, fleet, board, health, err } = d;
  useEffect(() => { const first = setTimeout(load, 0), t = setInterval(load, 30_000); return () => { clearTimeout(first); clearInterval(t); }; }, [load]);

  const [view, setView] = useState<'wall' | 'map'>('wall');
  const [sel, setSel] = useState('');
  const [ov, setOv] = useState<Ov>(null);
  const [toast, setToast] = useState<{ text: string; undo?: string; act?: { label: string; run: () => Promise<unknown> } } | null>(null);
  const [simDown, setSimDown] = useState(false); // SIT only: pretend the busiest main model stopped answering
  const [seeDown, setSeeDown] = useState(false);
  const [yugaNote, setYugaNote] = useState(false);
  const [conf, setConf] = useState<{ dep: Dep; to: RegisterModel } | null>(null);
  // Phase 8c (MD-3 A): Antigravity's models (its lane in config/desk-lanes.json), grouped under its tile.
  const [agy, setAgy] = useState<string[] | null>(null);
  useEffect(() => { void cli.laneModels().then((l) => setAgy(l.agy), () => setAgy(null)); }, []);
  const [trialRow, setTrialRow] = useState<RegisterModel | null>(null); // phase 8b: the candidate row whose trial lane is open

  const visible = reg.filter((m) => !isYuga(m));
  const live = useMemo(() => visible.filter((m) => m.status === 'live' && (m.where.length > 0 || m.id.startsWith('laya')))
    .sort((a, b) => b.usedBy.filter((u) => u.as === 'primary').length - a.usedBy.filter((u) => u.as === 'primary').length), [visible]);
  const byId = (id?: string) => (id ? live.find((m) => norm(m.id) === norm(id) || m.where.some((w) => norm(w.model) === norm(id))) : undefined);
  const s = live.find((m) => m.id === sel) ?? live[0];
  const deps = (plat?.deployments ?? []).filter((d) => !d.key.startsWith('seat.') && !d.key.startsWith('yuga.') && !d.roleLock?.some((u) => u.startsWith('yuga.')));
  const online = (p?: string) => fleet?.machines.find((x) => x.providerId === p)?.online ?? true;
  const busiest = live[0];
  const isDown = (m?: RegisterModel) => !!m && ((simDown && m.id === busiest?.id) || !online(m.where[0]?.provider));
  const downDeps = deps.filter((d) => isDown(byId(d.primary?.model)));
  const mainFor = (m: RegisterModel) => m.usedBy.filter((u) => u.as === 'primary' && !u.key.startsWith('seat.'));
  const backupFor = (m: RegisterModel) => m.usedBy.filter((u) => u.as !== 'primary' && !u.key.startsWith('seat.'));
  const speed = (m: RegisterModel) => fleet?.activity.find((a) => norm(a.model) === norm(m.where[0]?.model ?? m.id))?.medianMs ?? null;
  const ctx: Ctx = { board, deps, live, mainFor, backupFor, speed, load };
  const flash = (text: string, undo?: string, act?: { label: string; run: () => Promise<unknown> }) => { setToast({ text, undo, act }); setTimeout(() => setToast(null), 12_000); };

  // ---------- WALL (MO2)
  const detail = (m: RegisterModel) => (
    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, fontSize: 12 }}>
      <div>
        <b style={{ color: 'var(--cy)' }}>Main for</b><br />{mainFor(m).map((u) => <div key={u.key}>{u.key}</div>)}{!mainFor(m).length && '—'}<br />
        <b style={{ color: 'var(--cy)' }}>Backup for</b><br /><span className="dim">{backupFor(m).map((u) => <div key={u.key}>{u.key}</div>)}{!backupFor(m).length && '—'}</span>
      </div>
      <div>
        <b style={{ color: 'var(--cy)' }}>Where</b> {whereOf(m)}{m.where[0]?.sizeGb ? ` · ${m.where[0].sizeGb} GB` : ''}<br />
        <b style={{ color: 'var(--cy)' }}>Exam scores</b> {m.exams.length ? `${m.exams.length} measured` : '—'} <span className="src" data-guide="src" onClick={() => setOv('src')}>(source)</span><br />
        <b style={{ color: 'var(--cy)' }}>Response time</b> {speed(m) === null ? '—' : `${(speed(m)! / 1000).toFixed(1)} s`} <span className="dim">median, last hour, measured</span>
        <div className="acts" style={{ marginTop: 10 }}>
          {m.where.length > 0 && <span className="btn pri" data-guide="a-chat" style={{ fontSize: 12, marginRight: 6 }} onClick={() => setOv('chat')}>💬 Try in a chat</span>}
          <span className="btn gh" data-guide="a-exam" style={{ fontSize: 12, marginRight: 6 }} onClick={() => setOv('exam')}>▶ Run exams</span>
          <span className="btn gh" data-guide="a-cmp" style={{ fontSize: 12, marginRight: 6 }} onClick={() => setOv('cmp')}>⇄ Compare</span>
          <span className="btn gh" data-guide="a-retire" style={{ fontSize: 12 }} onClick={() => setOv('ret')}>Retire…</span>
        </div>
      </div>
    </div>
  );
  const candidates = visible.filter((m) => m.status === 'candidate');
  const wall = (
    <div className="pm" style={{ gridTemplateRows: '96px minmax(0,1fr) 112px' }}>
      <div style={{ display: 'flex', gap: 7 }}>
        {CLOUD.map(([n, c, d]) => {
          const off = n.includes('Kimi') && health?.localOnly !== false;
          const fam = n.includes('Antigravity') && agy ? agyFamilies(agy) : null;
          return <div key={n} className="md" data-guide={fam ? 'agy-tile' : undefined} style={{ flex: 1, borderTopColor: c, opacity: off ? 0.45 : 1 }}><h4 style={{ color: c }}>{n}</h4><span className="dim">{d}</span>
            {fam && <div style={{ fontSize: 11 }}>{fam.map(([f, ms]) => <span key={f} title={ms.join('\n') || `No ${f} model listed yet: add it from "agy models" to config/desk-lanes.json`} style={{ marginRight: 8 }}>{f} {ms.length || '—'}</span>)}</div>}</div>;
        })}
      </div>
      <div style={{ display: 'flex', gap: 7, minHeight: 0 }}>
        {live.map((m) => (
          <div key={m.id} className={`md ${m.id === s?.id ? 'big' : ''}`} data-guide={`t-${short(m)}`} aria-current={m.id === s?.id || undefined} style={{ cursor: m.id === s?.id ? 'default' : 'pointer', flex: m.id === s?.id ? 4 : 1, borderTopColor: isDown(m) ? '#ff5a7a' : LC }} onClick={() => { if (m.id !== s?.id) { setSel(m.id); setOv(null); } }}>
            <h4 style={{ color: LC }}>⌂ {m.label}<span className="lk2">{whereOf(m)}</span></h4>
            {isDown(m) && <div className="n" style={{ fontSize: 12 }}>● not answering</div>}
            {m.id === s?.id ? detail(m) : <span className="dim">main for {mainFor(m).length} · backup for {backupFor(m).length}</span>}
          </div>
        ))}
        {!live.length && <div className="md" style={{ flex: 1, borderTopColor: LC }}><span className="dim">{err || 'Reading the model register…'}</span></div>}
      </div>
      <div style={{ display: 'flex', gap: 7 }}>
        <div className="md" data-guide="kolibri" style={{ flex: 1, borderTopColor: '#ffd15a', cursor: 'pointer' }} onClick={() => setOv(candidates[0]?.where.length ? 'gate' : 'dl')}>
          <h4 style={{ color: '#ffd15a' }}>CANDIDATE · TRIAL LANE</h4>{candidates.map((c) => <div key={c.id} className="lnk" data-guide={`trial-${c.id}`} title="Open its trial lane: each job beside its current main"
            onClick={(e) => { e.stopPropagation(); if (!c.where.length) return setOv('dl'); setTrialRow(c); setOv('trial'); }}>⌂ {c.label} ▸</div>)}{!candidates.length && '—'}
          <span className="dim">{candidates[0] ? (candidates[0].where.length ? 'downloaded · steps to go live' : 'not downloaded · needs your OK') : ''}</span></div>
        <div className="md" style={{ flex: 1, borderTopColor: '#7fa9b2' }}><h4 className="dim">UTILITY</h4>{visible.filter((m) => m.status === 'utility').map((m) => m.label).join(' · ') || '—'}</div>
        <div className="md" style={{ flex: 1, borderTopColor: '#444' }}><h4 className="dim">RETIRED / REJECTED</h4><span className="dim">{visible.filter((m) => m.status === 'retired' || m.status === 'rejected').map((m) => m.label).join(' · ') || '—'}</span></div>
        <div className="md" data-guide="yuga" style={{ flex: 1, borderTopColor: '#444', cursor: 'pointer' }} onClick={() => setYugaNote((x) => !x)}>
          <h4 className="dim">🔒 YUGA</h4><span className="dim">{yugaNote ? 'Locked by a guardrail. No buttons, never offered, never touched.' : `${reg.filter(isYuga).length} models hidden · never touched`}</span></div>
      </div>
    </div>
  );

  // ---------- USE-CASE MAP (MO3)
  const map = (
    <div style={{ padding: '12px 16px', overflow: 'auto' }}>
      <table className="mx">
        <thead><tr><th>USE CASE</th><th>PRODUCT</th>{live.map((m) => <th key={m.id}>{m.label}</th>)}</tr></thead>
        <tbody>
          {deps.map((d, i) => {
            const main = byId(d.primary?.model), down = isDown(main) && seeDown;
            const backs = (d.fallbacks ?? []).map((f) => byId(f.model)?.id);
            return (
              <tr key={d.key} className={down ? 'hl' : ''}>
                <td>{d.key}</td><td className="dim">{plat?.useCases[d.useCase ?? d.key]?.product ?? d.key.split('.')[0]}</td>
                {live.map((m) => {
                  const isMain = main?.id === m.id, bi = backs.indexOf(m.id);
                  const guide = i === deps.findIndex((x) => (x.fallbacks ?? []).length) && bi === 0 ? 'cell' : undefined;
                  return (
                    <td key={m.id} data-guide={guide} style={{ cursor: isMain || !m.where.length ? 'default' : 'pointer' }} title={isMain ? '' : `Make ${m.label} the main for ${d.key}`}
                      onClick={() => { if (!isMain && m.where.length) { setConf({ dep: d, to: m }); setOv('conf'); } }}>
                      {isMain ? <span className={down ? 'F' : 'P'}>{down ? 'main · down' : 'main'}</span>
                        : bi >= 0 ? (down && bi === 0 ? <span className="sv">serving now</span> : <span className="F">backup</span>) : ''}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="dim" style={{ fontSize: 12, marginTop: 6 }}>From the live registry. Click a cell to change who serves what (with Confirm).</div>
    </div>
  );

  return (
    <>
      <Top>
        <b>Models</b>
        <span className={`tbtn mch ${view === 'wall' ? 'on' : ''}`} aria-current={view === 'wall' || undefined} style={{ cursor: 'pointer' }} data-guide="v-wall" onClick={() => { setView('wall'); setOv(null); }}>▦ Wall</span>
        <span className={`tbtn mch ${view === 'map' ? 'on' : ''}`} aria-current={view === 'map' || undefined} style={{ cursor: 'pointer' }} data-guide="v-map" onClick={() => { setView('map'); setOv(null); }}>⊞ Use-case map</span>
        {sit && <span className="tbtn" onClick={() => setSimDown((x) => !x)} title="SIT only: test the backup-takeover alert">{simDown ? 'SIT: end the pretend outage' : 'SIT: pretend a main model is down'}</span>}
      </Top>
      <div className="body" style={{ minHeight: 0, overflow: 'hidden', position: 'relative', gridTemplateRows: downDeps.length ? 'auto minmax(0,1fr)' : 'minmax(0,1fr)' }}>
        {downDeps.length > 0 && (
          <div className="al">⚠ <b>{byId(downDeps[0].primary?.model)?.label} has stopped answering</b>{simDown && <span className="tag" style={{ color: '#ffd15a' }}>SIT pretend</span>}
            Its backups are serving {downDeps.length} use cases. Your phone gets an alert at 15 min.<span style={{ marginLeft: 'auto' }} />
            <span className="btn gh" data-guide="al-see" style={{ fontSize: 12, margin: 0 }} onClick={() => { setSeeDown(true); setView('map'); setOv(null); }}>See which</span>
          </div>
        )}
        {view === 'wall' ? wall : map}
        {ov && overlay()}
        {toast && <div className="toast">{toast.text}{toast.undo && <> · <a className="src" onClick={async () => { await api.rollbackDeployment(toast.undo!); setToast(null); await load(); }}>↶ Undo</a></>}{toast.act && <> · <a className="src" data-guide="toast-act" onClick={async () => { await toast.act!.run(); setToast(null); await load(); }}>{toast.act.label}</a></>}</div>}
      </div>
    </>
  );

  // ---------- OVERLAYS (same shapes as the mockup: popover, drawer, dialog)
  function overlay() {
    const close = () => setOv(null);
    const X = <span className="tbtn" style={{ float: 'right' }} onClick={close}>✕</span>;
    if (!s && ov !== 'dl' && ov !== 'gate' && ov !== 'conf') return null;
    if (ov === 'src') return (
      <div className="ov pop">{X}<h3>Where these numbers come from</h3>
        {s!.exams.length ? s!.exams.map((e) => (
          <div className="gt" key={e.useCase + e.name}><span>{pct(e.value)}</span><span>{e.useCase} · {e.name}<br /><span className="dim">exam run {e.runId?.slice(5, 13) ?? '—'} · {day(e.finishedAt)} · scored by the exam checker</span></span></div>
        )) : <p className="dim">Not measured yet, so "—", never a guess.</p>}
      </div>
    );
    if (ov === 'chat') return <ChatDrawer m={s!} close={close} />;
    if (ov === 'exam') return <ExamDrawer m={s!} close={close} ctx={ctx} />;
    if (ov === 'cmp') return <CompareDrawer a={s!} close={close} ctx={ctx} />;
    if (ov === 'trial' && trialRow) return <TrialDrawer m={trialRow} deps={deps} close={close} done={async (t) => { flash(t.text, undefined, t.undo); await load(); }} />;
    if (ov === 'conf' && conf) {
      const now = byId(conf.dep.primary?.model);
      return (<><div className="shade" onClick={close} /><div className="ov dlg"><h3>Change who serves {conf.dep.key}?</h3>
        <div className="kv"><div /><div><b>Now</b></div><div><b>After</b></div><div>Main</div><div>{now?.label ?? conf.dep.primary?.model ?? '—'}</div><div style={{ color: 'var(--cy)' }}>{conf.to.label}</div></div>
        <div className="dim" style={{ margin: '10px 0' }}>New calls only; calls already running finish where they are. Saved with ↶ Undo.</div>
        <span className="btn pri" data-guide="c-ok" style={{ fontSize: 12, marginRight: 6 }} onClick={async () => {
          try { await api.promoteDeployment(conf.dep.key, conf.to.where[0].provider, conf.to.where[0].model); flash(`✓ Saved · ${conf.dep.key} now on ${conf.to.label}`, conf.dep.key); }
          catch (e) { flash(`Not changed: ${e instanceof Error ? e.message : e}`); }
          close(); await load();
        }}>Confirm</span>
        <span className="btn gh" style={{ fontSize: 12 }} onClick={close}>Cancel</span></div></>);
    }
    const c = candidates[0];
    // Open item 14 (owner, 29 Nov): say the size, the source and the machine; "—" where the register doesn't know them.
    if (ov === 'dl') return (<><div className="shade" onClick={close} /><div className="ov dlg"><h3>Download {c?.label ?? 'a candidate'} to 419c?</h3>
      <div className="gt"><span>⇣</span><span>About {c?.where[0]?.sizeGb ?? '—'} GB, from {c?.notes?.match(/https?:\/\/\S+/)?.[0] ?? '—'}.</span></div>
      <div className="gt"><span>▦</span><span>Checked first: 419c keeps its 24 GB floor free, and it runs outside quiet hours.</span></div>
      <div className="gt"><span>🔒</span><span>Nothing downloads without this click; you can remove it later from Models.</span></div>
      <div className="gt"><span>ℹ</span><span>{c?.label ?? 'This model'} has no download source in the register{/kolibri/i.test(c?.id ?? '') ? ' (it runs on vLLM, not Ollama, and was set up by hand on 419c)' : ''}, so it can't be downloaded from here.</span></div>
      <div style={{ marginTop: 12 }}><span className="btn pri" data-guide="dl-ok" style={{ fontSize: 12, marginRight: 6, opacity: 0.5 }} title="No download source for this model">Download to 419c</span> <span className="tag">no download source for this model</span>{' '}
        <span className="btn gh" style={{ fontSize: 12 }} onClick={close}>Not now</span></div></div></>);
    if (ov === 'gate') return (<div className="ov dr">{X}<h3>{c?.label} · candidate</h3><div className="dim">Steps to go live. Each one needs the one before.</div>
      <div className="gt"><span className={c?.where.length ? 'y' : 'n'}>{c?.where.length ? '✓' : '✗'}</span><span>Downloaded</span></div>
      <div className="gt"><span className={c?.exams.length ? 'y' : 'n'}>{c?.exams.length ? '✓' : '✗'}</span><span>Exams run · {c?.exams.length ? c.exams.map((e) => `${e.useCase} ${pct(e.value)}`).join(' · ') : '—'}</span></div>
      <div className="gt"><span>③</span><span>Your OK: becomes a <b>backup</b> for the use cases you pick</span></div>
      <div className="gt"><span>④</span><span>Becomes <b>main</b> only if it beats the main on the same exams, and you OK again</span></div>
      {c?.where.length ? <BackupPicker m={c} deps={deps} done={async (t) => { flash(t.text, undefined, t.undo); close(); await load(); }} />
        : <><span className="btn pri" data-guide="g-ok" style={{ fontSize: 12, opacity: 0.5 }}>Promote as backup…</span> <span className="tag">needs it on a machine first</span></>}</div>);
    const mainsAll = s ? s.usedBy.filter((u) => u.as === 'primary').map((u) => u.key) : []; // seats count too: the server refuses those
    if (ov === 'ret') return (<><div className="shade" onClick={close} /><div className="ov dlg"><h3>Retire {s!.label}?</h3>
      <div className="gt"><span>⚠</span><span>It is main for {mainsAll.length} (incl. debate seats) and backup for {backupFor(s!).length} use cases. {mainsAll.length ? `Retire is refused while it is a main (${mainsAll.join(', ')}): change those first.` : 'They keep their main; the next backup in line takes over.'}</span></div>
      <div className="gt"><span>↺</span><span>It moves to Retired. Nothing is deleted, and you can bring it back.</span></div>
      <div style={{ marginTop: 12 }}><span className="btn pri" data-guide="r-ok" style={{ fontSize: 12, marginRight: 6, opacity: mainsAll.length ? 0.5 : 1 }} onClick={async () => {
          if (mainsAll.length) return;
          const id = s!.id;
          try { await req(`/api/v1/models/${encodeURIComponent(id)}/retire`, { method: 'POST' }); flash(`✓ ${s!.label} retired · nothing deleted`, undefined, { label: '↶ Undo', run: () => req(`/api/v1/models/${encodeURIComponent(id)}/restore`, { method: 'POST' }) }); }
          catch (e) { flash(`Not retired: ${e instanceof Error ? e.message : e}`); }
          close(); await load();
        }}>Retire</span>{' '}
        <span className="btn gh" data-guide="r-cancel" style={{ fontSize: 12 }} onClick={close}>Cancel</span></div></div></>);
    return null;
  }
}

type Ctx = { board: ExamBoard | null; deps: Dep[]; live: RegisterModel[]; mainFor: (m: RegisterModel) => RegisterModel['usedBy']; backupFor: (m: RegisterModel) => RegisterModel['usedBy']; speed: (m: RegisterModel) => number | null; load: () => Promise<void> };

function ChatDrawer({ m, close }: { m: RegisterModel; close: () => void }) {
  const [q, setQ] = useState('');
  const [log, setLog] = useState<Array<{ q: string; a: string; meta: string; r?: { machine: string; ms: number; tokens: number | null } }>>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const nav = useNavigate();
  const { provider, model } = m.where[0];
  const send = async () => {
    if (!q.trim() || busy) return;
    setBusy(true);
    try { const r = await api.tryModel(provider, model, q); setLog((l) => [...l, { q, a: r.answer, meta: `answered by ${m.label} · ${r.machine} · ${(r.ms / 1000).toFixed(1)} s · tokens ${r.tokens ?? '—'}`, r }]); }
    catch (e) { setLog((l) => [...l, { q, a: '', meta: `No answer: ${e instanceof Error ? e.message : e}` }]); }
    setQ(''); setBusy(false);
  };
  // A Workspace chat (Single, this model) carrying the side chat's answered questions, then opened.
  const openFull = async () => {
    if (busy) return;
    setBusy(true); setErr('');
    try {
      const done = log.filter((x) => x.r && x.a);
      const { chat } = await ws.createChat({ title: `Try ${m.label}: ${(done[0]?.q ?? 'side chat').slice(0, 80)}`, mode: 'single', slots: [{ role: 'AI', key: `local:${provider}/${model}`, label: m.label, kind: 'local' }] });
      for (const [n, x] of done.entries()) {
        await ws.ask(chat.id, x.q);
        await ws.answer(chat.id, n, 0, { state: 'done', text: x.a, by: 'model', machine: x.r!.machine, ms: x.r!.ms, tokens: x.r!.tokens });
      }
      void nav(`/chats/c/${chat.id}`);
    } catch (e) { setErr(`Not opened: ${e instanceof Error ? e.message : e}`); setBusy(false); }
  };
  return (
    <div className="ov dr" style={{ display: 'flex', flexDirection: 'column' }}><div><span className="tbtn" style={{ float: 'right' }} onClick={close}>✕</span><h3>💬 Try {m.label}</h3><div className="dim">A side chat, fixed to this model. Nothing here goes into a project.</div></div>
      <div style={{ border: '1px solid var(--ln)', padding: 10, margin: '12px 0', flex: 1, overflow: 'auto' }}>
        {log.map((x, i) => <div key={i} style={{ marginBottom: 10 }}><b>You</b><br />{x.q}<br /><b style={{ color: LC }}>{m.label}</b><br /><span style={{ whiteSpace: 'pre-wrap' }}>{x.a}</span><div className="dim" style={{ fontSize: 11 }}>{x.meta}</div></div>)}
        {busy && <div className="dim">waiting for {m.label}…</div>}
      </div>
      <div style={{ display: 'flex', gap: 6 }}><input className="inp" style={{ flex: 1, color: 'var(--tx)' }} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && send()} placeholder="Ask something… (Enter sends)" />
        <span className="btn pri" data-guide="ch-send" style={{ fontSize: 12, margin: 0, opacity: q.trim() && !busy ? 1 : 0.5 }} onClick={send}>Send</span></div>
      <div style={{ marginTop: 10 }}><span className="btn gh" data-guide="ch-full" style={{ fontSize: 12, opacity: busy ? 0.5 : 1 }} onClick={openFull}>Open as full chat ↗</span> <span className="dim" style={{ fontSize: 11 }}>a Workspace chat with this model and the answers above</span>{err && <div className="n" style={{ fontSize: 12 }}>{err}</div>}</div>
    </div>
  );
}

function ExamDrawer({ m, close, ctx }: { m: RegisterModel; close: () => void; ctx: Ctx }) {
  const { board, deps, mainFor, backupFor, load } = ctx;
  const examUcs = new Set((board?.exams ?? []).map((e) => e.useCase));
  const ucOf = (key: string) => deps.find((d) => d.key === key)?.useCase ?? key;
  const mine = [...mainFor(m), ...backupFor(m)].map((u) => ({ ...u, uc: ucOf(u.key) })).filter((u, i, a) => examUcs.has(u.uc) && a.findIndex((x) => x.uc === u.uc) === i);
  const [pick, setPick] = useState(() => new Set(mine.filter((u) => u.as === 'primary').map((u) => u.uc)));
  const [msg, setMsg] = useState('');
  const running = (board?.running ?? []).filter((r) => mine.some((u) => u.uc === r.useCase));
  return (
    <div className="ov dr"><span className="tbtn" style={{ float: 'right' }} onClick={close}>✕</span><h3>▶ Run exams · {m.label}</h3>
      <div className="dim">The same exams the current models took, so scores compare fairly.</div>
      <div style={{ margin: '10px 0' }}>{mine.map((u) => {
        const r = running.find((x) => x.useCase === u.uc);
        return <label className="gt" key={u.uc} style={{ cursor: 'pointer' }}><input type="checkbox" checked={pick.has(u.uc)} onChange={() => setPick((p) => { const n = new Set(p); if (n.has(u.uc)) n.delete(u.uc); else n.add(u.uc); return n; })} />
          <span>{u.uc} <span className="dim">{u.as === 'primary' ? 'main' : 'backup'}</span>{r && <span className="tag">{r.status} {r.done}/{r.total}</span>}</span></label>;
      })}{!mine.length && <span className="dim">No exam exists yet for the jobs this model serves.</span>}</div>
      <div className="dim">Runs on the model's machine, one exam at a time. Results appear on its tile with their source; "—" until each finishes.</div>
      <div style={{ marginTop: 10 }}>
        <span className="btn pri" data-guide="ex-start" style={{ fontSize: 12, marginRight: 6 }} onClick={async () => {
          if (!m.where.length) return setMsg('This model is run by its own service; its exams start from the Laya page.');
            const t = { kind: 'model' as const, provider: m.where[0].provider, model: m.where[0].model, ...(m.think ? { think: m.think } : {}) }; // phase 8a: this row's level
          const out = await Promise.allSettled([...pick].map((uc) => api.runExam(uc, t)));
          setMsg(out.map((o, i) => `${[...pick][i]}: ${o.status === 'fulfilled' ? 'started' : `not started (${(o as PromiseRejectedResult).reason?.message ?? 'error'})`}`).join(' · '));
          await load();
        }}>▶ Start exams</span>
        <span className="btn gh" style={{ fontSize: 12 }} onClick={close}>Close</span>
      </div>
      {msg && <p className="dim" style={{ marginTop: 8 }}>{msg}</p>}
    </div>
  );
}

function CompareDrawer({ a, close, ctx }: { a: RegisterModel; close: () => void; ctx: Ctx }) {
  const { live, mainFor, backupFor, speed } = ctx;
  const [bId, setB] = useState(live.find((m) => m.id !== a.id)?.id ?? '');
  const b = live.find((m) => m.id === bId);
  const row = (l: string, x: (m: RegisterModel) => string | number) => <><div>{l}</div><div>{x(a)}</div><div>{b ? x(b) : '—'}</div></>;
  const ucs = [...new Set([...a.exams, ...(b?.exams ?? [])].map((e) => e.useCase))];
  return (
    <div className="ov dr"><span className="tbtn" style={{ float: 'right' }} onClick={close}>✕</span><h3>⇄ Compare</h3>
      <div className="kv" style={{ borderTop: 0 }}>
        <div /><div><b style={{ color: LC }}>{a.label}</b></div>
        <div><select value={bId} onChange={(e) => setB(e.target.value)} style={{ background: '#06141b', color: LC, border: '1px solid var(--ln)', font: 'inherit' }}>{live.filter((m) => m.id !== a.id).map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select></div>
        {row('Where', (m) => whereOf(m))}
        {row('Main for', (m) => mainFor(m).length)}
        {row('Backup for', (m) => backupFor(m).length)}
        {ucs.map((uc) => row(`Exam · ${uc}`, (m) => pct(m.exams.find((e) => e.useCase === uc)?.value ?? null)))}
        {row('Response time', (m) => (speed(m) === null ? '—' : `${(speed(m)! / 1000).toFixed(1)} s`))}
        {row('Size on disk', (m) => (m.where[0]?.sizeGb ? `${m.where[0].sizeGb} GB` : '—'))}
      </div>
      <div className="dim" style={{ marginTop: 10 }}>Only measured numbers; "—" until measured. YUGA models are never offered.</div>
    </div>
  );
}

/** Promote a candidate as a backup for the use cases the owner ticks (main only later, after it beats the main). */
function BackupPicker({ m, deps, done }: { m: RegisterModel; deps: Dep[]; done: (t: { text: string; undo: { label: string; run: () => Promise<unknown> } }) => void }) {
  const [pick, setPick] = useState<Set<string>>(new Set());
  const [err, setErr] = useState('');
  const t = m.where[0];
  const open = deps.filter((d) => d.primary?.model !== t.model && !(d.fallbacks ?? []).some((f) => f.model === t.model));
  const send = (keys: string[], remove: boolean) => Promise.all(keys.map((k) => req(`/api/v1/deployments/${encodeURIComponent(k)}/backup`, { method: 'POST', body: JSON.stringify({ provider: t.provider, model: m.model ?? t.model, ...(m.think ? { think: m.think } : {}), remove }) })));
  return (<>
    <div style={{ margin: '8px 0', maxHeight: 220, overflow: 'auto' }}>{open.map((d) => (
      <label className="gt" key={d.key} style={{ cursor: 'pointer' }}><input type="checkbox" checked={pick.has(d.key)} onChange={() => setPick((p) => { const n = new Set(p); if (n.has(d.key)) n.delete(d.key); else n.add(d.key); return n; })} /><span>{d.key}</span></label>))}</div>
    {err && <div className="n" style={{ fontSize: 12 }}>{err}</div>}
    <span className="btn pri" data-guide="g-ok" style={{ fontSize: 12, opacity: pick.size ? 1 : 0.5 }} onClick={async () => {
      if (!pick.size) return setErr('Tick at least one use case.');
      const keys = [...pick];
      try { await send(keys, false); done({ text: `✓ ${m.label} is now a backup for ${keys.length} use case${keys.length > 1 ? 's' : ''}`, undo: { label: '↶ Undo', run: () => send(keys, true) } }); }
      catch (e) { setErr(`Not promoted: ${e instanceof Error ? e.message : e}`); }
    }}>Promote as backup ({pick.size})</span>
  </>);
}

type TrialJob = { key: string; exam: string | null; main: { model: string; think: string | null; label: string; value: number | null } | null; cand: { value: number | null }; verdict: Verdict };
/** Phase 8b (MD-1 A): the trial lane. One candidate row (model + thinking level) beside every job's current main, with
 *  both exam scores. Promote asks for the job, is offered only where the gate allows (the server checks again), and
 *  needs Confirm; ↶ Undo puts the old main back. */
function TrialDrawer({ m, deps, close, done }: { m: RegisterModel; deps: Dep[]; close: () => void; done: (t: { text: string; undo: { label: string; run: () => Promise<unknown> } }) => Promise<void> }) {
  const [jobs, setJobs] = useState<TrialJob[] | null>(null);
  const [err, setErr] = useState('');
  const [sure, setSure] = useState<TrialJob | null>(null);
  const model = m.model ?? m.id, q = `model=${encodeURIComponent(model)}${m.think ? `&think=${encodeURIComponent(m.think)}` : ''}`;
  useEffect(() => { void req<{ jobs: TrialJob[] }>(`/api/v1/deployments/trial?${q}`).then((r) => setJobs(r.jobs), (e) => setErr(String(e instanceof Error ? e.message : e))); }, [q]);
  const rank = (j: TrialJob) => (j.exam ? (j.cand.value !== null ? 0 : 1) : 2);
  const shown = (jobs ?? []).filter((j) => deps.some((d) => d.key === j.key) || j.key === 'nexushub.drafter').sort((a, b) => rank(a) - rank(b) || a.key.localeCompare(b.key));
  const promote = async (j: TrialJob) => {
    try {
      await req(`/api/v1/deployments/${encodeURIComponent(j.key)}/promote`, { method: 'POST', body: JSON.stringify({ provider: m.where[0].provider, model, ...(m.think ? { think: m.think } : {}) }) });
      await done({ text: `✓ ${m.label} is now the main for ${j.key}`, undo: { label: '↶ Undo', run: () => req(`/api/v1/deployments/${encodeURIComponent(j.key)}/rollback`, { method: 'POST' }) } });
      close();
    } catch (e) { setErr(`Not promoted: ${e instanceof Error ? e.message : e}`); setSure(null); }
  };
  const tone = (v: Verdict) => (v === 'lower' ? 'var(--rd, #ff5a7a)' : v === 'better' || v === 'equal' ? LC : 'var(--dim)');
  return (<div className="ov dr" data-guide="trial" style={{ width: 'min(760px, 96vw)' }}><span className="tbtn" style={{ float: 'right' }} onClick={close}>✕</span>
    <h3>⚖ Trial lane · {m.label}</h3>
    <div className="dim">Each job beside the model that serves it now, on the job's own exam (newest finished run; "—" until measured). Promote is refused where it scores lower.</div>
    {err && <div className="n" style={{ margin: '8px 0', fontSize: 12 }}>{err}</div>}
    {!jobs && !err && <div className="dim" style={{ marginTop: 10 }}>Reading scores…</div>}
    {jobs && <table className="mx" style={{ marginTop: 10, width: '100%' }}><thead><tr><th>JOB</th><th>NOW</th><th>NOW SCORES</th><th>{m.label.toUpperCase()}</th><th /></tr></thead><tbody>
      {shown.map((j) => <tr key={j.key}>
        <td>{j.key}<br /><span className="dim" style={{ fontSize: 11 }}>{j.exam ? `exam ${j.exam}` : 'no exam yet'}</span></td>
        <td>{j.main ? `${j.main.label}${j.main.think ? ` · ${j.main.think}` : ''}` : <span className="dim">local brain (until you promote one)</span>}</td>
        <td>{pct(j.main?.value ?? null)}</td>
        <td><b style={{ color: tone(j.verdict) }}>{pct(j.cand.value)}</b><br /><span style={{ fontSize: 11, color: tone(j.verdict) }}>{VERDICT_WORDS[j.verdict]}</span></td>
        <td>{canPromote(j.verdict) && <span className="btn gh" style={{ fontSize: 12 }} data-guide={`tp-${j.key}`} onClick={() => setSure(j)}>Promote…</span>}</td>
      </tr>)}</tbody></table>}
    {sure && <div className="cardx" style={{ marginTop: 10, borderColor: '#ffd15a' }}>
      <b>Make {m.label} the main for {sure.key}?</b>
      <div className="kv"><div /><div><b>Now</b></div><div><b>After</b></div><div>Main</div><div>{sure.main?.label ?? 'local brain'} · {pct(sure.main?.value ?? null)}</div><div style={{ color: LC }}>{m.label} · {pct(sure.cand.value)}</div></div>
      <div className="dim" style={{ margin: '8px 0' }}>{sure.verdict === 'no-exam' ? 'This job has no exam yet, so no score decides it: it is your call. ' : ''}New calls only; calls already running finish where they are. {sure.main ? 'The old main becomes its first backup, and ↶ Undo puts it back.' : '↶ Undo hands the job back to the local brain.'}</div>
      <span className="btn pri" data-guide="tp-ok" style={{ fontSize: 12, marginRight: 6 }} onClick={() => void promote(sure)}>Confirm</span>
      <span className="btn gh" style={{ fontSize: 12 }} onClick={() => setSure(null)}>Cancel</span></div>}
    <div style={{ marginTop: 14 }}><b style={{ color: 'var(--cy)' }}>Or add it as a backup</b> <span className="dim">(serves only when the main can't)</span>
      <BackupPicker m={m} deps={deps} done={(t) => { void done(t); close(); }} /></div>
  </div>);
}
