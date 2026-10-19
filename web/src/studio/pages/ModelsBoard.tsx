import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Play } from 'lucide-react';
import { api, type ExamBoard, type ExamTarget, type RegisterModel } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { errorText } from '../lib/data';
import { InlineError } from '../components/dialogs';
import { Measured, Pill } from '../components/bits';
import { ago, type Tone } from '../lib/words';

// Phase 1 (docs/STRATEGY.md): the model register and the exam board.

const statusTone: Record<string, Tone> = { live: 'good', candidate: 'live', reserved: 'attention', utility: 'neutral', watch: 'neutral', rejected: 'bad', retired: 'neutral', unregistered: 'attention' };
const pct = (v: number | null | undefined) => (v == null ? null : `${Math.round(v * 100)}%`);

export function ModelRegister() {
  const [models, setModels] = useState<RegisterModel[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.modelRegister().then((d) => setModels(d.models)).catch((e) => setError(errorText(e)));
  }, []);
  return (
    <section aria-labelledby="register">
      <h2 id="register" className="mb-1 text-lg font-semibold">Model register</h2>
      <p className="mb-3 text-sm text-muted-foreground">Every model you have or are considering: what the machines report about it, what it's used for, and its exam scores. "unregistered" means a machine has it but nobody has decided its role.</p>
      {error && <InlineError>{error}</InlineError>}
      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Model</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="hidden md:table-cell">Where</TableHead>
              <TableHead className="hidden lg:table-cell">Used for</TableHead>
              <TableHead>Exam scores</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {models?.map((m) => (
              <TableRow key={m.id}>
                <TableCell className="whitespace-normal min-w-[12rem]">
                  <div className="font-medium">{m.label}</div>
                  <div className="font-mono text-xs text-muted-foreground">{m.id}</div>
                  <div className="text-xs text-muted-foreground">{[m.family, m.license].filter(Boolean).join(' · ')}</div>
                </TableCell>
                <TableCell className="whitespace-normal">
                  <Pill tone={statusTone[m.status] ?? 'neutral'} label={m.status} />
                  {m.roleLock && <div className="mt-1 text-xs text-muted-foreground">only: {m.roleLock.join(', ')}</div>}
                </TableCell>
                <TableCell className="hidden md:table-cell whitespace-normal text-xs">
                  {m.where.length === 0 ? (
                    <span className="text-muted-foreground">{m.notes ?? 'not on a reachable machine'}</span>
                  ) : (
                    m.where.map((w) => (
                      <div key={w.provider}>
                        {w.provider}
                        {w.sizeGb ? ` · ${w.sizeGb} GB` : ''}
                        {w.quant ? ` · ${w.quant}` : ''}
                        {w.loaded && <span className="text-emerald-700 dark:text-emerald-300"> · loaded</span>}
                      </div>
                    ))
                  )}
                </TableCell>
                <TableCell className="hidden lg:table-cell whitespace-normal text-xs">
                  {m.usedBy.length ? m.usedBy.map((u) => <div key={u.key + u.as}>{u.key} <span className="text-muted-foreground">({u.as})</span></div>) : <span className="text-muted-foreground">—</span>}
                </TableCell>
                <TableCell className="whitespace-normal text-xs">
                  {m.exams.length ? m.exams.map((e) => <div key={e.useCase}>{e.useCase}: <span className="font-medium">{pct(e.value) ?? '—'}</span> {e.name}</div>) : <Measured value={null} reason="Not examined yet" />}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

export function ExamBoardSection() {
  const [board, setBoard] = useState<ExamBoard | null>(null);
  const [models, setModels] = useState<RegisterModel[]>([]);
  const [error, setError] = useState<string | null>(null);
  const load = () => api.exams().then(setBoard).catch((e) => setError(errorText(e)));
  useEffect(() => {
    void load();
    api.modelRegister().then((d) => setModels(d.models)).catch(() => undefined);
    const t = setInterval(() => void load(), 10000);
    return () => clearInterval(t);
  }, []);
  return (
    <section aria-labelledby="exams">
      <h2 id="exams" className="mb-1 text-lg font-semibold">Exam board</h2>
      <p className="mb-3 text-sm text-muted-foreground">Each job has a fixed exam, scored the same way for every model. Runs go in the background, one at a time per model server.</p>
      {error && <InlineError>{error}</InlineError>}
      {board?.running.length ? (
        <p className="mb-3 text-sm">Running: {board.running.map((r) => `${r.useCase} on ${r.label} (${r.done}/${r.total})`).join(' · ')}</p>
      ) : null}
      <div className="space-y-5">
        {board?.exams.map((e) => (
          <div key={e.useCase} className="rounded-lg border bg-card p-4">
            <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-medium">{e.title}</div>
                <div className="text-xs text-muted-foreground">{e.useCase} · {e.cases ? `${e.cases} cases` : 'no cases on this machine'}</div>
              </div>
              <RunExam exam={e} models={models} onQueued={() => void load()} />
            </div>
            <p className="mb-2 text-xs text-muted-foreground">{e.about}</p>
            {e.results.length === 0 ? (
              <p className="text-sm text-muted-foreground">No results yet.</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Model</TableHead>
                    <TableHead className="text-right">{e.results[0].headline.name}</TableHead>
                    <TableHead className="hidden md:table-cell">Details</TableHead>
                    <TableHead className="hidden sm:table-cell">When</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {[...e.results].sort((a, b) => (b.headline.value ?? -1) - (a.headline.value ?? -1)).map((r) => (
                    <TableRow key={r.runId}>
                      <TableCell className="whitespace-normal font-mono text-xs">{r.label}{r.status === 'stopped' && <span className="ml-1 font-sans text-amber-700 dark:text-amber-300">(stopped early)</span>}</TableCell>
                      <TableCell className="text-right font-medium">{pct(r.headline.value) ?? '—'}{typeof r.summary?.errors === 'number' && r.summary.errors > 0 ? <div className="text-xs font-normal text-amber-700 dark:text-amber-300">{r.summary.errors} not answered (server errors)</div> : null}</TableCell>
                      <TableCell className="hidden md:table-cell whitespace-normal text-xs text-muted-foreground">{details(e.kind, r.summary)}</TableCell>
                      <TableCell className="hidden sm:table-cell text-xs">{ago(r.finishedAt)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

function details(kind: string, s: Record<string, unknown> | null): string {
  if (!s) return '';
  const n = (k: string) => (typeof s[k] === 'number' ? (s[k] as number) : null); // summaries hold measurements; anything else reads as "—"
  const ms = n('medianLatencyMs');
  if (kind === 'recipe-format')
    return `JSON ${pct(n('R1_JSON_OBJECT'))} · schema ${pct(n('R2_SCHEMA'))} · one pool ${pct(n('R3_ONE_POOL'))} · not the example ${pct(n('R4_NOT_EXAMPLE'))} · typical ${ms != null ? Math.round(ms / 1000) + ' s' : '—'}${n('errors') ? ` · ${n('errors')} errors` : ''}`;
  if (kind === 'strategy-format')
    return `JSON ${pct(n('V2_JSON_OBJECT'))} · name ${pct(n('V3_NAME'))} · thesis ${pct(n('V4_THESIS'))} · schema ${pct(n('V5_SCHEMA'))} · typical ${ms != null ? Math.round(ms / 1000) + ' s' : '—'}${n('errors') ? ` · ${n('errors')} errors` : ''}`;
  if (kind === 'yes-no') return `wrong "yes" ${pct(n('falseYesRate')) ?? '—'}${n('unanswered') ? ` · ${n('unanswered')} unanswered` : ''} · ${n('cases') ?? '—'} cases`;
  if (kind === 'manifold-supervisor') return `tool calls ${pct(n('toolCalls'))} · heartbeat ${pct(n('heartbeat'))} · audit ${pct(n('audit'))}${n('errors') ? ` · ${n('errors')} errors` : ''}`;
  if (kind === 'label') return `plain accuracy ${pct(n('accuracy'))} · per verdict ${Object.entries((s.recallByVerdict ?? {}) as Record<string, number>).map(([k, v]) => `${k} ${pct(v)}`).join(' · ')}${n('unanswered') ? ` · ${n('unanswered')} unanswered` : ''}`;
  if (kind === 'code-static') return `house rules ${pct(n('rulesClean'))} · brief complete ${pct(n('specComplete'))} · compile/play not yet checked`;
  return `rounds ${n('medianRounds') ?? '—'} · ${n('medianMinutes') ?? '—'} min each`;
}

function RunExam({ exam, models, onQueued }: { exam: ExamBoard['exams'][number]; models: RegisterModel[]; onQueued: () => void }) {
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState('');
  const options: Array<{ value: string; label: string; target: ExamTarget }> = [];
  if (exam.kind === 'converge') options.push({ value: 'service', label: 'Think Tank service (as configured)', target: { kind: 'service' } });
  if (exam.kind === 'yes-no') {
    options.push({ value: 'laya', label: 'Laya referee (stock)', target: { kind: 'laya' } });
    options.push({ value: 'laya-head', label: 'Laya trained head (newest passed)', target: { kind: 'laya-head' } });
  }
  if (exam.kind !== 'converge') {
    for (const m of models.filter((m) => !['reserved', 'utility', 'rejected', 'retired'].includes(m.status))) {
      for (const w of m.where) options.push({ value: `${w.provider}|${m.id}`, label: `${m.id} @ ${w.provider}`, target: { kind: 'model', provider: w.provider, model: m.id } });
    }
  }
  const picked = options.find((o) => o.value === choice);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" disabled={!exam.cases}><Play className="size-4" /> Run exam</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Run: {exam.title}</DialogTitle>
          <DialogDescription>{exam.cases} cases, scored the same way for every model. It runs in the background; results appear here.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label>Which model?</Label>
          <Select value={choice} onValueChange={setChoice}>
            <SelectTrigger><SelectValue placeholder="Choose…" /></SelectTrigger>
            <SelectContent>
              {options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <DialogFooter>
          <Button
            disabled={!picked}
            onClick={async () => {
              try {
                const r = await api.runExam(exam.useCase, picked!.target);
                toast.success(`Queued: ${r.label} (${r.total} cases)`);
                setOpen(false);
                onQueued();
              } catch (e) {
                toast.error(errorText(e, 'Could not start the exam'));
              }
            }}
          >
            Start
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
