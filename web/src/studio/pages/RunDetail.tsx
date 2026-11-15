import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { toast } from 'sonner';
import { CartesianGrid, Line, LineChart, XAxis, YAxis } from 'recharts';
import { ArrowLeft, FlaskConical, Hand, Plug, ThumbsDown, ThumbsUp } from 'lucide-react';
import { api, type Workflow } from '@/lib/api';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { ChartContainer, ChartTooltip, ChartTooltipContent, type ChartConfig } from '@/components/ui/chart';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { errorText, useStudio } from '../lib/data';
import { ago, duration, explainFailure, plural, protocolName, runState, sourceOf, verdict, voteWord, writtenBy } from '../lib/words';
import { Prose } from '../components/Prose';
import { splitQuestions } from '../lib/text';
import type { Ratification } from '@/lib/api';
import { Confirm, InlineError, KeyOnceDialog } from '../components/dialogs';
import { Measured, Pill, Score } from '../components/bits';

// initial_state is sent the moment the stream connects: listening to it closes
// the gap where a debate finishes between the first load and the connection
// (fast runs otherwise sat on "Debating" until the safety poll).
const STREAM_EVENTS = ['initial_state', 'round_started', 'turn_started', 'turn_completed', 'round_completed', 'clarification_requested', 'clarification_answered', 'workflow_completed', 'workflow_error'];

export function RunDetail() {
  const { id = '' } = useParams();
  const { refresh } = useStudio();
  const [wf, setWf] = useState<Workflow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [liveAgent, setLiveAgent] = useState<string | null>(null);
  // Switching debates resets everything (during render, React's pattern for state that follows a prop).
  const [shownId, setShownId] = useState(id);
  if (shownId !== id) {
    setShownId(id);
    setWf(null);
    setError(null);
    setLiveAgent(null);
  }

  // Load, then follow live: named SSE events trigger a reload; a slow poll
  // covers a dropped stream.
  useEffect(() => {
    let stopped = false;
    let es: EventSource | null = null;
    const load = async () => {
      try {
        const { workflow } = await api.workflow(id);
        if (stopped) return;
        setWf(workflow);
        setError(null);
        const live = workflow.status === 'running' || workflow.status === 'awaiting_input';
        if (es && !live) {
          es.close(); // finished: no reason to keep the connection open
          es = null;
        }
        if (!es && live) {
          es = new EventSource(`/api/v1/workflows/${id}/stream`);
          for (const type of STREAM_EVENTS) {
            es.addEventListener(type, (e) => {
              if (type === 'turn_started') {
                try { setLiveAgent(JSON.parse((e as MessageEvent).data)?.data?.agentName ?? null); } catch { /* ignore */ }
              } else if (type === 'turn_completed' || type === 'workflow_completed' || type === 'workflow_error') {
                setLiveAgent(null);
              }
              void load();
            });
          }
          es.onerror = () => { es?.close(); es = null; }; // the next load() reopens it while the run is live
        }
      } catch (e) {
        if (!stopped) setError(errorText(e, 'Could not load this debate'));
      }
    };
    void load();
    const poll = setInterval(() => { if (!document.hidden) void load(); }, 10_000);
    return () => {
      stopped = true;
      es?.close();
      clearInterval(poll);
    };
  }, [id]);

  if (!wf) {
    return error ? (
      <Alert variant="destructive"><AlertTitle>Couldn't open this debate</AlertTitle><AlertDescription>{error} <Link className="underline" to="/studio/runs">Back to all debates</Link></AlertDescription></Alert>
    ) : (
      <div className="space-y-4"><Skeleton className="h-10 w-2/3" /><Skeleton className="h-40 w-full" /><Skeleton className="h-64 w-full" /></div>
    );
  }

  const state = runState[wf.status] ?? { label: wf.status, tone: 'neutral' as const };
  const roundsDone = wf.rounds.filter((r) => r.synthesisSummary).length;
  const pending = (wf.clarifications ?? []).find((c) => !c.answer);
  const report = wf.consensusReport;

  return (
    <div className="space-y-6">
      <div>
        <Link to="/studio/runs" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> All debates</Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight">{wf.title}</h1>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
              <Pill label={state.label} tone={state.tone} />
              <span>Round {Math.min(wf.currentRound, wf.maxRounds)} of {wf.maxRounds}</span>
              <span aria-hidden>·</span>
              <span>{plural(wf.agents.length, 'agent')}</span>
              <span aria-hidden>·</span>
              <span>{protocolName[wf.protocol] ?? wf.protocol}</span>
              <span aria-hidden>·</span>
              <span>started {ago(wf.createdAt)}</span>
            </div>
          </div>
          <div className="flex gap-2">
            {wf.status === 'completed' && <PublishButton workflow={wf} />}
            {(wf.status === 'running' || wf.status === 'awaiting_input') && (
              <Confirm
                trigger={<Button variant="outline">Stop debate</Button>}
                title="Stop this debate?"
                description="The agents stop immediately, including any answer they are writing right now. What they've said so far is kept."
                confirmLabel="Stop it"
                onConfirm={async () => {
                  try {
                    await api.cancelWorkflow(wf.id);
                    toast.success('Debate stopped');
                    void refresh();
                  } catch (e) {
                    toast.error(errorText(e, 'Could not stop the debate'));
                  }
                }}
              />
            )}
          </div>
        </div>
        {error && <p role="status" className="mt-2 text-sm text-amber-700 dark:text-amber-300">Lost contact with the server ({error}) — retrying.</p>}
      </div>

      {wf.status === 'failed' && <WhyItStopped workflow={wf} />}

      {wf.dryRun && (
        <Alert>
          <FlaskConical className="size-4" />
          <AlertTitle>Practice run</AlertTitle>
          <AlertDescription>The agents' turns are generated by the simulator, not real models, and agreement is not measured.</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">The question</CardTitle>
        </CardHeader>
        <CardContent><p className="whitespace-pre-wrap text-[15px] leading-relaxed">{wf.taskDescription}</p></CardContent>
      </Card>

      {wf.status === 'running' && (
        <div className="space-y-2" role="status" aria-live="polite">
          <div className="flex justify-between text-sm">
            <span>{liveAgent ? `${liveAgent} is writing…` : 'The panel is debating…'}</span>
            <span className="text-muted-foreground">{roundsDone} of {wf.maxRounds} rounds done</span>
          </div>
          <Progress value={(roundsDone / Math.max(1, wf.maxRounds)) * 100} aria-label="Rounds completed" />
        </div>
      )}

      {pending && wf.status === 'awaiting_input' && <AnswerAgents workflowId={wf.id} questions={pending.questions} onDone={() => void refresh()} />}

      {report && <AnswerCard workflow={wf} />}

      {wf.rounds.length > 1 && <AgreementChart workflow={wf} />}

      <section aria-labelledby="the-debate">
        <h2 id="the-debate" className="mb-3 text-lg font-semibold">The debate</h2>
        {wf.rounds.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">
            {wf.status === 'pending' ? 'Not started yet.' : 'The first turns will appear here as soon as they are written.'}
          </p>
        ) : (
          <div className="space-y-6">
            {wf.rounds.map((r) => (
              <div key={r.roundNumber}>
                <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="font-medium">{/^round\s+\d+/i.test(r.title) ? r.title : `Round ${r.roundNumber}: ${r.title}`}</h3>
                  {r.synthesisSummary && <Score value={r.roundConsensusScore} source={r.scoringSource} />}
                </div>
                {r.ratification && <VoteTally ratification={r.ratification} draftVersion={r.draftVersion} />}
                <Accordion type="multiple" defaultValue={r.turns.slice(-1).map((t) => t.id)} className="rounded-lg border bg-card px-4">
                  {r.turns.map((t) => (
                    <AccordionItem key={t.id} value={t.id}>
                      <AccordionTrigger className="hover:no-underline">
                        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1 text-left">
                          <span className="font-medium">{t.agentName}</span>
                          <span className="text-sm font-normal text-muted-foreground">{t.argumentNode?.title}</span>
                          {t.argumentNode?.quality && t.argumentNode.quality.flag !== 'clean' && (
                            <Pill label={`Referee flag: ${t.argumentNode.quality.flag}`} tone="attention" />
                          )}
                        </span>
                      </AccordionTrigger>
                      <AccordionContent>
                        <TurnBody content={t.content} />
                        <p className="mt-3 text-xs text-muted-foreground">
                          {t.modelId} · <Measured value={t.executionTimeMs ? duration(t.executionTimeMs) : null} reason="Not timed (practice turns are instant)" /> · <Measured value={t.tokenCount ? `${t.tokenCount} tokens` : null} />
                        </p>
                      </AccordionContent>
                    </AccordionItem>
                  ))}
                </Accordion>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/** A failed debate must say why (the Control Room only showed the word "failed"). */
function WhyItStopped({ workflow }: { workflow: Workflow }) {
  const err = [...(workflow.logs ?? [])].reverse().find((l) => l.level === 'error');
  const message = err?.message.replace(/^Workflow halted with error:\s*/, '') ?? 'No error was recorded.';
  return (
    <Alert variant="destructive">
      <AlertTitle>Why it stopped</AlertTitle>
      <AlertDescription>
        <p>{explainFailure(message)}</p>
        <details className="mt-2">
          <summary className="cursor-pointer text-xs">Technical details</summary>
          <p className="mt-1 whitespace-pre-wrap break-words font-mono text-xs">{message}</p>
        </details>
      </AlertDescription>
    </Alert>
  );
}

function TurnBody({ content }: { content: string }) {
  const { body, questions } = splitQuestions(content);
  return (
    <div className="space-y-3 text-[15px]">
      <Prose text={body} />
      {questions.length > 0 && (
        <div className="rounded-md border bg-muted/50 p-3 text-sm">
          <div className="mb-1 font-medium">Asked you:</div>
          <ul className="list-disc space-y-1 pl-5">{questions.map((q, i) => <li key={i}>{q}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

function VoteTally({ ratification: r, draftVersion }: { ratification: Ratification; draftVersion?: number }) {
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted-foreground">Vote on draft{draftVersion ? ` v${draftVersion}` : ''}:</span>
      {r.votes.map((v) => {
        const ref = r.referee?.find((x) => x.agentId === v.agentId);
        const disputed = ref && ref.p < 0.5 && v.vote !== 'object';
        return (
          <Pill
            key={v.agentId}
            label={`${v.agentName} ${voteWord[v.vote]}${v.score != null ? ` · ${v.score}` : ''}${ref ? ` · referee ${disputed ? 'disagrees' : 'confirms'} ${Math.round(ref.p * 100)}%` : ''}`}
            tone={v.vote === 'object' || disputed ? 'bad' : v.vote === 'none' ? 'neutral' : v.score != null && v.score >= 70 ? 'good' : 'attention'}
          />
        );
      })}
      {r.ratified && <Pill label="Signed off" tone="good" />}
    </div>
  );
}

function SignOff({ ratification: r }: { ratification: Ratification }) {
  return (
    <div className={`rounded-md border p-3 text-sm ${r.ratified ? 'border-emerald-300 bg-emerald-50 dark:border-emerald-500/40 dark:bg-emerald-500/10' : 'bg-muted/40'}`}>
      <div className="font-medium">
        {r.ratified ? `Signed off by all ${r.of} agents` : `Signed off by ${r.endorsed} of ${r.of} agents — not unanimous`}
        {r.mean != null && <span className="font-normal text-muted-foreground"> · average sign-off {r.mean}, lowest {r.min}</span>}
      </div>
      {r.referee && (
        <div className="mt-1">
          {r.refereeConfirmed === r.referee.length
            ? `The Laya referee independently confirmed all ${r.referee.length} sign-offs it checked`
            : `The Laya referee confirmed only ${r.refereeConfirmed} of ${r.referee.length} sign-offs it checked`}
          {r.referee.length > 0 && <span className="text-muted-foreground"> (lowest {Math.round(Math.min(...r.referee.map((x) => x.p)) * 100)}% sure)</span>}
          {r.refereeUnchecked ? <span className="text-muted-foreground"> · {r.refereeUnchecked} not checked (no answer from the referee)</span> : null}.
        </div>
      )}
      <div className="mt-1 text-xs text-muted-foreground">
        Sign-off scores are the agents' own (0–100) readiness to sign this exact answer; the referee reads each reply separately and checks it really endorses the draft.
      </div>
    </div>
  );
}

function AnswerAgents({ workflowId, questions, onDone }: { workflowId: string; questions: Array<{ agentName: string; question: string }>; onDone: () => void }) {
  const [answer, setAnswer] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);

  const send = async (skip: boolean) => {
    setBusy(true);
    setError(null);
    try {
      await api.respondToWorkflow(workflowId, skip ? { skip: true } : { answer });
      toast.success(skip ? 'The panel will continue without you' : 'Answer sent — the debate continues');
      setAnswer('');
      onDone();
    } catch (e) {
      setError(errorText(e, 'Could not send your answer'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="border-amber-300 bg-amber-50/60 dark:border-amber-500/40 dark:bg-amber-500/5">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg"><Hand className="size-5 text-amber-600" /> The agents need your input</CardTitle>
        <CardDescription>They paused to ask you something. Your answer goes into the next round.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ul className="space-y-2">
          {questions.map((q, i) => (
            <li key={i} className="rounded-md border bg-background p-3 text-[15px]">
              <span className="text-sm font-medium text-muted-foreground">{q.agentName} asks:</span>
              <p className="mt-1">{q.question}</p>
            </li>
          ))}
        </ul>
        <div className="grid gap-2">
          <Label htmlFor="agent-answer">Your answer</Label>
          <Textarea id="agent-answer" ref={ref} rows={4} value={answer} onChange={(e) => setAnswer(e.target.value)} />
        </div>
        <InlineError>{error}</InlineError>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy || !answer.trim()} onClick={() => void send(false)}>Send answer</Button>
          <Button variant="outline" disabled={busy} onClick={() => void send(true)}>Let them continue without me</Button>
        </div>
      </CardContent>
    </Card>
  );
}

function AnswerCard({ workflow }: { workflow: Workflow }) {
  const r = workflow.consensusReport!;
  const v = verdict[r.status];
  const src = sourceOf(r.scoringSource);
  const author = writtenBy(r.generationMethod, r.writtenBy);
  return (
    <Card className="border-primary/30">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-lg">The answer</CardTitle>
            <CardDescription className="mt-1">{r.verdictSummary}</CardDescription>
          </div>
          <div className="text-right">
            <Score value={r.finalScore} source={r.scoringSource} size="lg" />
            <div className="mt-1">{v && <Pill label={v.label} tone={v.tone} />}</div>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-6">
        {author && (
          <p className={r.generationMethod === 'extraction_fallback' ? 'rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200' : 'text-sm text-muted-foreground'}>
            {author}
          </p>
        )}
        {r.ratification && <SignOff ratification={r.ratification} />}
        <Prose text={splitQuestions(r.synthesisedSolution).body} className="text-[15px]" />
        <div className="grid gap-6 md:grid-cols-3">
          <ListBlock title="They agreed on" items={r.keyAgreements} empty="Nothing recorded." />
          <ListBlock title="Still disagree on" items={r.unresolvedDissents} empty="No open disagreements." />
          <ListBlock title="Next steps" items={r.actionPlan} empty="None suggested." />
        </div>
        {!src.measured && <p className="text-sm text-muted-foreground">{src.long}</p>}
        {r.stopReason && <p className="border-t pt-4 text-sm text-muted-foreground"><span className="font-medium text-foreground">Why it stopped here: </span>{r.stopReason}</p>}
        <RateAnswer workflow={workflow} />
      </CardContent>
    </Card>
  );
}

/** The owner's 👍/👎 on the answer — the signal Think Tank's training uses (docs/TRAINING-PLAN.md). */
function RateAnswer({ workflow }: { workflow: Workflow }) {
  const [rating, setRating] = useState(workflow.ownerRating);
  const [note, setNote] = useState(workflow.ownerRating?.note ?? '');
  const [busy, setBusy] = useState(false);
  const save = async (value: 'up' | 'down') => {
    setBusy(true);
    try {
      setRating((await api.rateWorkflow(workflow.id, value, note)).ownerRating);
      toast.success(value === 'up' ? 'Marked as a good answer' : 'Marked as a poor answer');
    } catch (e) {
      toast.error(errorText(e, 'Could not save the rating'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="border-t pt-4">
      <h3 className="mb-2 text-sm font-semibold">Your verdict on this answer</h3>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant={rating?.value === 'up' ? 'default' : 'outline'} disabled={busy} onClick={() => void save('up')} aria-pressed={rating?.value === 'up'}>
          <ThumbsUp className="size-4" /> Good answer
        </Button>
        <Button size="sm" variant={rating?.value === 'down' ? 'default' : 'outline'} disabled={busy} onClick={() => void save('down')} aria-pressed={rating?.value === 'down'}>
          <ThumbsDown className="size-4" /> Poor answer
        </Button>
        {rating && <span className="text-xs text-muted-foreground">Saved {ago(rating.at)}</span>}
      </div>
      <Label htmlFor="rating-note" className="mt-3 block text-xs text-muted-foreground">Why? (optional — helps the panel learn)</Label>
      <Textarea id="rating-note" value={note} onChange={(e) => setNote(e.target.value)} rows={2} className="mt-1 text-sm" placeholder="e.g. missed the cost angle; or: exactly right" />
    </div>
  );
}

function ListBlock({ title, items, empty }: { title: string; items: string[]; empty: string }) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold">{title}</h3>
      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="list-disc space-y-1 pl-5 text-sm">{items.map((x, i) => <li key={i}><Prose text={x.replace(/^\s*[-*•]\s+/, '')} /></li>)}</ul>
      )}
    </div>
  );
}

const chartConfig = {
  score: { label: 'Referee agreement', color: 'hsl(var(--primary))' },
  signoff: { label: 'Panel sign-off', color: 'hsl(152 60% 40%)' },
} satisfies ChartConfig;

function AgreementChart({ workflow }: { workflow: Workflow }) {
  // Unmeasured rounds are gaps (null), never zeros (honesty principle).
  const data = workflow.rounds.map((r) => ({
    round: `Round ${r.roundNumber}`,
    score: r.synthesisSummary && sourceOf(r.scoringSource).measured ? r.roundConsensusScore : null,
    signoff: r.ratification?.mean ?? null,
  }));
  const anyMeasured = data.some((d) => d.score !== null || d.signoff !== null);
  const hasSignoff = data.some((d) => d.signoff !== null);
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base">Agreement by round</CardTitle>
        <CardDescription>
          {anyMeasured
            ? `Target: ${workflow.consensusThreshold}%. ${hasSignoff ? 'Solid line: the referee\'s independent measurement. Dashed: the agents\' own sign-off on the shared draft. ' : ''}Rounds that weren't measured are left blank.`
            : 'No round was measured, so there is nothing to chart.'}
        </CardDescription>
      </CardHeader>
      {anyMeasured && (
        <CardContent>
          <ChartContainer config={chartConfig} className="h-48 w-full">
            <LineChart data={data} margin={{ left: 0, right: 12, top: 8 }} accessibilityLayer>
              <CartesianGrid vertical={false} />
              <XAxis dataKey="round" tickLine={false} axisLine={false} />
              <YAxis domain={[0, 100]} tickLine={false} axisLine={false} width={32} unit="%" />
              <ChartTooltip content={<ChartTooltipContent />} />
              <Line dataKey="score" type="monotone" stroke="var(--color-score)" strokeWidth={2} dot={{ r: 4 }} connectNulls={false} />
              {hasSignoff && <Line dataKey="signoff" type="monotone" stroke="var(--color-signoff)" strokeWidth={2} strokeDasharray="5 4" dot={{ r: 4 }} connectNulls={false} />}
            </LineChart>
          </ChartContainer>
        </CardContent>
      )}
    </Card>
  );
}

function PublishButton({ workflow }: { workflow: Workflow }) {
  const { refresh } = useStudio();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(workflow.title.slice(0, 60));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState<string | null>(null);

  const publish = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.publishApi({ name: name.trim(), workflowTemplateId: workflow.id });
      setOpen(false);
      setKey(res.apiKey);
      void refresh();
    } catch (e) {
      setError(errorText(e, 'Could not publish'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild><Button variant="outline"><Plug className="size-4" /> Publish as API</Button></DialogTrigger>
        <DialogContent>
          <form onSubmit={(e) => { e.preventDefault(); void publish(); }}>
            <DialogHeader>
              <DialogTitle>Publish this panel as an API</DialogTitle>
              <DialogDescription>Other programs can then send their own questions to this same panel of agents and get an answer back.</DialogDescription>
            </DialogHeader>
            <div className="my-4 grid gap-2">
              <Label htmlFor="publish-name">API name</Label>
              <Input id="publish-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <InlineError>{error}</InlineError>
            <DialogFooter className="mt-4">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={busy || !name.trim()}>{busy ? 'Publishing…' : 'Publish'}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <KeyOnceDialog apiKey={key} apiName={name} onClose={() => { setKey(null); navigate('/studio/apis'); }} />
    </>
  );
}
