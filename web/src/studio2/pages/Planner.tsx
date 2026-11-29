import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { req } from '@/lib/api';
import { Top } from '../frame';
import { recipesApi, type RecipeRow } from '../api/recipes';
import { clock, dayStart, type PlanJob, type Slot } from '../../../../shared/planner.ts';

// Product extras step 3 (owner-approved design 29 Nov, §3; drawing area2-planner.jpg): Machines › Planner. A timeline
// per machine for today or tomorrow (quiet hours and bookings shaded), the plan with each job's size and status,
// Approve the plan / one by one, Run now, and adding a job. Nothing starts without your OK unless it is an approved
// pattern; live product calls and open chats are not planned here.
type Job = PlanJob & { size: { ms: number; learning: boolean; from: string } };
type View = { day: number; date: string; slots: Slot[]; unplaced: Array<{ jobId: string; why: string }>; approved: string[]; approvedAt: string | null;
  runs: Record<string, { start: number; end: number | null; ok: boolean | null; error: string | null }>; waiting: number; busy: Record<string, Array<[number, number]>> };
type Data = { jobs: Job[]; today: View; tomorrow: View; log: Array<{ at: string; what: string }> };
const LANES: Array<[string, string]> = [['ollama-419c', '419c'], ['ollama-macbook', 'Mac · Ollama'], ['lmstudio-macbook', 'Mac · LM Studio']];
const COL = { pattern: '#5affc0', new: '#ffd15a', learning: '#b9a6ff', run: '#9be7ff' } as const;
const errOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const repeatText = (j: PlanJob) => (!j.pattern ? 'once (next free gap)' : j.pattern.every === 'day' ? `every day at ${j.pattern.at}` : `every ${WEEK[j.pattern.weekday ?? 0]} at ${j.pattern.at}`);

export function Planner({ tabs }: { tabs: ReactNode }) {
  const [d, setD] = useState<Data | null>(null), [which, setWhich] = useState<'today' | 'tomorrow'>('tomorrow'), [err, setErr] = useState(''), [adding, setAdding] = useState(false);
  const load = useCallback(async () => { try { setD(await req<Data>('/api/v1/planner')); setErr(''); } catch (e) { setErr(errOf(e)); } }, []);
  useEffect(() => { const first = setTimeout(() => void load(), 0), t = setInterval(() => void load(), 15_000); return () => { clearTimeout(first); clearInterval(t); }; }, [load]);
  const act = async (path: string, method = 'POST', body?: unknown) => { try { await req(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) }); setErr(''); } catch (e) { setErr(errOf(e)); } await load(); };
  const v = d?.[which], jobOf = (id: string) => d?.jobs.find((j) => j.id === id);
  const lanes = LANES.filter(([p]) => p === 'ollama-419c' || p === 'ollama-macbook' || v?.slots.some((s) => s.provider === p));
  const H = (ms: number) => `${Math.max(0, Math.min(100, ((ms - dayStart(v?.day ?? 0)) / 86_400_000) * 100))}%`;
  const statusOf = (s: Slot) => { const r = v?.runs[s.jobId]; return r ? (r.end ? (r.ok ? '✓ done' : `✗ ${r.error ?? 'failed'}`) : '▶ running') : s.status === 'pattern' ? '✓ pattern · runs by itself' : v?.approved.includes(s.jobId) ? '✓ approved' : s.status === 'learning' ? '◌ learning · your OK' : '⏳ new · your OK'; };
  return (
    <>
      <Top><b>Machines</b>{tabs}
        <span style={{ display: 'inline-flex', gap: 4, marginLeft: 8 }}>{(['today', 'tomorrow'] as const).map((w) => <span key={w} className={`opt${which === w ? ' on' : ''}`} style={{ cursor: 'pointer' }} onClick={() => setWhich(w)}>{w === 'today' ? `Today${d ? ` · ${d.today.date}` : ''}` : `Tomorrow${d ? ` · ${d.tomorrow.date}` : ''}`}</span>)}</span>
        <span style={{ flex: 1 }} />{v && v.waiting > 0 && <span className="chip" style={{ color: COL.new, borderColor: COL.new }}>{v.waiting} job{v.waiting === 1 ? '' : 's'} need your OK</span>}
      </Top>
      <div className="body" style={{ overflow: 'auto', padding: 14, display: 'block' }} data-guide="planner">
        {err && <div className="warn" role="alert">⚠ {err}</div>}
        {!d || !v ? <div className="dim">—</div> : <>
          <div style={{ display: 'grid', gridTemplateColumns: '110px minmax(0,1fr)', gap: 6, fontSize: 11 }}>
            <span /><div style={{ position: 'relative', height: 16 }}>{[0, 3, 6, 9, 12, 15, 18, 21].map((h) => <span key={h} className="dim" style={{ position: 'absolute', left: `${(h / 24) * 100}%` }}>{String(h).padStart(2, '0')}:00</span>)}</div>
            {lanes.flatMap(([p, label]) => [
              <b key={`${p}l`} style={{ alignSelf: 'center' }}>{label}</b>,
              <div key={p} data-guide={p === 'ollama-419c' ? 'pl-lane' : undefined} style={{ position: 'relative', height: 64, border: '1px solid var(--ln)', background: 'rgba(0,16,22,.5)', overflow: 'hidden' }}>
                {(v.busy[p] ?? []).map(([a, b], i) => <div key={i} title={`busy ${clock(a)}–${clock(b)} (quiet hours or a booking)`} style={{ position: 'absolute', left: H(a), width: `calc(${H(b)} - ${H(a)})`, top: 0, bottom: 0, background: 'rgba(120,120,160,.25)' }} />)}
                {v.slots.filter((s) => s.provider === p).map((s) => { const j = jobOf(s.jobId), r = v.runs[s.jobId], c = r ? COL.run : COL[s.status];
                  return <div key={s.jobId} title={`${j?.name ?? s.jobId} · ${clock(s.start)}–${clock(s.end)} · ${statusOf(s)}${s.note ? ` · ${s.note}` : ''}`} style={{ position: 'absolute', left: H(s.start), width: `calc(${H(s.end)} - ${H(s.start)})`, minWidth: 4, top: 6, bottom: 6, border: `1px ${s.status === 'learning' ? 'dashed' : 'solid'} ${c}`, background: 'rgba(0,20,26,.85)', fontSize: 10.5, padding: '2px 4px', overflow: 'hidden', whiteSpace: 'nowrap' }}>{j?.after ? '↳ ' : ''}{j?.name}<div className="dim" style={{ fontSize: 9.5 }}>{clock(s.start)}</div></div>; })}
              </div>,
            ])}
          </div>
          <div className="dim" style={{ fontSize: 11, margin: '6px 0 12px 116px' }}>Shaded: quiet hours and bookings. Green = approved pattern (runs by itself) · yellow = new, needs your OK · dashed purple = learning (measured for 3 runs first) · blue = running or done.</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.6fr) minmax(0,1fr)', gap: 12 }}>
            <div className="cardx">
              <b style={{ color: 'var(--cy)' }}>{which === 'today' ? "Today's plan" : "Tomorrow's plan"}</b> <span className="dim">· {v.slots.length} job{v.slots.length === 1 ? '' : 's'}{v.approvedAt ? ` · approved ${clock(Date.parse(v.approvedAt))}` : ''}</span>
              <table className="tb2" style={{ marginTop: 6, width: '100%' }}><thead><tr><th>JOB</th><th>WHEN</th><th>MACHINE</th><th>SIZED FROM</th><th>STATUS</th><th /></tr></thead><tbody>
                {v.slots.map((s) => { const j = jobOf(s.jobId); return <tr key={s.jobId}><td>{j?.after ? '↳ ' : ''}{j?.name ?? s.jobId}<div className="dim" style={{ fontSize: 10.5 }}>{j ? repeatText(j) : ''}</div></td><td>{clock(s.start)}–{clock(s.end)}{s.note && s.note !== 'running' ? <div style={{ color: '#ff5a7a', fontSize: 10.5 }}>{s.note}</div> : null}</td>
                  <td className="dim">{LANES.find(([p]) => p === s.provider)?.[1] ?? s.provider}</td><td className="dim">{j?.size.from}</td><td>{statusOf(s)}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{!v.runs[s.jobId] && s.status !== 'pattern' && !v.approved.includes(s.jobId) && <span className="lnk" style={{ cursor: 'pointer' }} onClick={() => void act(`/api/v1/planner/days/${which}/approve`, 'POST', { jobIds: [s.jobId] })}>✓ OK</span>}{' '}
                    {which === 'today' && !(v.runs[s.jobId] && !v.runs[s.jobId].end) && <span className="lnk" style={{ cursor: 'pointer' }} data-guide="pl-run" onClick={() => void act(`/api/v1/planner/jobs/${s.jobId}/run-now`)}>▶ Run now</span>}</td></tr>; })}
                {!v.slots.length && <tr><td colSpan={6} className="dim">Nothing planned. ＋ Add a job below.</td></tr>}
              </tbody></table>
              {v.unplaced.map((u) => <div key={u.jobId} className="dim" style={{ fontSize: 11 }}>⚠ {jobOf(u.jobId)?.name}: {u.why}</div>)}
              <div style={{ marginTop: 8, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <span className="btn gh" data-guide="pl-approve" style={{ borderColor: COL.pattern, color: COL.pattern }} onClick={() => void act(`/api/v1/planner/days/${which}/approve`)}>✓ Approve the plan</span>
                <span className="btn gh" data-guide="pl-add" onClick={() => setAdding(!adding)}>{adding ? '✕ Close' : '＋ Add a job'}</span>
              </div>
              {adding && <AddJob jobs={d.jobs} onAdd={async (b) => { await act('/api/v1/planner/jobs', 'POST', b); setAdding(false); }} />}
            </div>
            <div className="cardx" style={{ fontSize: 12, lineHeight: 1.6 }}>
              <b style={{ color: 'var(--cy)' }}>Jobs</b>
              {d.jobs.some((j) => j.ticket) && <div className="dim" style={{ fontSize: 11 }}>⧗ {d.jobs.filter((j) => j.ticket).length} product ticket{d.jobs.filter((j) => j.ticket).length === 1 ? '' : 's'} waiting (queued answers; they run in the next free window and leave this list when answered)</div>}
              {d.jobs.filter((j) => !j.ticket).map((j) => <div key={j.id} style={{ borderTop: '1px solid var(--ln)', padding: '4px 0' }}><b>{j.name}</b> <span className="dim">· {j.kind} · {repeatText(j)}{j.approved ? ' · approved pattern' : ''}</span>
                <div className="dim" style={{ fontSize: 11 }}>{j.size.from} · last runs: {j.runs.length ? j.runs.slice(-3).map((r) => `${r.ms < 60_000 ? `${Math.round(r.ms / 1000)} s` : `${Math.round(r.ms / 60_000)} min`}${r.ok ? '' : ' ✗'}`).join(', ') : '—'}{' '}
                  <span className="lnk" style={{ cursor: 'pointer' }} onClick={() => { if (confirm(`Remove "${j.name}"? A copy goes to the Trash.`)) void act(`/api/v1/planner/jobs/${j.id}`, 'DELETE'); }}>remove</span></div></div>)}
              {!d.jobs.filter((j) => !j.ticket).length && <div className="dim">No jobs yet.</div>}
              <div className="dim" style={{ fontSize: 11, marginTop: 6 }}>How it works: a new job runs in free gaps for 3 measured runs, then gets windows sized to its slowest run +25% (+50% if its times vary). Approved patterns repeat by themselves; new or changed jobs wait for your OK. A job that overruns finishes; the rest shift later. Live product calls and open chats are not planned.</div>
            </div>
          </div>
        </>}
      </div>
    </>
  );
}

/** ＋ Add a job: an exam (on a model or a recipe) or a recipe run, once or repeating, optionally after another job. */
function AddJob({ jobs, onAdd }: { jobs: Job[]; onAdd: (b: Record<string, unknown>) => Promise<void> }) {
  const [f, setF] = useState({ name: '', kind: 'exam', useCase: '', on: 'model', model: '', recipeId: '', question: '', repeat: 'once', at: '22:00', weekday: 0, after: '', neededBy: '' });
  const [exams, setExams] = useState<Array<{ useCase: string; title: string }>>([]), [models, setModels] = useState<Array<[string, string]>>([]), [recipes, setRecipes] = useState<RecipeRow[]>([]);
  useEffect(() => { let live = true; Promise.all([req<{ exams: Array<{ useCase: string; title: string; stale?: string | null }> }>('/api/v1/exams'), req<{ deployments: Array<{ primary: { provider: string; model: string } | null; fallbacks?: Array<{ provider: string; model: string }> }> }>('/api/v1/model-platform'), recipesApi.list()]).then(([e, m, r]) => {
    if (!live) return;
    setExams(e.exams.filter((x) => !x.stale));
    setModels([...new Map(m.deployments.flatMap((x) => [x.primary, ...(x.fallbacks ?? [])]).filter((x): x is { provider: string; model: string } => !!x).map((x) => [`${x.provider}/${x.model}`, `${x.model} @ ${x.provider}`] as [string, string])).entries()]);
    setRecipes(r.recipes.filter((x) => x.status === 'published'));
  }, () => undefined); return () => { live = false; }; }, []);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: k === 'weekday' ? Number(e.target.value) : e.target.value });
  const submit = () => {
    const pattern = f.repeat === 'once' ? null : f.repeat === 'day' ? { every: 'day', at: f.at } : { every: 'week', at: f.at, weekday: f.weekday };
    const [provider, ...m] = f.model.split('/');
    const body = f.kind === 'exam' ? { exam: { useCase: f.useCase, target: f.on === 'model' ? { kind: 'model', provider, model: m.join('/') } : { kind: 'recipe', recipeId: f.recipeId } } } : { recipe: { recipeId: f.recipeId, question: f.question } };
    void onAdd({ name: f.name, kind: f.kind, ...body, pattern, after: f.after || null, neededBy: f.neededBy || null });
  };
  const row = (label: string, c: ReactNode) => <div style={{ display: 'grid', gridTemplateColumns: '100px 1fr', gap: 6, alignItems: 'center', marginTop: 4 }}><span className="dim">{label}</span><div>{c}</div></div>;
  return (
    <div className="cardx" style={{ marginTop: 8, fontSize: 12 }}>
      {row('Name', <input className="inp" aria-label="Job name" value={f.name} onChange={set('name')} placeholder="Nightly supervisor exam" />)}
      {row('What', <select className="inp" aria-label="Job kind" value={f.kind} onChange={set('kind')}><option value="exam">An exam</option><option value="recipe">A recipe run</option></select>)}
      {f.kind === 'exam' && <>
        {row('Exam', <select className="inp" aria-label="Exam" value={f.useCase} onChange={set('useCase')}><option value="">Pick an exam…</option>{exams.map((e) => <option key={e.useCase} value={e.useCase}>{e.title} ({e.useCase})</option>)}</select>)}
        {row('On', <><select className="inp" aria-label="Exam runs on" value={f.on} onChange={set('on')}><option value="model">a model</option><option value="recipe">a recipe</option></select>{' '}
          {f.on === 'model' ? <select className="inp" aria-label="Model" value={f.model} onChange={set('model')}><option value="">Pick a model…</option>{models.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            : <select className="inp" aria-label="Recipe" value={f.recipeId} onChange={set('recipeId')}><option value="">Pick a recipe…</option>{recipes.map((r) => <option key={r.id} value={r.id}>{r.title} · {r.label}</option>)}</select>}</>)}
      </>}
      {f.kind === 'recipe' && <>
        {row('Recipe', <select className="inp" aria-label="Recipe to run" value={f.recipeId} onChange={set('recipeId')}><option value="">Pick a recipe…</option>{recipes.map((r) => <option key={r.id} value={r.id}>{r.title} · {r.label}</option>)}</select>)}
        {row('Question', <input className="inp" style={{ width: '100%' }} aria-label="Question for the recipe" value={f.question} onChange={set('question')} placeholder="Sum up today's calls" />)}
      </>}
      {row('Repeat', <><select className="inp" aria-label="Repeat" value={f.repeat} onChange={set('repeat')}><option value="once">once, next free gap</option><option value="day">every day</option><option value="week">every week</option></select>
        {f.repeat === 'week' && <select className="inp" aria-label="Day" value={f.weekday} onChange={set('weekday')}>{WEEK.map((w, i) => <option key={w} value={i}>{w}</option>)}</select>}
        {f.repeat !== 'once' && <> at <input className="inp" type="time" aria-label="Time" value={f.at} onChange={set('at')} /></>}</>)}
      {row('After', <select className="inp" aria-label="Runs after" value={f.after} onChange={set('after')}><option value="">— its own time</option>{jobs.map((j) => <option key={j.id} value={j.id}>after {j.name}</option>)}</select>)}
      {row('Needed by', <input className="inp" type="time" aria-label="Needed by" value={f.neededBy} onChange={set('neededBy')} />)}
      <div style={{ marginTop: 6 }}><span className="btn gh" style={{ borderColor: '#5affc0', color: '#5affc0' }} onClick={submit}>✓ Add the job</span> <span className="dim">It starts as new: it waits for your OK in the plan, and learns its size over 3 runs.</span></div>
    </div>
  );
}
