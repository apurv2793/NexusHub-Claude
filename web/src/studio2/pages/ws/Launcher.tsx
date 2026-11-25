import { useState, type CSSProperties, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import type { FleetLoad } from '@/lib/api';
import { ws, type Chat, type Mode, type Slot } from '../../api/workspace';
import { NotBuilt, Top } from '../../frame';
import { icn, MODES, ROLES, slotOf, type AI, type Project } from './shared';

// New chat (spec: New chat FINAL; mockup new-chat-final.html, R2a): the L3 Mondrian launcher, the step rail whose
// current tile grows, and the "You'll run" line. Cloud on top, local below; unavailable AIs are greyed with the reason.
const YOU: AI = { key: 'you', n: 'You', k: 'cloud', c: '#ff3df2', note: 'you decide' };
const STEPS: Array<[string, string]> = [['Compose', 'pick AIs and the run type'], ['Roles & extras', 'who does what'], ['Ask & start', 'your question']];
const TIT = ['Compose your run', 'Who does what?', 'Ask your question'];
const u = (n: number) => `calc(${n} * 100cqw / 616)`; // mockup viewBox units → container width
const box = (x: number, y: number, w: number, h: number): CSSProperties => ({ position: 'absolute', left: `${((x - 3.5 - 52) / 616) * 100}%`, top: `${((y - 3.5 - 2) / 316) * 100}%`, width: `${((w + 7) / 616) * 100}%`, height: `${((h + 7) / 316) * 100}%`, border: `${u(7)} solid #000`, boxSizing: 'border-box' });
const CLOUD_R: Record<string, number[]> = { 'cloud:claude': [60, 10, 190, 110], 'cloud:alibaba': [250, 10, 170, 70], 'cloud:gemini': [420, 10, 120, 70], 'cloud:kimi': [540, 10, 120, 110] };
const FILL = [[250, 80, 170, 40, '#0a1b26'], [420, 80, 120, 40, '#0d2230'], [60, 120, 190, 80, '#071520'], [470, 120, 190, 80, '#0b1e2a']] as const;

export function Launcher({ ais, fleet, project, initialQ, onStart }: { ais: AI[]; fleet: FleetLoad | null; project?: Project; initialQ?: string; onStart: (c: Chat) => void }) {
  const nav = useNavigate();
  const ok0 = ais.filter((a) => !a.dis);
  const first = ok0.find((a) => a.k === 'local') ?? ok0[0];
  const fromProject = project?.team.map((t) => t.key).filter((k) => ok0.some((a) => a.key === k)) ?? [];
  const init = fromProject.length ? fromProject : first ? [first.key] : [];
  const fit = (m: Mode, n: number) => n >= MODES[m].min && n <= MODES[m].max;
  const [picked, setPicked] = useState<string[]>(init);
  const [mode, setModeS] = useState<Mode>(project && fit(project.runType, init.length) ? project.runType : init.length === 1 ? 'single' : init.length === 2 ? 'duel' : 'all');
  const [judge, setJudge] = useState('you');
  const [rounds, setRounds] = useState(3);
  const [step, setStep] = useState(1);
  const [q, setQ] = useState(initialQ ?? '');
  const [typeOpen, setTypeOpen] = useState(false);
  const [err, setErr] = useState('');
  const [starting, setStarting] = useState(false);
  // Piece 3 (owner, 23 Nov): pick each CLI's model here; Kimi only when switched on for this chat; CLI prompts wait
  // for your review unless "send automatically" is chosen (then a Ready check comes first).
  const [models, setModels] = useState<Record<string, string>>({});
  const [kimiOn, setKimiOn] = useState(false);
  const [autoSend, setAutoSend] = useState(false);

  const by = (k: string) => (k === 'you' ? YOU : ais.find((a) => a.key === k) ?? { ...YOU, key: k, n: k });
  const n = picked.length;
  const okModes = (len = n) => Object.fromEntries((Object.keys(MODES) as Mode[]).map((k) => [k, fit(k, len)])) as Record<Mode, boolean>;
  const suggest = (len: number): Mode => (len === 1 ? 'single' : len === 2 ? 'duel' : 'all');
  const setPick = (p: string[], m?: Mode) => { if (!p.length) return; setPicked(p); setModeS(m && fit(m, p.length) ? m : fit(mode, p.length) ? mode : suggest(p.length)); };
  const toggle = (k: string) => {
    if (picked.length === 1 && picked[0] === k) return setErr('Keep at least one AI: pick another one first.');
    setErr('');
    setPick(picked.includes(k) ? picked.filter((x) => x !== k) : [...picked, k]);
  };
  const setMode = (k: Mode) => { if (okModes()[k]) { setModeS(k); setTypeOpen(false); } };
  const slots = (): Array<[string, string]> => {
    if (mode === 'all') return picked.map((k, i) => [String(i + 1), k]);
    if (mode === 'debate') return [...picked.map((k, i): [string, string] => [i % 2 ? 'Against' : 'For', k]), ['Judge', judge]];
    const r = ROLES[mode] ?? ['AI'];
    return picked.slice(0, r.length).map((k, i) => [r[i], k]);
  };
  const swap = (i: number) => { const p = [...picked]; [p[i - 1], p[i]] = [p[i], p[i - 1]]; setPicked(p); };

  // ---------- the Mondrian (L3)
  const locals = ais.filter((a) => a.k === 'local');
  const W = [160, 180, 160, 100, 140, 120].slice(0, locals.length), sum = W.reduce((s, x) => s + x, 0);
  const LOCAL_R: Record<string, number[]> = locals.length === 4 ? { [locals[0].key]: [60, 200, 160, 110], [locals[1].key]: [220, 200, 180, 110], [locals[2].key]: [400, 250, 160, 60], [locals[3].key]: [560, 200, 100, 110] }
    : Object.fromEntries(locals.map((a, i) => { const x = 60 + (W.slice(0, i).reduce((s, v) => s + v, 0) / sum) * 600; return [a.key, [x, 200, (W[i] / sum) * 600, 110]]; }));
  const roleOf = (k: string) => (picked.includes(k) ? slots().find((s) => s[1] === k)?.[0] ?? '' : '');
  const block = (a: AI, [x, y, w, h]: number[], guide?: string) => {
    const on = picked.includes(a.key), role = roleOf(a.key);
    return (
      <button key={a.key} disabled={!!a.dis} title={a.dis ?? a.note} aria-pressed={on} data-guide={guide} onClick={() => toggle(a.key)}
        style={{ ...box(x, y, w, h), background: on ? `${a.c}e0` : '#0d2230', filter: on ? `drop-shadow(0 0 10px ${a.c})` : undefined, opacity: a.dis ? 0.45 : 1, cursor: a.dis ? 'not-allowed' : 'pointer', textAlign: 'left', padding: `${u(6)} ${u(8)}`, overflow: 'hidden', display: 'flex', flexDirection: 'column', justifyContent: 'flex-start', alignItems: 'stretch', zIndex: on ? 2 : 1 }}>
        <b style={{ display: 'block', color: on ? '#03050a' : a.c, fontSize: u(13), fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.n}</b>
        <span style={{ display: 'block', color: on ? '#03050a' : '#7fa9b2', fontSize: u(10.5), whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{icn(a.k)} {role ? role.toUpperCase() : a.dis ?? a.note}</span>
      </button>
    );
  };
  const ok = okModes();
  const need = (k: Mode) => `needs ${MODES[k].min === MODES[k].max ? MODES[k].min : MODES[k].max === Infinity ? `${MODES[k].min} or more` : `${MODES[k].min}–${MODES[k].max}`}`;
  const mondrian = (maxw: number) => (
    <div style={{ position: 'relative', width: '100%', maxWidth: maxw, containerType: 'inline-size' }}>
      <div style={{ position: 'relative', aspectRatio: '616 / 316' }}>
        {FILL.map(([x, y, w, h, c], i) => <div key={i} style={{ ...box(x, y, w, h), background: c }} />)}
        {locals.length === 4 && <div style={{ ...box(400, 200, 160, 50), background: '#0a1b26' }} />}
        {!locals.length && <div style={{ ...box(60, 200, 600, 110), background: '#0a1b26', color: 'var(--dim)', display: 'grid', placeItems: 'center', fontSize: u(12) }}>⌂ no local models are live right now</div>}
        <span style={{ position: 'absolute', left: `${(20 / 616) * 100}%`, top: `${(141 / 316) * 100}%`, color: '#2c6a76', fontSize: u(10), fontFamily: 'JetBrains Mono', lineHeight: 1.8, pointerEvents: 'none', zIndex: 3 }}>☁ CLOUD ▲<br />⌂ LOCAL ▼</span>
        {ais.filter((a) => a.k === 'cloud').map((a) => block(a, CLOUD_R[a.key], a.key === 'cloud:claude' ? 'lc-claude' : undefined))}
        {locals.map((a, i) => block(a, LOCAL_R[a.key], i === locals.findIndex((x) => !x.dis && !picked.includes(x.key)) ? 'lc-ai' : undefined))}
        <button data-guide="lc-type" aria-expanded={typeOpen} onClick={() => setTypeOpen((t) => !t)} style={{ ...box(250, 120, 220, 80), background: '#e8fffd', color: '#03050a', zIndex: 3, textAlign: 'center' }}>
          <b style={{ display: 'block', fontSize: u(15), fontWeight: 600 }}>{MODES[mode].ic} {MODES[mode].l} ▾</b>
          <span style={{ display: 'block', fontSize: u(11), color: '#2c4a55' }}>{n} AI{n === 1 ? '' : 's'} · click to change type</span>
        </button>
      </div>
      {typeOpen && (
        <div className="tmenu" style={{ left: '50%', top: '62%', transform: 'translateX(-50%)' }}>
          {(Object.keys(MODES) as Mode[]).map((k) => <button key={k} className={k === mode ? 'on' : ''} aria-current={k === mode || undefined} data-guide={`tm-${k}`} disabled={!ok[k]} onClick={() => setMode(k)}>{MODES[k].ic} {MODES[k].l} <small>· {ok[k] ? MODES[k].d : `${need(k)} AIs`}</small></button>)}
        </div>
      )}
    </div>
  );
  const typeChips = (
    <div className="tchips">{(Object.keys(MODES) as Mode[]).map((k) => <button key={k} className={`tc${k === mode ? ' on' : ''}`} aria-current={k === mode || undefined} disabled={!ok[k]} onClick={() => setMode(k)}>{MODES[k].ic} {MODES[k].l}<small>{ok[k] ? MODES[k].d : need(k)}</small></button>)}</div>
  );
  const okA = ais.filter((a) => !a.dis), okC = okA.filter((a) => a.k === 'cloud'), okL = okA.filter((a) => a.k === 'local');
  const MIX: Array<[string, string[]]> = [['Cloud vs local', [okC[0], okL[0]]], ['Local only (free)', okL.slice(0, 2)], ['Cloud only', okC.slice(0, 2)], ['All available', okA.slice(0, 5)]]
    .map(([l, xs]) => [l as string, (xs as Array<AI | undefined>).filter((x): x is AI => !!x).map((x) => x.key)] as [string, string[]]).filter(([, xs]) => xs.length > 0);
  const TPL: Array<[string, Mode, string[]]> = ([['Quick duel', 'duel', [okC[0], okL[0]]], ['Debate', 'debate', [okC[0], okL[0] ?? okC[1]]], ['Ask everyone', 'all', okA.slice(0, 4)], ['Draft → review', 'recipe', [okL[0], okC[0]]]] as Array<[string, Mode, Array<AI | undefined>]>)
    .map(([l, m, xs]) => [l, m, xs.filter((x): x is AI => !!x).map((x) => x.key)] as [string, Mode, string[]]).filter(([, m, xs]) => fit(m, xs.length));
  const mixRow = (
    <div className="who-row"><span style={{ color: 'var(--dim)' }}>Quick picks:</span>{MIX.map(([l, xs]) => <button key={l} className="mix" onClick={() => setPick(xs)}>{l}</button>)}
      <span style={{ color: 'var(--dim)', marginLeft: 8 }}>Templates:</span>{TPL.map(([l, m, xs]) => <button key={l} className="mix" onClick={() => setPick(xs, m)}>{MODES[m].ic} {l}</button>)}</div>
  );
  const judges = [YOU, ...okA.filter((a) => !picked.includes(a.key))];
  const modelOf = (k: string) => models[k] ?? by(k).models?.[0] ?? '';
  const inRun = [...new Set(slots().map(([, k]) => k))].map(by).filter((a) => a.key !== 'you');
  const cloudIn = inRun.filter((a) => a.k === 'cloud' && a.models?.length), cliIn = inRun.filter((a) => ['cloud:claude', 'cloud:kimi'].includes(a.key));
  const kimiIn = inRun.some((a) => a.key === 'cloud:kimi');
  const cliRows = (cloudIn.length > 0 || kimiIn) && (
    <div className="who-row" style={{ flexWrap: 'wrap', gap: 8 }}>
      {cloudIn.length > 0 && <span style={{ color: 'var(--dim)' }}>Models:</span>}
      {cloudIn.map((a) => <span key={a.key} style={{ color: a.c }}>☁ {a.n} <select className="sel" data-guide={a.key === cloudIn[0].key ? 'lc-model' : undefined} aria-label={`${a.n} model`} value={modelOf(a.key)} onChange={(e) => setModels((m) => ({ ...m, [a.key]: e.target.value }))}>{a.models!.map((m) => <option key={m} value={m}>{m.replace(/^token-plan\//, '')}</option>)}</select></span>)}
      {kimiIn && <label data-guide="lc-kimi" style={{ color: kimiOn ? '#3fe0d0' : '#ffd15a' }}><input type="checkbox" checked={kimiOn} onChange={(e) => setKimiOn(e.target.checked)} /> {kimiOn ? 'Kimi is on for this chat only' : 'Kimi is off by your rule: switch it on for this chat'}</label>}
      {cliIn.length > 0 && <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}><span style={{ color: 'var(--dim)' }}>CLI prompts:</span>
        <button className={`mix${!autoSend ? ' on' : ''}`} data-guide="lc-review" aria-pressed={!autoSend} onClick={() => setAutoSend(false)}>✎ I review each one first</button>
        <button className={`mix${autoSend ? ' on' : ''}`} aria-pressed={autoSend} onClick={() => setAutoSend(true)}>⚡ Send automatically (after a Ready check)</button></span>}
    </div>
  );
  const roles = (
    <div className="rolem">
      {slots().map(([r, k], i) => { const m = by(k); return [
        <div key={`${i}k`} className="rk">{r.toUpperCase()}</div>,
        <div key={`${i}v`}><span className="sw" style={{ background: m.c }} /><span style={{ color: m.c }}>{k === 'you' ? '●' : icn(m.k)} {m.n}</span>
          {r === 'Judge' ? <select className="sel" style={{ marginLeft: 'auto' }} aria-label="Judge" value={judge} onChange={(e) => setJudge(e.target.value)}>{judges.map((j) => <option key={j.key} value={j.key}>{j.key === 'you' ? 'You decide' : `${icn(j.k)} ${j.n}`}</option>)}</select>
            : i > 0 && mode !== 'all' && r !== 'Judge' ? <button className="mix" style={{ marginLeft: 'auto' }} onClick={() => swap(i)}>⇅ swap with {slots()[i - 1][0]}</button> : null}</div>,
      ]; })}
      {mode === 'debate' && <><div className="rk">ROUNDS</div><div><select className="sel" aria-label="Rounds" value={rounds} onChange={(e) => setRounds(+e.target.value)}>{[2, 3, 4, 5].map((r) => <option key={r} value={r}>{r}</option>)}</select></div></>}
      <div className="rk">TOOLS</div><div style={{ color: '#cfeaf0' }}>read files · search <span style={{ color: 'var(--dim)' }}>(fixed for chats)</span><NotBuilt what="chat tools" /></div>
      <div className="rk">SAVE</div><div><label style={{ opacity: 0.5 }}><input type="checkbox" disabled /> save as a template</label><NotBuilt what="saved templates" /></div>
    </div>
  );
  const ask = (
    <>
      <textarea className="big" data-guide="lc-q" style={{ minHeight: 90, marginTop: 12 }} placeholder="Your question…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Your question" />
      <div className="disj">{project ? `Thread in project "${project.name}": the project brief is sent along as background.` : 'Standalone chat: not in any project or product. Move it later from the side rail.'}</div>
    </>
  );
  const sum1 = (i: number) => (i === 1 ? `${MODES[mode].ic} ${MODES[mode].l} · ${picked.map((k) => by(k).n.split(' ')[0]).join(', ')}` : i === 2 ? slots().map(([r, k]) => `${r}: ${by(k).n.split(' ')[0]}`).join(' · ') : q ? `"${q.slice(0, 26)}…"` : '—');

  const start = async () => {
    setErr(''); setStarting(true);
    try {
      if (kimiIn && !kimiOn) { setErr('Kimi is off by your rule. Tick "switch it on for this chat", or take Kimi out.'); setStarting(false); return; }
      const mo = (k: string) => (by(k).k === 'cloud' && by(k).models?.length ? modelOf(k) : undefined);
      const sl = slots(), real = sl.filter(([r]) => r !== 'Judge').map(([r, k]): Slot => slotOf(by(k), r, mo(k)));
      const jk = mode === 'debate' ? sl.find(([r]) => r === 'Judge')?.[1] : undefined;
      const title = q.trim().replace(/\s+/g, ' ').slice(0, 80) || `New ${MODES[mode].l.toLowerCase()}`;
      const c = (await ws.createChat({ title, mode, slots: real, rounds, judge: jk && jk !== 'you' ? slotOf(by(jk), 'Judge', mo(jk)) : null, projectId: project?.id ?? null, kimiOn: kimiIn && kimiOn, autoSend })).chat;
      onStart((await ws.ask(c.id, q.trim() || title)).chat);
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setStarting(false); }
  };

  // ---------- "You'll run" line: real counts and the machines' state now; tokens are not measured ("—")
  const sl = slots(), ms = sl.map(([, k]) => by(k)).filter((m) => m.key !== 'you');
  const cloud = ms.filter((m) => m.k === 'cloud'), local = ms.filter((m) => m.k === 'local');
  const asks = ms.filter((m) => m.key === 'cloud:alibaba').length * (mode === 'debate' ? rounds : 1);
  const machines = [...new Set(local.map((m) => m.provider ?? ''))].map((p) => {
    const f = fleet?.machines.find((x) => x.providerId === p), name = local.find((m) => m.provider === p)?.machine ?? p;
    return <span key={p}> · ⌂ {name}: {f ? (f.online ? <span className="ok">✓ answering{f.loadedGb !== null ? ` · ${f.loadedGb} of ${f.memoryGb} GB loaded` : ''}</span> : <span className="warn">○ not answering</span>) : '—'}{f?.windowNow ? <span className="warn"> · booked: {f.windowNow.name}</span> : null}</span>;
  });
  const runline: ReactNode = (
    <><b className="k">YOU'LL RUN</b><span>{MODES[mode].ic} {MODES[mode].l}</span> · {sl.map(([r, k], i) => { const m = by(k); return <span key={i}>{i ? ' · ' : ''}<span style={{ color: 'var(--dim)' }}>{r}:</span> <span style={{ color: m.c }}>{k === 'you' ? '●' : icn(m.k)} {m.n}</span></span>; })}
      {mode === 'debate' && ` · ${rounds} rounds`}{cloud.length > 0 && <> · ☁ tokens — {asks > 0 && `· Alibaba asks: ${asks}`} · <span className="warn">{cliIn.length ? (autoSend ? '☁ CLIs answer after your Ready check' : '☁ you review each CLI prompt, then ▶ Send') : ''}{ms.some((m) => m.key === 'cloud:alibaba' || m.key === 'cloud:gemini') ? `${cliIn.length ? ' · ' : ''}${ms.filter((m) => m.key === 'cloud:alibaba' || m.key === 'cloud:gemini').map((m) => m.n.split(' ')[0]).join(' and ')}: you press Enter` : ''}</span></>}{machines}
      {ms.every((m) => !m.dis) ? <> · <span className="ok">✓ all can run</span></> : <> · <span className="warn">⚠ one AI cannot run</span></>}
      <span style={{ marginLeft: 'auto', color: 'var(--dim)', fontSize: 11 }}>machines: measured now · tokens: not measured</span></>
  );

  const body = step === 1 ? <>{mondrian(820)}{typeChips}{mixRow}{cliRows}</> : step === 2 ? <><div style={{ maxWidth: 420, width: '100%' }}>{mondrian(420)}</div>{roles}{cliRows}</> : <><div style={{ maxWidth: 360, width: '100%' }}>{mondrian(360)}</div>{ask}{cliRows}</>;
  return (
    <div className="m-newchat" style={{ display: 'contents' }}>
      <div className="main" style={{ gridTemplateRows: '44px minmax(0,1fr)' }}>
        <Top>{project ? <><a style={{ color: 'var(--cy)', cursor: 'pointer' }} onClick={() => nav('/chats/p/' + project.id)}>◂ {project.name}</a><span className="dim">›</span><b>New thread</b></> : <b>New chat</b>}<span className="tag" style={{ color: 'var(--cy)' }}>step {step} of 3</span></Top>
        <div className="page" style={{ gridTemplateColumns: '210px minmax(0,1fr)' }}>
          <div className="mr2">{STEPS.map(([t, s], i) => (
            <button key={t} className={`mb${step === i + 1 ? ' on' : step > i + 1 ? ' done' : ''}`} aria-current={step === i + 1 ? 'step' : undefined} style={{ flex: step === i + 1 ? 6 : 1.4 }} onClick={() => { setStep(i + 1); setTypeOpen(false); }}>
              <span className="k">STEP {i + 1}{step > i + 1 ? ' ✓' : ''}</span><b>{t}</b>{step > i + 1 ? sum1(i + 1) : s}</button>))}</div>
          <div className="chat" style={{ gridTemplateRows: 'minmax(0,1fr) auto' }}>
            <div className="stage">
              {project && <div style={{ border: '1px solid var(--cy)', background: 'rgba(0,255,240,.06)', padding: '8px 12px', marginBottom: 10, maxWidth: 820 }}>In project <b>{project.name}</b> · filled in from the project: team ✓ · run type ✓ · brief ✓. Change anything as usual.</div>}
              <h3>{TIT[step - 1]}</h3><div className="sub">Step {step} of 3{step === 1 ? ' · click blocks to add AIs · click the white block to change the run type' : ''}</div>
              {body}
              {err && <div className="disj" role="alert" style={{ color: '#ff9cf7' }}>{err}</div>}
              <div className="nav">
                {step > 1 && <button className="hbtn" onClick={() => setStep(step - 1)}>◀ Back</button>}
                {step < 3 ? <><button className="send" data-guide="lc-next" onClick={() => { setStep(step + 1); setTypeOpen(false); }}>Next ▶</button><button className="hbtn" data-guide="lc-skip" onClick={() => setStep(3)}>Skip to ask</button></>
                  : <button className="send" data-guide="lc-start" disabled={starting || !n} onClick={start}>{starting ? 'Starting…' : `Start ${MODES[mode].l.toLowerCase()} ➜`}</button>}
              </div>
            </div>
            <div className="runline">{runline}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
