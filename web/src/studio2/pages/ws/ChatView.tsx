import { Fragment, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { cli, cliOf, isTerm, seatSlot, TERM, turnLabel, ws, type LineupLane, type Answer, type Chat, type TermToolName } from '../../api/workspace';
import { Term } from './Term';
import { NotBuilt, Top } from '../../frame';
import { CRITERIA, icn, isJudgeTurn, MODES, promptFor, readScores, ready, SIGN_OFF, slotOf, status, totalsLine, type AI, type Project } from './shared';

// Existing chat (spec: Existing chat FINAL; mockup existing-chat-final.html): the view follows the run type (Single →
// Notebook, Duel → Lanes, Debate / Ask all → Mondrian, Recipe → stages) with the E4 slim run strip on the right.
// Local answers are real. A cloud AI's spot shows the prompt NexusHub built (✎ Edit before it goes; owner, 23 Nov).
// Claude, Gemini and Kimi answer through their CLI on ▶ Send (or by themselves after the Ready check when the chat
// sends automatically), with the CLI's output shown live. Qwen Code's spot is a live terminal you drive: NexusHub
// types the start command and the prompt, you press Enter, and the answer file in the task folder is picked up.
const TOOL: Record<string, string> = { 'cloud:alibaba': 'Qwen Code', 'cloud:claude': 'Claude Code', 'cloud:gemini': 'Antigravity', 'cloud:kimi': 'Kimi Code' };
const nb = { opacity: 0.5, cursor: 'not-allowed' } as const;
/** Tokens as recorded: "412 out · 1230 in (measured)", "(attributed by time)", or "—" when nothing was recorded. */
const tokensText = (a: Answer) => typeof a.tokens !== 'number' ? '—'
  : `${a.tokens} out${typeof a.tokensIn === 'number' ? ` · ${a.tokensIn} in` : ''} (${a.tokenSource === 'attributed' ? 'attributed by time' : 'measured'})`;

type Props = { lanes?: LineupLane[]; chat: Chat; project?: Project; ais: AI[]; busy?: string; live: Record<string, { out: string; id: string }>; started: boolean; sendCli: (id: string, n: number, i: number) => void; startAuto: (id: string, n: number) => void; banner: ReactNode; onChat: (c: Chat) => void; run: (id: string, n: number) => void; onMove: () => void; reload: () => void };
export function ChatView({ lanes = [], chat, project, ais, busy, live, started, sendCli, startAuto, banner, onChat, run, onMove, reload }: Props) {
  const nav = useNavigate();
  const [panel, setPanel] = useState<'slim' | 'cards' | 'ws'>('slim');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [follow, setFollow] = useState('');
  const [edit, setEdit] = useState<Record<string, string>>({}); // "n:i:prompt" / "n:i:text" → draft
  const [paste, setPaste] = useState<Record<string, string>>({});
  const [err, setErr] = useState('');
  const [terms, setTerms] = useState<Record<string, { id: string; tool: TermToolName }>>({}); // this chat's terminals, one per seat
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [look, setLook] = useState('');
  // Phase 5a: the round-review card's draft per "entry:round", and which edited answers show their original.
  const [rv, setRv] = useState<Record<string, { steer: string; swap: Record<string, string>; drop: string[]; add: string[] }>>({});
  const [orig, setOrig] = useState<Record<string, boolean>>({});
  const color = (k: string) => ais.find((a) => a.key === k)?.c ?? (k.startsWith('cloud:') ? '#ffd15a' : '#5affc0');
  const save = async (n: number, i: number, b: Partial<Answer>) => { try { setErr(''); onChat((await ws.answer(chat.id, n, i, b)).chat); return true; } catch (e) { setErr(e instanceof Error ? e.message : String(e)); return false; } };
  const draft = (k: string, v: string | undefined) => setEdit((o) => { const x = { ...o }; if (v === undefined) delete x[k]; else x[k] = v; return x; });
  const copy = (t: string) => { navigator.clipboard?.writeText(t).catch(() => {}); };
  const M = MODES[chat.mode];
  // Step 1 (owner, 24 Nov): turns typed into an owner-driven terminal, waiting for the answer file (picked up by itself).
  const [sent, setSent] = useState<Record<string, { term: string; label: string; mode: 'start' | 'pointer' | 'launch'; at: number; name: string; late?: boolean }>>({});
  // Phase 3a: the server picks typed turns' answers up from the seat folder (survives a closed tab).
  /** ⤓ Type it in: open the tool's terminal if needed, then type its start command carrying this prompt (tool not
   *  running) or a one-line pointer to the prompt file (tool running). The owner presses Enter. */
  const typeTurn = async (n: number, i: number) => {
    const a = chat.entries[n].answers[i], tt = cliOf(a.key);
    if (!isTerm(tt) || !a.prompt) return;
    try {
      setErr('');
      const sk = a.seat ?? tt, id = terms[sk]?.id ?? (await cli.openTerminal(chat.id, tt, a.seat)).terminal.id;
      if (!terms[sk]) setTerms((x) => ({ ...x, [sk]: { id, tool: tt } }));
      const model = seatSlot(chat, a)?.model;
      const label = turnLabel(a, n), r = await cli.turn(id, label, a.prompt, model);
      setSent((x) => ({ ...x, [`${n}:${i}`]: { term: id, label, mode: r.mode, at: Date.now(), name: TERM[tt].name } }));
      await save(n, i, { sentAt: new Date().toISOString() });
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };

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
        {a.summary && <div className="dim" style={{ fontSize: 11, marginTop: 2 }} title={a.summary.text}>Summary for later turns (by {a.summary.by}): {a.summary.text.length > 160 ? `${a.summary.text.slice(0, 160)}…` : a.summary.text}</div>}
        <div className="acts" style={{ marginTop: 6 }}>
          <span className="btn gh" data-guide={n === 0 && i === 0 ? 'ch-keep' : undefined} aria-pressed={a.kept} onClick={() => save(n, i, { kept: !a.kept })}>{a.kept ? '★ kept' : '☆ Keep'}</span>
          <span className="btn gh" onClick={() => draft(ek, a.text ?? '')}>✎ Fix capture</span>
          <span className="btn gh" onClick={async () => { if (await save(n, i, { state: a.kind === 'cloud' ? 'paste' : 'pending', text: '', by: null, ms: null, machine: '', error: '', kept: false, tokens: null, tokensIn: null, tokenSource: null })) run(chat.id, n); }}>↻ Redo</span>
          <span className="btn gh" onClick={() => copy(a.text ?? '')}>⧉ Copy</span>
          {project && <span className="btn gh" onClick={() => nav(`/chats/new?project=${project.id}&q=${encodeURIComponent((a.text ?? '').slice(0, 300))}`)}>⤴ Spin off a thread</span>}
        </div></>;
    }
    if (a.state === 'error') return <><div style={{ color: '#ff9cf7' }}>⚠ {a.error}</div><div className="acts" style={{ marginTop: 6 }}><span className="btn gh" onClick={async () => { if (await save(n, i, { state: 'pending', error: '' })) run(chat.id, n); }}>↻ Redo</span></div></>;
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
    const pk = `${key}:prompt`, tl = cliOf(a.key), lv = live[`${chat.id}:${key}`], tt = isTerm(tl) ? tl : null, term = tt ? terms[a.seat ?? tt]?.id : undefined;
    if (lv) return <><div className="dim" style={{ fontSize: 11 }}>⧗ {tool} is answering · its output, live:</div>
      <pre className="pv" data-guide="ch-live" style={{ maxHeight: 220, overflow: 'auto', fontFamily: 'JetBrains Mono, monospace', fontSize: 11, background: '#020608' }}>{lv.out || '…starting'}</pre>
      <div className="acts"><span className="btn gh" onClick={() => ws.stop(chat.id, n, i).then((r) => onChat(r.chat)).catch(() => {})}>■ Stop</span></div></>;
    if (edit[pk] !== undefined) return <><div className="dim" style={{ fontSize: 11 }}>Editing · only changes this turn</div><textarea className="pv" rows={4} value={edit[pk]} onChange={(e) => draft(pk, e.target.value)} aria-label="Edit the prompt" />
      <div className="acts"><span className="btn pri" onClick={async () => { if (await save(n, i, { prompt: edit[pk] })) draft(pk, undefined); }}>✓ Done</span><span className="btn gh" onClick={() => draft(pk, promptFor(chat, n, i, project))}>↺ Reset to original</span><span className="btn gh" onClick={() => draft(pk, undefined)}>Cancel</span></div></>;
    return <>
      {a.state === 'paste' && a.error && <div className="warn" style={{ fontSize: 12, marginBottom: 4 }}>⚠ {a.error}</div>}
      <div className="dim" style={{ fontSize: 11 }}>Prompt NexusHub will paste{project ? <span style={{ color: 'var(--cy)' }}> (project brief added as background ✓)</span> : null}:</div>
      <div className="pv">{a.prompt}</div>
      <div className="acts">
        {tl && !tt && <span className="btn pri" data-guide="ch-send-cli" onClick={() => sendCli(chat.id, n, i)}>▶ Send to {tool}</span>}
        {tt && <span className="btn pri" data-guide="ch-paste" onClick={() => typeTurn(n, i)}>⤓ Type it into {tool}</span>}
        <span className="btn gh" onClick={() => draft(pk, a.prompt ?? '')}>✎ Edit</span>
        <span className="btn gh" onClick={() => copy(a.prompt ?? '')}>⧉ Copy</span>
      </div>
      {tt && term && <>
        <div className="acts" style={{ marginTop: 6 }}>
          {sent[key] ? <span className="warn" data-guide="ch-wait">{sent[key].mode === 'start' ? `Typed ${tool}'s start command with this turn: press Enter in the terminal.` : sent[key].mode === 'launch' ? `Typed the command that starts ${tool} (it can't take the turn at start): press Enter, then ⤓ Type it in again.` : 'Typed a one-line pointer to the prompt file: press Enter in the terminal.'} {sent[key].late ? `Still no answer file. If ${tool} answered on screen, paste it below.` : 'The answer is picked up by itself once saved.'}</span>
            : <span className="dim" style={{ fontSize: 11 }}>NexusHub types; you press Enter, always.</span>}
          <span className="btn gh" data-guide="ch-get" onClick={async () => { const r = await cli.answer(term, turnLabel(a, n), sent[key]?.at); if (r.text) { if (await save(n, i, { state: 'done', text: r.text, by: 'model', machine: `${TERM[tt].name} (you pressed Enter)`, tokens: r.usage?.outputTokens ?? null, tokensIn: r.usage?.inputTokens ?? null, tokenSource: r.usage ? 'attributed' : null })) run(chat.id, n); } else setLook(`No finished answer file yet (${r.file}).`); }}>⇣ Check now</span>
        </div>
        {look && <div className="dim" style={{ fontSize: 11 }}>{look}</div>}
        <Term id={term} /></>}
      <textarea className="pv" rows={3} style={{ marginTop: 8 }} placeholder={`Or paste ${tool}'s answer here yourself…`} value={paste[key] ?? ''} onChange={(e) => setPaste((p) => ({ ...p, [key]: e.target.value }))} aria-label="Paste the answer" />
      <div className="acts"><span className="btn pri" onClick={async () => { const t = (paste[key] ?? '').trim(); if (t && await save(n, i, { state: 'done', text: t, by: 'pasted' })) { setPaste((p) => ({ ...p, [key]: '' })); run(chat.id, n); } }}>⇣ Save the pasted answer</span></div>
      <div className="strip">{tt ? `⌨ one ${tool} terminal per chat, in its task folder · you start ${tool} and press Enter` : `☁ ${tool} answers in one-prompt mode in this chat's task folder · ✎ edit the prompt first if you like`}</div></>;
  };
  const U = (n: number, i: number, lab: string) => {
    const a = chat.entries[n].answers[i], c = color(a.key);
    return <div key={`${n}:${i}`} className={`u${a.state === 'paste' && a.prompt ? ' act' : ''}`} style={{ borderTopColor: c }}><div className="uh" style={{ color: c }}>{icn(a.kind)} {a.label}{lab && <> · <span className="dim">{lab}</span></>}</div>{sheet(n, i)}{spot(n, i)}</div>;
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
      <div className="nb" key={n}><div className="cell"><h5>You · Q{n + 1}</h5>{e.q}</div>
        {idx.map((i) => { const a = e.answers[i]; return <div key={i} className={`cell${a.kept ? ' k' : ''}`} style={a.state === 'paste' ? { borderLeftColor: 'var(--am)' } : undefined}><h5 style={a.state === 'paste' ? { color: 'var(--am)' } : undefined}>{a.kept ? '★ kept · ' : ''}{icn(a.kind)} {a.label} · answer to Q{n + 1}</h5>{spot(n, i)}</div>; })}</div>);
    if (chat.mode === 'duel') return (
      <div key={n} style={{ marginBottom: 14 }}><div className="q">You · turn {n + 1} · {e.q}</div>
        <div className="lanes" style={{ height: 'auto' }}>{idx.map((i) => { const a = e.answers[i]; return <div className="lane" key={i}><div className="lh" style={{ color: color(a.key) }}>{a.role} · {icn(a.kind)} {a.label}</div>{U(n, i, `turn ${n + 1}`)}</div>; })}</div></div>);
    if (chat.mode === 'debate') {
      const rounds = [...new Set(e.answers.filter((a) => a.role !== 'Judge').map((a) => a.round))], judge = idx.find((i) => e.answers[i].role === 'Judge');
      const score = (r: number) => idx.find((i) => e.answers[i].role === 'Score' && e.answers[i].round === r);
      const now = rounds.find((r) => e.answers.some((a) => a.round === r && a.role !== 'Judge' && a.state !== 'done'));
      return (
        <div key={n} style={{ marginBottom: 14 }}><div className="q">You · {e.q}</div>
          {rounds.map((r) => <div key={r}><div className="rl">ROUND {r}{r === now ? ' · now' : ''}</div><div className="mon" style={{ gridTemplateColumns: '1fr 1fr' }}>{idx.filter((i) => e.answers[i].round === r && !isJudgeTurn(e.answers[i])).map((i) => U(n, i, e.answers[i].role))}</div>{score(r) !== undefined && <div className="mon">{U(n, score(r) as number, `round ${r} score`)}</div>}{reviewCard(n, r)}</div>)}
          <div className="rl">VERDICT</div><div className="mon">{judge !== undefined ? U(n, judge, 'Judge') : <div className="u" style={{ borderTopColor: '#e8fffd' }}><div className="uh" style={{ color: '#e8fffd' }}>Judge · <span className="dim">you</span></div><span className="dim">{now ? `⧗ after round ${rounds.at(-1)} · judge: you` : 'Your call: ★ keep the side you agree with.'}</span></div>}</div>{board(n)}</div>);
    }
    if (chat.mode === 'recipe') return (
      <div key={n} style={{ marginBottom: 14 }}><div className="q">You · {e.q}</div>
        <div className="stg" style={{ height: 'auto' }}>{idx.map((i) => <div key={i} style={{ display: 'contents' }}>{i > 0 && <span className="arr">➜</span>}<div style={{ flex: 1, minWidth: 0, display: 'flex' }}>{U(n, i, `stage ${i + 1} · ${e.answers[i].role}`)}</div></div>)}</div></div>);
    return (
      <div key={n} style={{ marginBottom: 14 }}><div className="q">You · Q{n + 1} · {e.q}</div>
        <div className="mon" style={{ gridTemplateColumns: '1fr 1fr' }}>{idx.map((i) => U(n, i, ''))}</div></div>);
  };
  const view = chat.entries.map((e, n) => <Fragment key={n}>{entryView(e, n)}{rateRow(n)}</Fragment>);

  // Ready check (owner, 23 Nov): with "send automatically", the CLIs wait until you have checked each one.
  const seats = [...chat.slots, ...(chat.judge ? [chat.judge] : [])].filter((s) => cliOf(s.key));
  const lastN = chat.entries.length - 1;
  const pendingCli = lastN >= 0 && chat.entries[lastN].answers.some((x) => cliOf(x.key) && x.state !== 'done');
  const gate = chat.autoSend && !started && seats.length > 0 && pendingCli ? (
    <div className="q" data-guide="ch-ready" style={{ border: '1px solid var(--mg)', padding: '8px 12px', color: 'var(--tx)' }}>
      <b style={{ color: '#ff9cf7' }}>Ready check</b> · this chat sends CLI prompts automatically. Tick each one when it is set:
      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', margin: '6px 0' }}>{seats.map((s) => <label key={s.key} style={{ color: color(s.key) }}><input type="checkbox" checked={!!checked[s.key]} onChange={(e) => setChecked((r) => ({ ...r, [s.key]: e.target.checked }))} /> {s.label}{isTerm(cliOf(s.key)) ? ' (you press Enter)' : ''}</label>)}</div>
      <span className="btn pri" style={seats.every((s) => checked[s.key]) ? undefined : nb} onClick={() => { if (seats.every((s) => checked[s.key])) startAuto(chat.id, lastN); }}>▶ Start {chat.mode === 'debate' ? 'round 1' : 'now'}</span>
    </div>
  ) : null;
  // "Your turn" strip (step 1): owner-driven turns ready to type, newest question only.
  const waitingYou = lastN >= 0 ? chat.entries[lastN].answers.map((x, i) => ({ x, i })).filter(({ x, i }) => isTerm(cliOf(x.key)) && x.state === 'paste' && !!x.prompt && ready(chat, lastN, i)) : [];
  const yourTurn = waitingYou.length ? (
    <div className="q" data-guide="ch-yourturn" style={{ border: '1px solid #ffd15a', padding: '8px 12px', color: 'var(--tx)', display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
      <b style={{ color: '#ffd15a' }}>Your turn</b>
      {waitingYou.map(({ x, i }) => {
        const s = sent[`${lastN}:${i}`];
        return <span key={i}>{x.label} · {x.role}{chat.mode === 'debate' ? ` · round ${x.round}` : ''}: {s && s.mode !== 'launch'
          ? <span className="warn">typed: press Enter in its terminal</span>
          : <>{s && <span className="warn">press Enter to start it, then </span>}<span className="btn pri" onClick={() => typeTurn(lastN, i)}>⤓ Type it in{s ? ' again' : ''}</span></>}</span>;
      })}
    </div>
  ) : null;
  const last = chat.entries.at(-1), kept = chat.entries.flatMap((e) => e.answers).filter((a) => a.kept).length;
  const sending = !!busy;
  const send = async () => {
    const q = follow.trim();
    if (!q) return;
    try { const c = (await ws.ask(chat.id, q)).chat; setFollow(''); onChat(c); run(c.id, c.entries.length - 1); reload(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  const rename = async () => {
    if (!renaming?.trim()) return;
    try { onChat((await ws.rename(chat.id, renaming)).chat); setRenaming(null); reload(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); }
  };
  const words = { pending: 'not answered yet', paste: 'waiting for your paste', running: 'answering', done: 'done', error: 'did not answer' };
  const side = panel === 'slim' ? (
    <div className="panel slim" aria-label="Run strip">
      <button title="Show the run cards" aria-label="Show the run cards" style={{ border: 0, padding: 0, fontSize: 16 }} onClick={() => setPanel('cards')}>{M.ic}</button>
      {last?.answers.map((a, i) => <span key={i} title={`${a.label}: ${words[a.state]}`} style={{ color: color(a.key) }}>{busy?.startsWith(`${chat.entries.length - 1}:`) && busy.endsWith(`:${i}`) ? '⧗' : status(a)}</span>)}
      <span title={Object.keys(terms).length ? `Terminals open: ${Object.values(terms).map((t) => TERM[t.tool].name).join(', ')}` : 'No terminal open'} style={{ opacity: Object.keys(terms).length ? 1 : 0.45 }}>⌨</span>
      {project && <button data-guide="ch-ws" title="Workspace window" aria-label="Workspace window" style={{ border: 0, padding: 0, fontSize: 16, color: 'var(--cy)' }} onClick={() => setPanel('ws')}>📁</button>}
      <span title={`${kept} kept`}>★{kept ? <small style={{ fontSize: 10 }}>{kept}</small> : null}</span>
    </div>
  ) : panel === 'cards' ? (
    <div className="panel" aria-label="Run cards">
      <div className="card"><b>Run</b> · {M.l} · {M.view}{chat.mode === 'debate' ? ` · ${chat.rounds} rounds` : ''}</div>
      {last?.answers.map((a, i) => <div className="card" key={i}><span style={{ color: color(a.key) }}>{status(a)} {icn(a.kind)} {a.label}</span> · {a.role}{chat.mode === 'debate' ? ` r${a.round}` : ''} · {words[a.state]}</div>)}
      <div className="card">⌨ Sessions · {Object.keys(terms).length ? `${Object.values(terms).map((t) => TERM[t.tool].name).join(', ')} open` : 'no terminal open'}{chat.kimiOn ? ' · Kimi on for this chat' : ''}</div>
      <button onClick={() => setPanel('slim')}>» slim strip</button>
    </div>
  ) : (
    <div style={{ borderLeft: '1px solid var(--ln)', display: 'grid', gridTemplateRows: '30px minmax(0,1fr)', minHeight: 0 }}>
      <div className="tt" style={{ display: 'flex', gap: 12, padding: '5px 10px', fontSize: 11, borderBottom: '1px solid var(--ln)', alignItems: 'center' }}><span style={{ color: 'var(--cy)' }}>📁 Workspace · {project?.folder || '—'}</span><button style={{ marginLeft: 'auto', color: '#ff9cf7', fontSize: 11, padding: '1px 6px' }} onClick={() => setPanel('slim')}>📁 ✕ close</button></div>
      <div style={{ padding: 14, color: 'var(--dim)', lineHeight: 1.6 }}>The project folder's files and the terminals working in it show here.<br /><NotBuilt what="folder files and terminals" /></div>
    </div>
  );

  return (
    <div className="m-chat" style={{ display: 'contents' }}>
      <div style={{ display: 'grid', gridTemplateColumns: `minmax(0,1fr) ${panel === 'slim' ? 70 : panel === 'cards' ? 310 : 560}px`, minHeight: 0, minWidth: 0 }}>
        <div className="main" style={{ gridTemplateRows: '44px minmax(0,1fr) 58px' }}>
          <Top>
            {project && <><a style={{ color: 'var(--cy)', cursor: 'pointer' }} onClick={() => nav(`/chats/p/${project.id}`)}>◂ {project.name}</a><span className="dim">›</span></>}
            {renaming === null ? <b style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 380 }}>{chat.title}</b>
              : <><input className="chip" autoFocus value={renaming} onChange={(e) => setRenaming(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') rename(); if (e.key === 'Escape') setRenaming(null); }} aria-label="New title" style={{ background: 'transparent', color: 'var(--tx)', font: 'inherit', width: 260 }} />
                <button className="chip" onClick={rename}>✓ Save</button><button className="chip" onClick={() => setRenaming(null)}>Cancel</button></>}
            <span className="chip">{M.ic} {M.l} · {M.view}{project ? '' : ' · standalone'}</span>
            <span className="chip" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 300 }}>{chat.slots.map((s) => `${icn(s.kind)} ${s.label}`).join(' · ')}</span>
            <span style={{ flex: 1 }} />
            {seats.some((s) => !isTerm(cliOf(s.key))) && <button className="chip" data-guide="ch-auto" aria-pressed={!!chat.autoSend} title="Owner, 23 Nov: CLI prompts can be reviewed before they go" onClick={async () => { try { onChat((await ws.setAutoSend(chat.id, !chat.autoSend)).chat); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } }}>{chat.autoSend ? '⚡ sends automatically' : '✎ you review each prompt'}</button>}
            {chat.mode === 'debate' && <label className="chip" data-guide="ch-review-mode" title="Phase 5a: pause after each round so you can review it">Round review:{' '}
              <select aria-label="Round review" value={chat.review ?? 'each'} style={{ background: 'transparent', color: 'inherit', border: 'none', font: 'inherit' }}
                onChange={async (e) => { try { onChat((await ws.setReview(chat.id, e.target.value as 'each' | 'auto')).chat); } catch (x) { setErr(x instanceof Error ? x.message : String(x)); } }}>
                <option value="each">each round</option><option value="auto">automatic</option>
              </select></label>}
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
            {renaming === null && <button className="chip" data-guide="ch-rename" onClick={() => setRenaming(chat.title)}>✎ Rename</button>}
            <button className="chip mv" data-guide="ch-move" onClick={onMove}>↗ Move to…</button>
          </Top>
          <div className="body"><div className="view" style={{ overflow: 'auto' }}>
            {banner}
            {err && <div className="q" role="alert">⚠ {err}</div>}
            {yourTurn}
            {gate}
            {view}
            {!chat.entries.length && <div className="dim">No questions yet. Ask one below.</div>}
          </div></div>
          <div className="composer">
            <input className="in" data-guide="ch-q" value={follow} onChange={(e) => setFollow(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') send(); }} placeholder="Ask a follow-up…" aria-label="Ask a follow-up"
              style={{ background: 'transparent', color: 'var(--tx)', font: 'inherit', outline: 'none' }} />
            <button className="chip" data-guide="ch-send" disabled={sending || !follow.trim()} onClick={send}>{sending ? 'Answering…' : 'Send ▸'}</button>
          </div>
        </div>
        {side}
      </div>
    </div>
  );
}
