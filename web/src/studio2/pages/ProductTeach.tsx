import { useCallback, useEffect, useState } from 'react';
import { req } from '@/lib/api';

// Ratings that teach both ways (owner, 30 Nov). Under an answer you rated: ★4–5 can join the use case's exam as a good
// example, ★1–2 as a mistake to avoid (with one lesson line for recipes). The panel: what they teach, and the exam.
const errOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
const B = ({ t, on, hot }: { t: string; on: () => void; hot?: boolean }) => <button className={hot ? 'btn' : 'btn gh'} style={{ fontSize: 11, marginTop: 0 }} onClick={on}>{t}</button>;
const WRONG: Array<[string, string, string]> = [['facts', 'wrong facts', 'Check every fact against what you were given; leave out what you are not sure of.'], ['ignored', 'ignored what was asked', 'Do everything that was asked, and nothing else.'], ['format', 'bad format', 'Keep exactly to the format that was asked for.'], ['long', 'too long', 'Keep it as short as the question needs.'], ['other', 'something else', '']];

export function TeachRow({ product, answer, onDone }: { product: string; answer: { id: string; stars: number | null; taught: 'good' | 'avoid' | 'skipped' | null }; onDone: () => void }) {
  const [err, setErr] = useState(''), [why, setWhy] = useState<string[]>([]), [note, setNote] = useState(''), [lesson, setLesson] = useState<string | null>(null);
  const n = answer.stars ?? 0, url = `/api/v1/products/${product}/gallery/answer/${answer.id}/teach`;
  const send = async (body: unknown) => { try { await req(url, { method: 'POST', body: JSON.stringify(body) }); setErr(''); onDone(); } catch (e) { setErr(errOf(e)); } };
  if (answer.taught === 'good' || answer.taught === 'avoid') return <div className="dim" style={{ fontSize: 11 }}>{answer.taught === 'good' ? '✓ good example in the exam' : '✓ mistake to avoid in the exam'}</div>;
  if (answer.taught === 'skipped' || n === 0 || n === 3) return null;
  const kept = 'It is kept until you remove it, even past the data rule.';
  if (n >= 4) return <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center', fontSize: 11, marginTop: 3 }} data-guide="pr-teach"><span className="dim">Use it as a good example in this use case’s exam? {kept}</span><B hot t="✓ Add it" on={() => void send({ kind: 'good' })} /><B t="Not this one" on={() => void send({ skip: true })} />{err && <span className="warn" role="alert">⚠ {err}</span>}</div>;
  const made = WRONG.filter(([k, , l]) => why.includes(k) && l).map(([, , l]) => l).join(' ') || note, shown = lesson ?? made;
  return <div className="cardx" style={{ fontSize: 11, padding: '4px 8px', marginTop: 3, display: 'grid', gap: 4 }} data-guide="pr-teach">
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}><b>What was wrong?</b>{WRONG.map(([k, l]) => <label key={k}><input type="checkbox" checked={why.includes(k)} onChange={() => setWhy(why.includes(k) ? why.filter((x) => x !== k) : [...why, k])} /> {l}</label>)}</div>
    <input className="inp" aria-label="What was wrong, in your words" placeholder="In your words (optional)" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
    <label className="dim">Lesson for recipes answering this use case (empty = none) <input className="inp" aria-label="Lesson" style={{ width: '100%' }} value={shown} maxLength={240} onChange={(e) => setLesson(e.target.value)} /></label>
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}><B hot t="✓ Add as a mistake to avoid" on={() => void send({ kind: 'avoid', reasons: why, note, lesson: shown })} /><B t="Not this one" on={() => void send({ skip: true })} /><span className="dim">{kept}</span></div>
    {err && <div className="warn" role="alert">⚠ {err}</div>}
  </div>;
}

type Result = { runId: string; at: string | null; good: { n: number; ok: number }; avoid: { n: number; ok: number }; judge: string | null; overruled: number } | null;
type Ex = { id: string; kind: 'good' | 'avoid'; used: boolean; by: string; question: string; answer: string; reasons: string[]; note: string | null; lesson: string | null; lessonOn: boolean };
type Use = { key: string; exam: { useCase: string; n: number } | null; examples: Ex[]; main: { provider: string; model: string; think?: string; label: string; result: Result } | null; recipes: Array<{ id: string; title: string; label: string; result: Result }>; runs: Array<{ id: string; label: string; status: string; done: number; total: number; error: string | null }> };
type Case = { id: string; kind: 'good' | 'avoid'; ok: boolean; why?: string; output?: string; error?: string; overruled?: boolean };
const score = (r: Result) => (r ? `${r.good.n ? `good ${r.good.ok} of ${r.good.n}` : 'no good examples'} · ${r.avoid.n ? `mistakes avoided ${r.avoid.ok} of ${r.avoid.n}` : 'no mistakes yet'}` : '—');

export function TeachPanel({ product, paused, seen, onChanged }: { product: string; paused: boolean; seen: string; onChanged: () => void }) {
  const [d, setD] = useState<{ gateFrom: number; reasons: Record<string, string>; useCases: Use[] } | null>(null), [err, setErr] = useState(''), [open, setOpen] = useState<string | null>(null), [cases, setCases] = useState<Case[] | null>(null);
  const load = useCallback(() => req<{ gateFrom: number; reasons: Record<string, string>; useCases: Use[] }>(`/api/v1/products/${product}/teach`).then(setD, (e) => setErr(errOf(e))), [product]);
  useEffect(() => { void load(); }, [load, seen]);
  const going = d?.useCases.some((u) => u.runs.some((r) => r.status === 'running' || r.status === 'queued'));
  useEffect(() => { if (!going) return; const t = setInterval(() => void load(), 4000); return () => clearInterval(t); }, [going, load]);
  const act = async (url: string, method: string, body?: unknown) => { try { await req(url, { method, ...(body ? { body: JSON.stringify(body) } : {}) }); setErr(''); await load(); onChanged(); return true; } catch (e) { setErr(errOf(e)); return false; } };
  const show = (id: string) => { if (open === id) return setOpen(null); setOpen(id); setCases(null); req<{ run: { cases: Case[] } }>(`/api/v1/exams/runs/${id}`).then((r) => setCases(r.run.cases), (e) => setErr(errOf(e))); };
  if (!d) return err ? <div className="warn" role="alert">⚠ {err}</div> : null;
  return <div data-guide="pr-teach-panel" style={{ marginTop: 8 }}>
    <b>What your ratings teach</b> <span className="dim">· nothing is trained on them</span>
    {err && <div className="warn" role="alert">⚠ {err}</div>}
    {!d.useCases.length && <div className="dim">Nothing yet: rate an answer ★4–5 or ★1–2 and NexusHub asks if it should join the exam.</div>}
    {d.useCases.map((u) => { const exam = u.exam, run = (target: unknown) => void act(`/api/v1/exams/${encodeURIComponent(exam!.useCase)}/runs`, 'POST', { target });
      return <div key={u.key} className="cardx" style={{ fontSize: 11, padding: '6px 8px', marginTop: 5 }}>
        <div><b>{u.key}</b> <span className="dim">· {exam?.n ?? 0} in the exam{(exam?.n ?? 0) < d.gateFrom ? ` (from ${d.gateFrom} on, a new model or recipe must not do worse than the current one on either score)` : ': a new model or recipe must not do worse on either score'}</span></div>
        {exam && u.main && <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}><span>now: <b>{u.main.label}</b> {score(u.main.result)}</span>{!paused && <B t="▶ Run" on={() => run({ kind: 'model', provider: u.main!.provider, model: u.main!.model, ...(u.main!.think ? { think: u.main!.think } : {}) })} />}{u.main.result && <B t={open === u.main.result.runId ? '▾ verdicts' : '▸ verdicts'} on={() => show(u.main!.result!.runId)} />}</div>}
        {exam && u.recipes.map((r) => <div key={r.id} style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}><span>⛓ <b>{r.title}</b> <span className="dim">{r.label}</span> {score(r.result)}</span>{!paused && <B t="▶ Run" on={() => run({ kind: 'recipe', recipeId: r.id })} />}{r.result && <B t={open === r.result.runId ? '▾ verdicts' : '▸ verdicts'} on={() => show(r.result!.runId)} />}</div>)}
        {u.runs.filter((r) => r.status !== 'done').slice(0, 2).map((r) => <div key={r.id} className={r.status === 'failed' || r.status === 'stopped' ? 'warn' : 'dim'}>{r.label}: {r.status} · {r.done} of {r.total}{r.error ? ` · ${r.error}` : ''}</div>)}
        {open && [u.main?.result, ...u.recipes.map((r) => r.result)].some((r) => r?.runId === open) && <div className="cardx" style={{ padding: '4px 8px', margin: '4px 0' }}>
          <div className="dim">Judged by {[u.main?.result, ...u.recipes.map((r) => r.result)].find((r) => r?.runId === open)?.judge ?? '—'}. Disagree? Your word counts.</div>
          {!cases ? '—' : cases.map((c) => { const e = u.examples.find((x) => x.id === c.id); return <div key={c.id} style={{ marginTop: 4 }}>
            <div>{c.error ? '⚠' : c.ok ? '✓' : '✕'} <b>{c.kind === 'good' ? 'good example' : 'mistake to avoid'}</b> · {e?.question.slice(0, 100) ?? 'removed'} <span className="dim">· {c.error ?? c.why ?? '—'}{c.overruled ? ' · overruled' : ''}</span> {!c.error && !paused && <B t={c.ok ? 'No, it fails' : 'No, it passes'} on={() => { const id = open; void act(`/api/v1/exams/runs/${id}/cases/${c.id}/overrule`, 'POST', { ok: !c.ok }).then((ok) => { if (ok) setCases((cs) => cs?.map((x) => (x.id === c.id ? { ...x, ok: !x.ok, overruled: !x.overruled } : x)) ?? cs); }); }} />}</div>
            {c.output && <div className="dim" style={{ whiteSpace: 'pre-wrap', maxHeight: 60, overflow: 'auto' }}>{c.output}</div>}</div>; })}
        </div>}
        {u.examples.map((e) => <div key={e.id} style={{ marginTop: 3, opacity: e.used ? 1 : 0.6 }}>{e.kind === 'good' ? '★ good' : '⊘ avoid'} · {e.question.slice(0, 90)} <span className="dim">{e.kind === 'avoid' ? `· ${[...e.reasons.filter((r) => r !== 'other').map((r) => d.reasons[r] ?? r), ...(e.note ? [e.note] : [])].join('; ')}` : `· by ${e.by}`}{e.used ? '' : ' · not used: you rated it differently since'}</span>
          {!paused && <> <span className="lnk" style={{ cursor: 'pointer' }} title="Remove from the exam (a copy goes to the Trash)" onClick={() => void act(`/api/v1/products/${product}/examples/${e.id}`, 'DELETE')}>✕</span></>}
          {e.lesson && <div style={{ marginLeft: 12 }}><label><input type="checkbox" disabled={paused} checked={e.lessonOn} onChange={() => void act(`/api/v1/products/${product}/examples/${e.id}`, 'PATCH', { lessonOn: !e.lessonOn })} /> lesson for recipes:</label> {e.lesson}</div>}</div>)}
      </div>; })}
  </div>;
}
