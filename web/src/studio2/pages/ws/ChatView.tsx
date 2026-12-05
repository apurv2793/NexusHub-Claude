import { memoryApi } from '../../api/memory';
import { Fragment, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { cliOf, isTerm, ws, type LineupLane, type Answer, type Chat } from '../../api/workspace';
import { Top } from '../../frame';
import { pf, tooLong, toSend, type Picked } from '../../api/projectFiles';
import { AttachedNote, AttachTray, ListNote, ProjectFiles } from './ProjectFiles';
import { CardChip, CardForm } from './Plan';
import { SessionReview } from './Session';
import { ScoutLinks } from './ScoutLinks';
import { chained, CRITERIA, icn, isJudgeTurn, modeOf, readScores, ready, SIGN_OFF, slotOf, totalsLine, type AI, type Project } from './shared';

// Older chats (modes single / duel / debate / all / recipe, planning thread 0 and scout chats): the view follows the
// run type (Single → Notebook, Duel → Lanes, Debate / Ask all → Mondrian, Recipe → stages). New chats start on the
// Start screen and run on RunView; terminals live only in the dock. Here local answers still run; a cloud turn is
// no longer typed or sent from its tile: its answer can be pasted by hand under ⋯ (owner, 5 Dec: what goes away).
const TOOL: Record<string, string> = { 'cloud:alibaba': 'Qwen Code', 'cloud:claude': 'Claude Code', 'cloud:gemini': 'Antigravity', 'cloud:kimi': 'Kimi Code' };
type Tone = 'done' | 'you' | 'wait' | 'err';
const TONE: Record<Tone, string> = { done: '#5affc0', you: '#ffd15a', wait: '#7fa9b2', err: '#ff9cf7' };
/** Tokens as recorded: "412 out · 1230 in (measured)", "(attributed by time)", or "—" when nothing was recorded. */
const tokensText = (a: Answer) => typeof a.tokens !== 'number' ? '—'
  : `${a.tokens} out${typeof a.tokensIn === 'number' ? ` · ${a.tokensIn} in` : ''} (${a.tokenSource === 'attributed' ? 'attributed by time' : 'measured'})`;

type Props = { lanes?: LineupLane[]; chat: Chat; project?: Project; ais: AI[]; busy?: string; live: Record<string, { out: string; id: string }>; banner: ReactNode; onChat: (c: Chat) => void; run: (id: string, n: number) => void; onMove: () => void; reload: () => void | Promise<void> };
export function ChatView({ lanes = [], chat, project, ais, busy, live, banner, onChat, run, onMove, reload }: Props) {
  const nav = useNavigate();
  const [panel, setPanel] = useState<'none' | 'ws'>('none'); // the 📁 files pane
  const [renaming, setRenaming] = useState<string | null>(null);
  const [drafting, setDrafting] = useState<number | null>(null);
  const [lessonNote, setLessonNote] = useState('');
  const [follow, setFollow] = useState('');
  // Project extras step 1: files going with the next question of this chat, and where an answer was saved.
  const [att, setAtt] = useState<Record<string, Picked[]>>({}), files = att[chat.id] ?? [], setFiles = (x: Picked[]) => setAtt((o) => ({ ...o, [chat.id]: x }));
  const [spin, setSpin] = useState(''), [spunOff, setSpunOff] = useState<Record<string, string>>({}); // project extras step 2
  const [savedTo, setSavedTo] = useState<Record<string, string>>({});
  const [edit, setEdit] = useState<Record<string, string>>({}); // "n:i:text" → draft
  const [paste, setPaste] = useState<Record<string, string>>({});
  const [more, setMore] = useState<Record<string, boolean>>({}); // "n:i" → its ⋯ (paste the answer yourself) is open
  const [err, setErr] = useState('');
  // Phase 5a: the round-review card's draft per "entry:round", and which edited answers show their original.
  const [rv, setRv] = useState<Record<string, { steer: string; swap: Record<string, string>; drop: string[]; add: string[] }>>({});
  const [orig, setOrig] = useState<Record<string, boolean>>({});
  const [hideRestart, setHideRestart] = useState(false);
  const color = (k: string) => ais.find((a) => a.key === k)?.c ?? (k.startsWith('cloud:') ? '#ffd15a' : '#5affc0');
  const save = async (n: number, i: number, b: Partial<Answer>) => { try { setErr(''); onChat((await ws.answer(chat.id, n, i, b)).chat); return true; } catch (e) { setErr(e instanceof Error ? e.message : String(e)); return false; } };
  const draft = (k: string, v: string | undefined) => setEdit((o) => { const x = { ...o }; if (v === undefined) delete x[k]; else x[k] = v; return x; });
  const copy = (t: string) => { navigator.clipboard?.writeText(t).catch(() => {}); };
  const M = modeOf(chat.mode);
  const redo = async (n: number, i: number) => { const a = chat.entries[n].answers[i]; if (await save(n, i, { state: a.kind === 'cloud' ? 'paste' : 'pending', error: '', sentAt: null })) run(chat.id, n); };
  const skip = async (n: number, i: number) => { if (await save(n, i, { skipped: true })) run(chat.id, n); };
  /** EC-1: where a turn stands, in words and as a colour (the tile sentence). */
  const turnState = (n: number, i: number): { tone: Tone; text: string } => {
    const e = chat.entries[n], a = e.answers[i], key = `${n}:${i}`;
    if (a.state === 'done') return { tone: 'done', text: a.by === 'pasted' ? 'answered · pasted by you' : `answered${a.ms !== null ? ` · ${(a.ms / 1000).toFixed(1)} s` : ''}${typeof a.tokens === 'number' ? ` · ${a.tokens} tokens` : ''}` };
    if (a.state === 'error') return { tone: 'err', text: a.skipped ? 'skipped by you' : a.error?.startsWith('stopped by you') ? 'stopped by you' : a.restartAt ? 'interrupted by a restart: needs your click' : 'failed: needs you' };
    if (busy === key || live[`${chat.id}:${key}`] || a.state === 'running') return { tone: 'wait', text: 'answering…' };
    if (!ready(chat, n, i)) { const w = e.answers.slice(0, i).find((x) => x.state !== 'done' && !x.skipped); return { tone: 'wait', text: `waits for ${w ? `${w.label} (${w.role})` : 'the step before'}` }; }
    if (chat.mode === 'debate' && chat.review !== 'auto' && a.role !== 'Score') { const need = a.role === 'Judge' ? chat.rounds : a.round - 1; if (need >= 1 && !e.reviews?.[need]) return { tone: 'you', text: `waits for your round ${need} review` }; }
    if (a.kind === 'local') return { tone: 'wait', text: a.queuedAt ? 'in line for its machine' : 'not started' };
    if (a.kind === 'you') return { tone: 'you', text: 'your turn: write your answer' };
    if (!a.prompt) return { tone: 'wait', text: 'its prompt is built when its turn comes' };
    return { tone: 'you', text: 'waits for its answer: paste it under ⋯' };
  };
  const sentence = (n: number, i: number): ReactNode => { const st = turnState(n, i), a = chat.entries[n].answers[i]; return <div data-guide="ch-sentence" style={{ fontSize: 11.5, marginBottom: 4 }}><span style={{ color: TONE[st.tone] }}>●</span> <span className="dim">{a.label} · {a.role} · </span><span style={{ color: TONE[st.tone] }}>{st.text}</span></div>; };

  const spot = (n: number, i: number): ReactNode => {
    const a = chat.entries[n].answers[i], key = `${n}:${i}`, tool = TOOL[a.key] ?? 'its CLI';
    if (a.state === 'done') {
      const ek = `${key}:text`;
      if (edit[ek] !== undefined) return <><textarea className="pv" rows={5} value={edit[ek]} onChange={(e) => draft(ek, e.target.value)} aria-label="Fix the captured answer" />
        <div className="acts"><span className="btn pri" onClick={async () => { if (edit[ek].trim() && await save(n, i, { text: edit[ek] })) draft(ek, undefined); }}>✓ Save fix</span><span className="btn gh" onClick={() => draft(ek, undefined)}>Cancel</span></div></>;
      return <>
        <div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.5 }}>{a.text}{a.by === 'pasted' && <span className="ok"> ⇣ captured</span>}</div>
        <div className="dim" style={{ fontSize: 11, marginTop: 4 }}>{a.by === 'pasted' ? 'pasted by you' : `${a.machine ?? '—'} · ${a.ms === null ? 'time not measured' : `${(a.ms / 1000).toFixed(1)} s (measured)`} · tokens ${tokensText(a)}`}{a.original ? <> · <span className="pk">edited by you</span> · <span className="src" onClick={() => setOrig((o) => ({ ...o, [key]: !o[key] }))}>{orig[key] ? 'Hide original' : 'Show original'}</span></> : null}</div>
        {a.original && orig[key] && <div className="pv" style={{ marginTop: 4, opacity: 0.75 }}>Original: {a.original}</div>}
        {chat.scout && <ScoutLinks text={a.text} />}
        {a.summary && <div className="dim" style={{ fontSize: 11, marginTop: 2 }} title={a.summary.text}>Summary for later turns (by {a.summary.by}): {a.summary.text.length > 160 ? `${a.summary.text.slice(0, 160)}…` : a.summary.text}</div>}
        <div className="acts" style={{ marginTop: 6 }}>
          <span className="btn gh" data-guide={n === 0 && i === 0 ? 'ch-keep' : undefined} aria-pressed={a.kept} onClick={() => save(n, i, { kept: !a.kept })}>{a.kept ? '★ kept' : '☆ Keep'}</span>
          <span className="btn gh" onClick={() => draft(ek, a.text ?? '')}>✎ Fix capture</span>
          <span className="btn gh" onClick={async () => { if (await save(n, i, { state: a.kind === 'cloud' ? 'paste' : 'pending', text: '', by: null, ms: null, machine: '', error: '', kept: false, tokens: null, tokensIn: null, tokenSource: null })) run(chat.id, n); }}>↻ Redo</span>
          <span className="btn gh" onClick={() => copy(a.text ?? '')}>⧉ Copy</span>
          {project && (savedTo[`${chat.id}:${key}`] ? <span className="ok" style={{ fontSize: 12 }}>📁 saved: {savedTo[`${chat.id}:${key}`]}</span> : <span className="btn gh" data-guide="ch-save-answer" title="A new file in the project folder's answers; never over another" onClick={() => void pf.saveAnswer(project.id, chat.id, n, i).then((r) => setSavedTo((o) => ({ ...o, [`${chat.id}:${key}`]: r.path })), (e) => setErr(e instanceof Error ? e.message : String(e)))}>📁 Save to the folder</span>)}
          {project && <span className="btn gh" data-guide="ch-spin" onClick={() => setSpin(spin === `${chat.id}:${key}` ? '' : `${chat.id}:${key}`)}>⤴ Spin off a thread</span>}
          {spunOff[`${chat.id}:${key}`] && <span className="ok" style={{ fontSize: 12 }}>⤴ in the plan: {spunOff[`${chat.id}:${key}`]}</span>}
        </div>
        {project && spin === `${chat.id}:${key}` && <CardForm project={project} ais={ais} from={{ chatId: chat.id, n, i }} onCancel={() => setSpin('')} onDone={(_p, c, start) => { setSpin(''); setSpunOff((o) => ({ ...o, [`${chat.id}:${key}`]: c.name })); void Promise.resolve(reload()).then(() => { if (start) nav(`/chats/new?project=${project.id}&card=${c.id}`); }); }} />}</>;
    }
    if (a.state === 'error') return <><div style={{ color: '#ff9cf7' }}>⚠ {a.skipped ? 'Skipped by you · ' : ''}{a.error}</div><div className="acts" style={{ marginTop: 6 }}><span className="btn gh" onClick={() => redo(n, i)}>↻ Redo{a.kind === 'cloud' && !isTerm(cliOf(a.key)) ? ' (uses quota)' : ''}</span>{chained(chat.mode) && !a.skipped && <span className="btn gh" onClick={() => skip(n, i)}>⤼ Skip this seat</span>}</div></>;
    if (!ready(chat, n, i)) return <div className="dim">⧗ waits for the step before</div>;
    if (a.kind === 'local' && a.state === 'pending' && a.queuedAt) {
      // Phase 3b: waiting in the machine's line (one chat turn at a time); the head may be parked with a reason.
      const lane = lanes.find((l) => l.waiting.some((w) => w.chatId === chat.id && w.n === n && w.i === i));
      const k = lane ? lane.waiting.findIndex((w) => w.chatId === chat.id && w.n === n && w.i === i) : -1;
      const ahead = k + (lane?.running ? 1 : 0);
      const why = lane?.parked && k === 0 ? `⏸ Waiting: ${lane.parked.reason}, then 1st in line` : lane ? `⏸ In line on ${lane.machine} · ${ahead} ahead` : '⏸ In line…';
      return <><div className="dim">{why}</div><div className="acts"><span className="btn gh" onClick={() => ws.stop(chat.id, n, i).then((r) => onChat(r.chat)).catch(() => {})}>■ Stop</span></div></>;
    }
    if (a.kind === 'local') return busy === key ? <><div className="dim">⧗ {a.label} is answering… (local)</div><div className="acts"><span className="btn gh" onClick={() => ws.stop(chat.id, n, i).then((r) => onChat(r.chat)).catch(() => {})}>■ Stop</span></div></>
      : <><div className="dim">Not answered yet.</div><div className="acts" style={{ marginTop: 6 }}><span className="btn pri" onClick={() => run(chat.id, n)}>▶ Run</span></div></>;
    if (!a.prompt) return <><div className="dim">The prompt is built when this spot's turn comes.</div><div className="acts" style={{ marginTop: 6 }}><span className="btn pri" onClick={() => run(chat.id, n)}>▶ Build the prompt</span></div></>;
    // Phase 6a: a recipe stage that is yours (You, or a decision without an AI): its prompt, then your answer.
    if (a.kind === 'you') return <>
      <div className="dim" style={{ fontSize: 11 }}>What this stage asks of you:</div><div className="pv">{a.prompt}</div>
      <textarea className="pv" rows={4} style={{ marginTop: 8 }} placeholder="Write your answer (or decision) here…" value={paste[key] ?? ''} onChange={(e) => setPaste((p) => ({ ...p, [key]: e.target.value }))} aria-label="Your answer" />
      <div className="acts"><span className="btn pri" onClick={async () => { const t = (paste[key] ?? '').trim(); if (t && await save(n, i, { state: 'done', text: t, by: 'pasted' })) { setPaste((p) => ({ ...p, [key]: '' })); run(chat.id, n); } }}>✓ Save my answer</span></div></>;
    const lv = live[`${chat.id}:${key}`];
    if (lv) return <><div className="dim" style={{ fontSize: 11 }}>⧗ {tool} is answering · its output, live:</div>
      <pre className="pv" data-guide="ch-live" style={{ maxHeight: 220, overflow: 'auto', fontFamily: 'JetBrains Mono, monospace', fontSize: 11, background: '#020608' }}>{lv.out || '…starting'}</pre>
      <div className="acts"><span className="btn gh" onClick={() => ws.stop(chat.id, n, i).then((r) => onChat(r.chat)).catch(() => {})}>■ Stop</span></div></>;
    if (a.state === 'running') return <><div className="dim">⧗ {tool} is answering…</div><div className="acts"><span className="btn gh" onClick={() => ws.stop(chat.id, n, i).then((r) => onChat(r.chat)).catch(() => {})}>■ Stop</span></div></>;
    // A cloud turn of an older chat is no longer typed or sent from here; its answer can still be pasted by hand under ⋯.
    const open = !!more[key];
    return <>
      {a.state === 'paste' && a.error && <div className="warn" style={{ fontSize: 12, marginBottom: 4 }}>⚠ {a.error}</div>}
      <div className="dim" data-guide="ch-older" style={{ fontSize: 12 }}>Older chat: this turn is no longer typed for you. Paste its answer under ⋯, or start a new chat.</div>
      <div className="acts" style={{ marginTop: 6 }}><span className="btn gh" data-guide="ch-more" role="button" aria-expanded={open} title="Paste the answer yourself" onClick={() => setMore((o) => ({ ...o, [key]: !open }))}>⋯</span></div>
      {open && <>
        <div className="acts"><span className="btn gh" title="Copies the prompt NexusHub built for this turn" onClick={() => copy(a.prompt ?? '')}>⧉ Copy its prompt</span></div>
        <textarea className="pv" rows={3} style={{ marginTop: 8 }} placeholder={`Paste ${tool}'s answer here yourself…`} value={paste[key] ?? ''} onChange={(e) => setPaste((p) => ({ ...p, [key]: e.target.value }))} aria-label="Paste the answer" />
        <div className="acts"><span className="btn pri" data-guide="ch-paste" onClick={async () => { const t = (paste[key] ?? '').trim(); if (t && await save(n, i, { state: 'done', text: t, by: 'pasted' })) { setPaste((p) => ({ ...p, [key]: '' })); run(chat.id, n); } }}>⇣ Save the pasted answer</span></div></>}</>;
  };
  const U = (n: number, i: number, lab: string) => {
    const a = chat.entries[n].answers[i], c = color(a.key);
    return <div key={`${n}:${i}`} id={`tile-${n}-${i}`} className={`u${a.state === 'paste' && a.prompt ? ' act' : ''}`} style={{ borderTopColor: c }}><div className="uh" style={{ color: c }}>{icn(a.kind)} {a.label}{lab && <> · <span className="dim">{lab}</span></>}</div>{sentence(n, i)}{sheet(n, i)}{spot(n, i)}</div>;
  };
  // Phase 5b (EC-4): the judge's sheet as read from its reply. Off the sheet → flagged and shown as text, never scored.
  const rolesOf = (n: number) => [...new Set(chat.entries[n].answers.filter((a) => !isJudgeTurn(a)).map((a) => a.role))];
  const scoresOf = (n: number, a: Answer) => (a.state === 'done' ? readScores(a.text, rolesOf(n), a.role === 'Judge') : null);
  const sheet = (n: number, i: number): ReactNode => {
    const a = chat.entries[n].answers[i];
    if (!isJudgeTurn(a) || a.state !== 'done') return null;
    const v = scoresOf(n, a), roles = rolesOf(n);
    if (!v) return <div className="warn" style={{ fontSize: 11.5, marginBottom: 4 }}>⚑ This reply didn't fit the scoring sheet, so it isn't scored. Shown as written below; ✎ Fix capture to correct it.</div>;
    const win = v.winner && v.winner !== 'Draw' ? v.sides[v.winner] : null;
    return <div style={{ fontSize: 12, marginBottom: 4 }}>
      {a.role === 'Judge' ? <><b className="ok">Winner: {v.winner}</b> · {totalsLine(v)}{win && <span className={win.total >= SIGN_OFF ? 'ok' : 'warn'}> · sign-off {SIGN_OFF}: {win.total >= SIGN_OFF ? 'met' : 'not met'}</span>}</> : <b>Round {a.round} · {totalsLine(v)}</b>}
      {roles.every((r) => v.sides[r].parts) && <table style={{ borderCollapse: 'collapse', margin: '4px 0', fontSize: 11 }}><tbody>
        <tr><td className="dim">out of 25</td>{roles.map((r) => <td key={r} style={{ padding: '0 8px' }}>{r}</td>)}</tr>
        {CRITERIA.map((k, j) => <tr key={k}><td className="dim">{k}</td>{roles.map((r) => <td key={r} style={{ padding: '0 8px' }}>{v.sides[r].parts?.[j]}</td>)}</tr>)}</tbody></table>}
      {v.why && <div className="dim">{v.why}</div>}
    </div>;
  };
  // D2 (Thorough): every round's totals in one board, the verdict last.
  const board = (n: number): ReactNode => {
    const e = chat.entries[n], roles = rolesOf(n);
    const rows = e.answers.filter((a) => isJudgeTurn(a) && a.state === 'done').map((a) => ({ a, v: scoresOf(n, a) }));
    if (chat.judging !== 'thorough' || !rows.length) return null;
    return <details style={{ margin: '6px 0', fontSize: 12 }}><summary className="src">▦ Scoreboard</summary>
      <table style={{ borderCollapse: 'collapse', marginTop: 4 }}><tbody>
        <tr><td /> {roles.map((r) => <td key={r} style={{ padding: '0 10px' }}><b>{r}</b></td>)}</tr>
        {rows.map(({ a, v }) => <tr key={`${a.role}${a.round}`}><td className="dim">{a.role === 'Judge' ? 'Verdict' : `Round ${a.round}`}</td>{roles.map((r) => <td key={r} style={{ padding: '0 10px' }} title={v?.sides[r]?.parts ? CRITERIA.map((k, j) => `${k} ${v.sides[r].parts?.[j]}`).join(' · ') : undefined}>{v ? v.sides[r]?.total : '⚑'}</td>)}</tr>)}
      </tbody></table></details>;
  };
  // The owner's 1–5 ★ rating closes a question.
  const rateRow = (n: number): ReactNode => {
    const e = chat.entries[n];
    if (!e.answers.length || !e.answers.every((a) => a.state === 'done' || a.state === 'error')) return null;
    const rate = async (v: number | null) => { try { onChat((await ws.rate(chat.id, n, v)).chat); } catch (x) { setErr(x instanceof Error ? x.message : String(x)); } };
    return <div data-guide="ch-rating" style={{ fontSize: 13, margin: '-6px 0 14px' }}>
      <span className="dim">Rate this run: </span>
      {[1, 2, 3, 4, 5].map((k) => <span key={k} role="button" aria-label={`${k} star${k > 1 ? 's' : ''}`} style={{ cursor: 'pointer', color: '#ffd15a' }} onClick={() => rate(e.rating === k ? null : k)}>{(e.rating ?? 0) >= k ? '★' : '☆'}</span>)}
      {/* Phase 7a (PJ-5): a local model proposes 0–3 lessons from this question; they wait in Settings → Memory. */}
      {e.answers.some((a) => a.state === 'done' && a.kind !== 'you') && <span className="tbtn" data-guide="ch-lessons" style={{ marginLeft: 10, fontSize: 11 }} onClick={drafting === n ? undefined : async () => {
        setDrafting(n);
        try { const r = await memoryApi.draft(chat.id, n); setLessonNote(r.drafts.length ? `✦ ${r.drafts.length} lesson draft${r.drafts.length === 1 ? '' : 's'} waiting in Settings → Memory: keep, edit or bin them there.` : '✦ The local model found nothing worth a lesson in this question.'); }
        catch (x) { setErr(x instanceof Error ? x.message : String(x)); } finally { setDrafting(null); }
      }}>{drafting === n ? 'Drafting… (waits its turn on the machine)' : '✦ Draft lessons (local)'}</span>}
      {lessonNote && <div className="dim" style={{ fontSize: 11.5 }}>{lessonNote}</div>}
    </div>;
  };
  // Phase 5a (EC-3 B, EC-7 B): after a debate round, the owner reviews it before the next one (unless "automatic").
  const reviewCard = (n: number, r: number): ReactNode => {
    const e = chat.entries[n];
    if (chat.mode !== 'debate' || chat.review === 'auto' || e.reviews?.[r]) return null;
    const mine = e.answers.filter((a) => a.role !== 'Judge' && a.round === r), later = e.answers.filter((a) => a.round > r || a.role === 'Judge');
    if (!mine.length || !mine.every((a) => a.state === 'done' || a.state === 'error') || !later.length || later.some((a) => a.state !== 'pending' && a.state !== 'paste')) return null;
    const k = `${n}:${r}`, f = rv[k] ?? { steer: '', swap: {}, drop: [], add: [] };
    const set = (x: Partial<typeof f>) => setRv((o) => ({ ...o, [k]: { ...f, ...x } }));
    const seatsNow = chat.slots.map((s, i) => ({ s, id: s.seat ?? `s${i + 1}` }));
    const pick = (key: string, role: string) => { const ai = ais.find((x) => x.key === key); return ai ? slotOf(ai, role, ai.models?.[0]) : null; };
    const go = async () => {
      const swap = seatsNow.filter(({ s, id }) => f.swap[id] && f.swap[id] !== s.key).map(({ s, id }) => ({ seat: id, slot: pick(f.swap[id], s.role) })).filter((x): x is { seat: string; slot: NonNullable<ReturnType<typeof pick>> } => !!x.slot);
      const add = f.add.map((key, j) => pick(key, j % 2 ? 'Against' : 'For')).filter((x): x is NonNullable<ReturnType<typeof pick>> => !!x);
      try { onChat((await ws.review(chat.id, n, { round: r, steer: f.steer, ...(swap.length ? { swap } : {}), ...(f.drop.length ? { drop: f.drop } : {}), ...(add.length ? { add } : {}) })).chat); } catch (x) { setErr(x instanceof Error ? x.message : String(x)); }
    };
    const sel = { background: 'transparent', color: 'inherit', border: '1px solid var(--ln)', font: 'inherit' } as const;
    return <div className="card" data-guide="ch-review" style={{ borderColor: 'var(--mg)', margin: '8px 0' }}>
      <b className="pk">Round {r} review</b> <span className="dim">· {r < chat.rounds ? `round ${r + 1}` : 'the verdict'} waits for you · edit any answer above with ✎ Fix capture (the original is kept)</span>
      {(() => { const sc = mine.find((a) => a.role === 'Score'), v = sc && scoresOf(n, sc); return sc ? <div style={{ fontSize: 12, marginTop: 4 }}>{v ? <>Round {r} · {totalsLine(v)}{v.why && <span className="dim"> · {v.why}</span>}</> : <span className="warn">⚑ the round score didn't fit the scoring sheet</span>}</div> : null; })()}
      {mine.filter((a) => a.state === 'error').map((a) => { const i = e.answers.indexOf(a); return <div key={i} style={{ fontSize: 12, marginTop: 4 }}><span className="pk">{a.label} · {a.role}: {a.skipped ? 'skipped' : a.error}</span> <span className="btn gh" onClick={() => redo(n, i)}>↻ Redo</span>{!a.skipped && <span className="btn gh" onClick={() => skip(n, i)}>⤼ Skip this seat</span>}</div>; })}
      <textarea className="pv" rows={2} style={{ marginTop: 6 }} placeholder={`Note for ${r < chat.rounds ? `round ${r + 1}` : 'the judge'} (goes into every prompt), optional`} value={f.steer} onChange={(ev) => set({ steer: ev.target.value })} aria-label="Note for the next round" />
      {r < chat.rounds && <div style={{ fontSize: 12, marginTop: 6 }}>Line-up for the rounds still to come:{' '}
        {seatsNow.map(({ s, id }) => <span key={id} style={{ marginRight: 10 }}>{s.role}: <select style={sel} aria-label={`AI for ${id}`} value={f.swap[id] ?? s.key} onChange={(ev) => set({ swap: { ...f.swap, [id]: ev.target.value } })}>{!ais.some((a) => a.key === s.key) && <option value={s.key}>{s.label}</option>}{ais.map((a) => <option key={a.key} value={a.key}>{a.n}</option>)}</select>{' '}
          <label><input type="checkbox" checked={f.drop.includes(id)} onChange={(ev) => set({ drop: ev.target.checked ? [...f.drop, id] : f.drop.filter((x) => x !== id) })} /> drop</label></span>)}
        <select style={sel} aria-label="Add a seat" value="" onChange={(ev) => { if (ev.target.value) set({ add: [...f.add, ev.target.value] }); }}><option value="">＋ Add a seat…</option>{ais.map((a) => <option key={a.key} value={a.key}>{a.n}</option>)}</select>
        {f.add.length > 0 && <span className="dim"> · adding {f.add.length} <span className="src" onClick={() => set({ add: [] })}>undo</span></span>}
        <div className="dim" style={{ fontSize: 11 }}>A changed line-up marks this chat "mixed line-up" (left out of model comparisons).</div></div>}
      <div className="acts" style={{ marginTop: 6 }}><span className="btn pri" onClick={go}>{r < chat.rounds ? `Continue to round ${r + 1} ▶` : 'Continue to the verdict ▶'}</span></div>
    </div>;
  };
  const entryView = (e: Chat['entries'][number], n: number): ReactNode => {
    const idx = e.answers.map((_, i) => i);
    if (chat.mode === 'single') return (
      <div className="nb" key={n}><div className="cell"><h5>You · Q{n + 1}</h5>{e.q}<AttachedNote files={e.files} passed={e.passed} /></div>
        {idx.map((i) => { const a = e.answers[i]; return <div key={i} id={`tile-${n}-${i}`} className={`cell${a.kept ? ' k' : ''}`} style={a.state === 'paste' ? { borderLeftColor: 'var(--am)' } : undefined}><h5 style={a.state === 'paste' ? { color: 'var(--am)' } : undefined}>{a.kept ? '★ kept · ' : ''}{icn(a.kind)} {a.label} · answer to Q{n + 1}</h5>{sentence(n, i)}{spot(n, i)}</div>; })}</div>);
    if (chat.mode === 'duel') return (
      <div key={n} style={{ marginBottom: 14 }}><div className="q">You · turn {n + 1} · {e.q}<AttachedNote files={e.files} passed={e.passed} /></div>
        <div className="lanes" style={{ height: 'auto' }}>{idx.map((i) => { const a = e.answers[i]; return <div className="lane" key={i}><div className="lh" style={{ color: color(a.key) }}>{a.role} · {icn(a.kind)} {a.label}</div>{U(n, i, `turn ${n + 1}`)}</div>; })}</div></div>);
    if (chat.mode === 'debate') {
      const rounds = [...new Set(e.answers.filter((a) => a.role !== 'Judge').map((a) => a.round))], judge = idx.find((i) => e.answers[i].role === 'Judge');
      const score = (r: number) => idx.find((i) => e.answers[i].role === 'Score' && e.answers[i].round === r);
      const now = rounds.find((r) => e.answers.some((a) => a.round === r && a.role !== 'Judge' && a.state !== 'done'));
      return (
        <div key={n} style={{ marginBottom: 14 }}><div className="q">You · {e.q}<AttachedNote files={e.files} passed={e.passed} /></div>
          {rounds.map((r) => <div key={r}><div className="rl">ROUND {r}{r === now ? ' · now' : ''}</div><div className="mon" style={{ gridTemplateColumns: '1fr 1fr' }}>{idx.filter((i) => e.answers[i].round === r && !isJudgeTurn(e.answers[i])).map((i) => U(n, i, e.answers[i].role))}</div>{score(r) !== undefined && <div className="mon">{U(n, score(r) as number, `round ${r} score`)}</div>}{reviewCard(n, r)}</div>)}
          <div className="rl">VERDICT</div><div className="mon">{judge !== undefined ? U(n, judge, 'Judge') : <div className="u" style={{ borderTopColor: '#e8fffd' }}><div className="uh" style={{ color: '#e8fffd' }}>Judge · <span className="dim">you</span></div><span className="dim">{now ? `⧗ after round ${rounds.at(-1)} · judge: you` : 'Your call: ★ keep the side you agree with.'}</span></div>}</div>{board(n)}</div>);
    }
    if (chat.mode === 'recipe') return (
      <div key={n} style={{ marginBottom: 14 }}><div className="q">You · {e.q}<AttachedNote files={e.files} passed={e.passed} /></div>
        <div className="stg" style={{ height: 'auto' }}>{idx.map((i) => <div key={i} style={{ display: 'contents' }}>{i > 0 && <span className="arr">➜</span>}<div style={{ flex: 1, minWidth: 0, display: 'flex' }}>{U(n, i, `stage ${i + 1} · ${e.answers[i].role}`)}</div></div>)}</div></div>);
    return (
      <div key={n} style={{ marginBottom: 14 }}><div className="q">You · Q{n + 1} · {e.q}{e.ask && <details style={{ fontSize: 11 }}><summary className="dim" style={{ cursor: 'pointer' }}>The answer shape asked for</summary><pre style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{e.ask}</pre></details>}<AttachedNote files={e.files} passed={e.passed} /></div>
        <div className="mon" style={{ gridTemplateColumns: '1fr 1fr' }}>{idx.map((i) => U(n, i, ''))}</div></div>);
  };
  const view = chat.entries.map((e, n) => <Fragment key={n}>{entryView(e, n)}{rateRow(n)}</Fragment>);

  const lastN = chat.entries.length - 1;
  // EC-6 A: after an unplanned restart, one banner with one line per affected turn; nothing re-runs without a click.
  const hit = chat.entries.flatMap((e, n) => e.answers.map((a, i) => ({ a, n, i }))).filter(({ a }) => a.restartAt && (a.state === 'error' || (a.state === 'paste' && !!a.error)));
  const restartBanner = hit.length && !hideRestart ? (
    <div className="q" role="status" data-guide="ch-restart" style={{ border: '1px solid #ff9cf7', padding: '8px 12px', color: 'var(--tx)' }}>
      <b className="pk">NexusHub restarted at {new Date(hit[0].a.restartAt as string).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.</b> Nothing re-runs without your click.
      {hit.map(({ a, n, i }) => <div key={`${n}:${i}`} style={{ fontSize: 12.5, marginTop: 4 }}>{a.label} · {a.role}{chat.mode === 'debate' ? ` · round ${a.round}` : ''}{chat.entries.length > 1 ? ` · Q${n + 1}` : ''}: {a.state === 'paste'
        ? <>its terminal ended. Paste its answer under ⋯ on its tile.</>
        : <>interrupted. <span className="btn gh" onClick={() => redo(n, i)}>↻ Redo{a.kind === 'cloud' ? ' (uses quota)' : ''}</span></>}</div>)}
      <div className="acts" style={{ marginTop: 4 }}><span className="btn gh" onClick={() => setHideRestart(true)}>Hide</span></div>
    </div>) : null;
  const sending = !!busy;
  const send = async () => {
    const q = follow.trim();
    if (!q || tooLong(files)) return;
    try { const c = (await ws.ask(chat.id, q, toSend(files))).chat; setFollow(''); setFiles([]); onChat(c); run(c.id, c.entries.length - 1); reload(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  const rename = async () => {
    if (!renaming?.trim()) return;
    try { onChat((await ws.rename(chat.id, renaming)).chat); setRenaming(null); reload(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  // The 📁 pane: the project's folder (its files and the saved answers), opened from 📁 Files or 📎 Attach.
  const side = panel === 'ws' && project ? (
    <div style={{ borderLeft: '1px solid var(--ln)', display: 'grid', gridTemplateRows: '30px minmax(0,1fr)', gridTemplateColumns: 'minmax(0,1fr)', minHeight: 0, minWidth: 0 }}>
      <div className="tt" style={{ display: 'flex', gap: 12, padding: '5px 10px', fontSize: 11, borderBottom: '1px solid var(--ln)', alignItems: 'center' }}><span title={project.folder} style={{ color: 'var(--cy)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0 }}>📁 Workspace · {project.folder || '—'}</span><button style={{ marginLeft: 'auto', color: '#ff9cf7', fontSize: 11, padding: '1px 6px', whiteSpace: 'nowrap' }} onClick={() => setPanel('none')}>📁 ✕ close</button></div>
      <div style={{ padding: 14, overflow: 'auto' }}><ProjectFiles key={project.id} project={project} picked={files} stamp={Object.keys(savedTo).length} onAttach={(x) => setFiles([...files.filter((f) => f.path !== x.path), x])} /></div>
    </div>
  ) : null;

  return (
    <div className="m-chat" style={{ display: 'contents' }}>
      <div style={{ display: 'grid', gridTemplateColumns: `minmax(0,1fr)${side ? ' clamp(280px,38vw,560px)' : ''}`, minHeight: 0, minWidth: 0 }}>
        <div className={`main${side ? ' wraptop' : ''}`} style={{ gridTemplateColumns: 'minmax(0,1fr)', gridTemplateRows: `${side ? 'minmax(44px,auto)' : '44px'} minmax(0,1fr) ${files.length ? 'auto ' : ''}58px` }}>
          <Top>
            {project && <><a style={{ color: 'var(--cy)', cursor: 'pointer' }} onClick={() => nav(`/chats/p/${project.id}`)}>◂ {project.name}</a><span className="dim">›</span></>}
            {renaming === null ? <b style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 380 }}>{chat.title}</b>
              : <><input className="chip" autoFocus value={renaming} onChange={(e) => setRenaming(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') rename(); if (e.key === 'Escape') setRenaming(null); }} aria-label="New title" style={{ background: 'transparent', color: 'var(--tx)', font: 'inherit', width: 260 }} />
                <button className="chip" onClick={rename}>✓ Save</button><button className="chip" onClick={() => setRenaming(null)}>Cancel</button></>}
            <span className="chip">{M.ic} {M.l} · {M.view}{project ? '' : ' · standalone'}</span>
            <span className="chip" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 300 }}>{chat.slots.map((s) => `${icn(s.kind)} ${s.label}`).join(' · ')}</span>
            <span style={{ flex: 1 }} />
            {chat.mode === 'debate' && <label className="chip" data-guide="ch-review-mode" title="Phase 5a: pause after each round so you can review it">Round review:{' '}
              <select aria-label="Round review" value={chat.review ?? 'each'} style={{ background: 'transparent', color: 'inherit', border: 'none', font: 'inherit' }}
                onChange={async (e) => { try { onChat((await ws.setReview(chat.id, e.target.value as 'each' | 'auto')).chat); } catch (x) { setErr(x instanceof Error ? x.message : String(x)); } }}>
                <option value="each">each round</option><option value="auto">automatic</option>
              </select></label>}
            {chat.recipe && <span className="chip" data-guide="ch-recipe" title="Phase 6a: this chat runs a copy of this recipe version">⛓ {chat.recipe.title} · {chat.recipe.label}</span>}
            {chat.mode === 'debate' && chat.judge && <label className="chip" data-guide="ch-judging" title="Phase 5b: Standard scores each side after every round from round 2; Thorough scores every criterion after every round (more judge turns)">Judging:{' '}
              <select aria-label="Judging level" value={chat.judging ?? 'standard'} style={{ background: 'transparent', color: 'inherit', border: 'none', font: 'inherit' }}
                onChange={async (e) => { try { onChat((await ws.setJudging(chat.id, e.target.value as 'standard' | 'thorough')).chat); } catch (x) { setErr(x instanceof Error ? x.message : String(x)); } }}>
                <option value="standard">Standard</option><option value="thorough">Thorough</option>
              </select></label>}
            <label className="chip" data-guide="ch-context" title="Phase 4: how much of the earlier answers each later turn is sent (summaries are written by a local model)">Earlier work:{' '}
              <select aria-label="Earlier work each turn sees" value={chat.context ?? 'full'} style={{ background: 'transparent', color: 'inherit', border: 'none', font: 'inherit' }}
                onChange={async (e) => { try { onChat((await ws.setContext(chat.id, e.target.value as 'full' | 'summary' | 'none')).chat); } catch (x) { setErr(x instanceof Error ? x.message : String(x)); } }}>
                <option value="full">full answers</option><option value="summary">summaries (local)</option><option value="none">none</option>
              </select></label>
            {project && <button className="chip" data-guide="ch-ws" aria-pressed={!!side} title="The project's folder: its files and saved answers" onClick={() => setPanel(side ? 'none' : 'ws')}>📁 Files</button>}
            {project && <CardChip project={project} chatId={chat.id} onChanged={reload} onErr={setErr} />}
            {renaming === null && <button className="chip" data-guide="ch-rename" onClick={() => setRenaming(chat.title)}>✎ Rename</button>}
            <button className="chip mv" data-guide="ch-move" onClick={onMove}>↗ Move to…</button>
          </Top>
          <div className="body"><div className="view" style={{ overflow: 'auto' }}>
            {banner}
            {restartBanner}
            {err && <div className="q" role="alert">⚠ {err}</div>}
            {lastN >= 0 && chat.entries[lastN].recipeWait && <div className="q" role="status" style={{ border: '1px solid var(--am)', padding: '6px 12px', color: 'var(--tx)' }}>⧗ {chat.entries[lastN].recipeWait}</div>}
            {project && chat.planning && <SessionReview key={chat.id} project={project} chat={chat} ais={ais} onChat={onChat} onChanged={reload} />}
            {view}
            {!chat.entries.length && <div className="dim">No questions yet. Ask one below.</div>}
            {project && <ListNote key={project.id} id={project.id} />}
          </div></div>
          {files.length > 0 && <AttachTray files={files} onChange={setFiles} ais={[...chat.slots.map((s) => `${s.label} (${s.role})`), ...(chat.judge ? [`${chat.judge.label} (judge)`] : [])]} cloud={[...new Set([...chat.slots, ...(chat.judge ? [chat.judge] : [])].filter((s) => s.kind === 'cloud').map((s) => s.label))]} />}
          <div className="composer">
            {project && <button className="chip" data-guide="ch-attach" title="Attach a file from the project's folder" aria-label="Attach a file" onClick={() => setPanel('ws')}>📎{files.length ? ` ${files.length}` : ''}</button>}
            <input className="in" data-guide="ch-q" value={follow} onChange={(e) => setFollow(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') send(); }} placeholder="Ask a follow-up…" aria-label="Ask a follow-up"
              style={{ background: 'transparent', color: 'var(--tx)', font: 'inherit', outline: 'none' }} />
            <button className="chip" data-guide="ch-send" disabled={sending || !follow.trim() || tooLong(files)} onClick={send}>{sending ? 'Answering…' : 'Send ▸'}</button>
          </div>
        </div>
        {side}
      </div>
    </div>
  );
}
