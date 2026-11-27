import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import {
  ArrowRight, Bot, CircleAlert, CircleCheck, ClipboardCheck, Code, FlaskConical, Hand, KeyRound, MessagesSquare, Power, Radio, Server,
} from 'lucide-react';
import { api, type Today as TodayData, type TodayMachine, type TodayNeed, type TodayRecent, type TodayWork } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Skeleton } from '@/components/ui/skeleton';
import { errorText, useMachineCount, useStudio } from '../lib/data';
import {
  ago, dateTimeUae, doorwayName, examName, explainFailure, failWord, machineName, machinesSentence, machineWord, metricWord, plural,
  switchedOffWhy, verdict, workWord, type Tone,
} from '../lib/words';
import { Confirm, InlineError } from '../components/dialogs';
import { Measured, Named, PageHeader, Pill, Score, Section, Source } from '../components/bits';
import { AskPanelButton } from '../components/AskPanel';

// Today (UI audit 15 Nov 2026, redesign item 2; D4, H1, H3): the home page. Three blocks — what each machine is
// doing now, what needs the owner, and the latest results — each from a real record (GET /api/v1/today).
// Refreshes every 10 seconds while the tab is visible.

export function Today() {
  const { health, refresh: refreshStudio } = useStudio();
  const count = useMachineCount();
  const [data, setData] = useState<TodayData | null>(null);
  const [error, setError] = useState<string | null>(null);

  // State is set in the promise callbacks, never synchronously, so calling load() from an effect is safe.
  const load = useCallback(
    () => api.today().then((d) => { setData(d); setError(null); }, (e) => setError(errorText(e, "Couldn't load today's overview"))),
    [],
  );
  useEffect(() => {
    void load();
    const tick = () => { if (!document.hidden) void load(); };
    const t = setInterval(tick, 10_000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick); };
  }, [load]);
  const reload = () => { void load(); void refreshStudio(); };

  const jobs = data ? new Set([...data.machines.flatMap((m) => m.work), ...data.elsewhere].filter((w) => !w.waiting).map((w) => w.id)).size : 0;
  const needs = data?.needsYou.length ?? 0;
  // Design principle 1: one plain sentence about what's going on.
  const sentence = !data
    ? 'Checking in with the server…'
    : [
        needs ? `${plural(needs, 'thing')} ${needs === 1 ? 'needs' : 'need'} you` : 'Nothing needs you',
        jobs ? `${plural(jobs, 'job')} running now` : 'nothing running right now',
        count.loaded ? machinesSentence(count) : null,
      ].filter(Boolean).join(' · ') + '.';

  return (
    <>
      <PageHeader title="Today" summary={sentence} actions={<AskPanelButton />} />
      {error && <InlineError>{error}{data ? ' (showing the last overview received)' : ''}</InlineError>}

      <StatusStrip count={count} saving={health ? health.status === 'ok' : null} />

      <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        {/* "Needs you" first in reading order (phones, screen readers); the right-hand column on wide screens. */}
        <NeedsYou items={data?.needsYou ?? null} onChanged={reload} className="lg:order-2" />
        <MachinesNow machines={data?.machines ?? null} elsewhere={data?.elsewhere ?? []} className="lg:order-1 min-w-0" />
      </div>

      <RecentResults items={data?.recent ?? null} className="mt-10" />
    </>
  );
}

// ---------------------------------------------------------------- status strip

function StatusStrip({ count, saving }: { count: ReturnType<typeof useMachineCount>; saving: boolean | null }) {
  const allOnline = count.counted > 0 && count.online === count.counted;
  return (
    <Card className="gap-0 py-0 shadow-none">
      <CardContent className="flex flex-wrap items-center gap-x-6 gap-y-2 py-3 text-sm">
        <Link to="/fleet" className="flex items-center gap-2 rounded-md hover:underline">
          <Server className="size-4 text-muted-foreground" aria-hidden />
          {count.loaded ? <>
            <span className="font-medium">{count.online} of {count.counted} machines online</span>
            <Pill tone={allOnline ? 'good' : count.online > 0 ? 'attention' : 'bad'} label={allOnline ? 'All good' : count.online > 0 ? 'Some not answering' : 'None answering'} />
          </> : <span className="text-muted-foreground">Checking machines…</span>}
        </Link>
        {count.switchedOff.map((r) => (
          <span key={r.id} className="text-muted-foreground" title={switchedOffWhy(r.offBecause)}>
            {r.name}: <span className="text-foreground">switched off</span>{r.offBecause === 'local_only' ? ' (local models only)' : ''}
          </span>
        ))}
        <span className="flex items-center gap-2">
          <span className="text-muted-foreground">Saving</span>
          {saving === null ? <Measured value={null} reason="Not checked yet" /> : <Pill tone={saving ? 'good' : 'bad'} label={saving ? 'Working' : 'Failing'} />}
        </span>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- machines now

function MachinesNow({ machines, elsewhere, className }: { machines: TodayMachine[] | null; elsewhere: TodayWork[]; className?: string }) {
  return (
    <Section id="machines-now" title="Machines now" icon={<Radio className="size-5 text-sky-600" aria-hidden />}
      summary="What each machine has loaded and what it is doing right now." className={className}
      action={<Link to="/live" className="text-sm text-muted-foreground hover:text-foreground">Live numbers →</Link>}>
      {!machines ? (
        <div className="grid gap-4 md:grid-cols-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-48" />)}</div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {machines.map((m) => <MachineCard key={m.providerId} m={m} />)}
          {elsewhere.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Also running</CardTitle>
                <CardDescription>Work on the referee, the practice simulator or a cloud model.</CardDescription>
              </CardHeader>
              <CardContent><WorkList work={elsewhere} /></CardContent>
            </Card>
          )}
        </div>
      )}
    </Section>
  );
}

function MachineCard({ m }: { m: TodayMachine }) {
  const st = machineWord[m.state];
  return (
    <Card>
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="text-base"><Named name={machineName[m.providerId] ?? m.label} id={`${m.label} · ${m.providerId}`} /></CardTitle>
            <CardDescription>{m.memoryGb ? `${m.memoryGb} GB memory` : 'Memory not known'}</CardDescription>
          </div>
          <div className="flex flex-col items-end gap-1">
            <Pill tone={st.tone} label={st.label} />
            {m.windowNow && <Pill tone="attention" label={`Booked: ${m.windowNow.name} until ${m.windowNow.to}`} />}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <div>
          <Label>Loaded now</Label>
          {m.loaded === null ? (
            <p className="text-muted-foreground">{m.state === 'online' ? "Couldn't ask the machine what's loaded." : <Measured value={null} reason="Only machines that are online are asked" />}</p>
          ) : m.loaded.length === 0 ? (
            <p className="text-muted-foreground">No model loaded.</p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {m.loaded.map((x) => (
                <Badge key={x.model} variant="secondary" className="font-normal">
                  <Named name={x.label ?? x.model} id={x.label ? x.model : null} />
                  {x.gb != null && <span className="ml-1 text-muted-foreground">{x.gb} GB</span>}
                </Badge>
              ))}
            </div>
          )}
        </div>
        <div>
          <Label>Doing now</Label>
          {m.work.length === 0 ? <p className="text-muted-foreground">Idle.</p> : <WorkList work={m.work} />}
        </div>
      </CardContent>
    </Card>
  );
}

const Label = ({ children }: { children: ReactNode }) => <h3 className="mb-1.5 text-xs font-medium uppercase tracking-wide text-muted-foreground">{children}</h3>;

const workIcon: Record<TodayWork['kind'], typeof Bot> = { service: Bot, doorway: Code, debate: MessagesSquare, exam: FlaskConical };

function WorkList({ work }: { work: TodayWork[] }) {
  return (
    <ul className="space-y-3">
      {work.map((w) => {
        const Icon = workIcon[w.kind];
        const title = w.kind === 'doorway' ? doorwayName[w.ref ?? ''] ?? w.title : w.kind === 'exam' ? examName(w.ref ?? '', w.title) : w.title;
        const what = w.viaService ? 'Think Tank call' : workWord[w.kind];
        const pct = w.progress && w.progress.total > 0 ? Math.round((w.progress.done / w.progress.total) * 100) : null;
        const body = (
          <div className="flex gap-2.5">
            <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2">
                <span className="truncate font-medium">{title}</span>
                {w.waiting ? <Pill tone="neutral" label="Waiting its turn" /> : <Pill tone="live" label="Running" />}
              </div>
              <div className="text-xs text-muted-foreground">
                {what}
                {w.modelLabel && <> · <Named name={w.modelLabel} id={w.model} /></>}
                {w.startedAt && !w.waiting && <> · started {ago(w.startedAt)}</>}
              </div>
              {w.progress && (
                <div className="mt-1.5 flex items-center gap-2">
                  <Progress value={pct ?? 0} className="h-1.5" aria-label={`${title}: ${w.progress.done} of ${w.progress.total} ${w.progress.unit}s done`} />
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{w.progress.done} of {plural(w.progress.total, w.progress.unit)}</span>
                </div>
              )}
            </div>
          </div>
        );
        return (
          <li key={w.id}>
            {w.kind === 'debate' ? <Link to={`/runs/${w.id}`} className="-m-1.5 block rounded-md p-1.5 hover:bg-accent">{body}</Link> : body}
          </li>
        );
      })}
    </ul>
  );
}

// ---------------------------------------------------------------- needs you

interface NeedView { icon: typeof Bot; tone: Tone; title: ReactNode; todo: ReactNode; link?: { to: string; label: string } }

function describeNeed(n: TodayNeed): NeedView {
  switch (n.kind) {
    case 'feed': // phase 10: workspace, lessons and archive items (Studio v2 lists them in full)
      return { icon: Hand, tone: 'attention', title: n.title, todo: n.why };
    case 'debate_question':
      return { icon: Hand, tone: 'attention', title: n.title, todo: `The agents asked ${plural(n.questions, 'question')} and are waiting for your answer.`, link: { to: `/runs/${n.workflowId}`, label: 'Answer' } };
    case 'exam_stopped':
      return {
        icon: FlaskConical, tone: 'attention',
        title: <>{examName(n.useCase, n.examTitle)} stopped part-way{n.modelLabel && <> · <Named name={n.modelLabel} id={n.target.model ?? null} /></>}</>,
        todo: `${n.done} of ${n.total} cases were done${n.error ? ` (${n.error})` : ''}. Run it again, or mark it as seen if you don't need the result.`,
      };
    case 'candidate_ready':
      return { icon: ClipboardCheck, tone: 'live', title: <><Named name={n.modelLabel} id={n.model} /> has exam results</>, todo: `It has sat ${plural(n.exams, 'exam')}. Compare its scores on Models, then tell Claude whether to start using it.`, link: { to: '/models', label: 'Compare' } };
    case 'failed_debate':
      return { icon: CircleAlert, tone: 'bad', title: <>{n.viaService ? 'Think Tank call' : 'Debate'} failed: {n.title}</>, todo: n.error ? explainFailure(n.error) : 'It stopped without saying why. Open it to see the log.', link: { to: `/runs/${n.workflowId}`, label: 'Open' } };
    case 'provider_off':
      return {
        icon: Power, tone: 'neutral', title: <><Named name={n.name} id={n.providerId} /> is switched off</>,
        todo: n.hasKey
          ? 'It is set up and its key is in place. Switch it on when you want to try it; it can cost money (a daily cap applies).'
          : `It is set up but has no key yet. To try it, put the key in ${n.keyFile ?? 'its key file'}, then switch it on here.`,
      };
    case 'missing_key':
      return { icon: KeyRound, tone: 'attention', title: <>No caller key for <Named name={n.label} id={n.serviceId} /></>, todo: 'Nothing can call this service yet. Make a key on Services and give it to the product that needs it.', link: { to: `/services#${n.serviceId}`, label: 'Make a key' } };
  }
}

function NeedsYou({ items, onChanged, className }: { items: TodayNeed[] | null; onChanged: () => void; className?: string }) {
  return (
    <Section id="needs-you" title="Needs you" icon={<Hand className="size-5 text-amber-600" aria-hidden />}
      summary={items ? (items.length ? `${plural(items.length, 'decision')} waiting.` : undefined) : undefined} className={className}>
      {!items ? (
        <div className="space-y-2">{[0, 1].map((i) => <Skeleton key={i} className="h-24" />)}</div>
      ) : items.length === 0 ? (
        <Card className="gap-0 py-0 shadow-none"><CardContent className="flex items-center gap-2 py-5 text-sm text-muted-foreground"><CircleCheck className="size-4 text-emerald-600" aria-hidden /> Nothing needs you right now.</CardContent></Card>
      ) : (
        <ul className="space-y-3">
          {shown(items).map((g) => <li key={g.key}>{g.keys ? <MissingKeys items={g.keys} /> : <NeedCard n={g.one!} onChanged={onChanged} />}</li>)}
        </ul>
      )}
    </Section>
  );
}

type MissingKey = Extract<TodayNeed, { kind: 'missing_key' }>;

/** Three or more services without a caller key read better as one card than as a wall of identical ones. */
function shown(items: TodayNeed[]): Array<{ key: string; one?: TodayNeed; keys?: MissingKey[] }> {
  const keys = items.filter((n): n is MissingKey => n.kind === 'missing_key');
  if (keys.length < 3) return items.map((n) => ({ key: n.key, one: n }));
  return [...items.filter((n) => n.kind !== 'missing_key').map((n) => ({ key: n.key, one: n })), { key: 'missing-keys', keys }];
}

function MissingKeys({ items }: { items: MissingKey[] }) {
  return (
    <Card className={`gap-0 border-l-4 py-0 ${needBorder.attention} shadow-none`}>
      <CardContent className="space-y-2 p-4 text-sm">
        <div className="flex gap-2">
          <KeyRound className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <div className="min-w-0">
            <p className="font-medium leading-snug">{items.length} services have no caller key yet</p>
            <p className="mt-1 text-muted-foreground">Nothing can call them until they do. Make a key on Services for each product that needs one.</p>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {items.map((n) => <li key={n.key}><Badge variant="secondary" className="font-normal"><Link to={`/services#${n.serviceId}`} className="hover:underline"><Named name={n.label} id={n.serviceId} /></Link></Badge></li>)}
            </ul>
          </div>
        </div>
        <div className="pl-6"><Button asChild size="sm" variant="outline"><Link to="/services">Open Services <ArrowRight className="size-3.5" /></Link></Button></div>
      </CardContent>
    </Card>
  );
}

const needBorder: Record<Tone, string> = {
  attention: 'border-l-amber-500', bad: 'border-l-red-500', live: 'border-l-sky-500', good: 'border-l-emerald-500', neutral: 'border-l-muted-foreground/40',
};

function NeedCard({ n, onChanged }: { n: TodayNeed; onChanged: () => void }) {
  const v = describeNeed(n);
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(done);
      onChanged();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className={`gap-0 border-l-4 py-0 ${needBorder[v.tone]} shadow-none`}>
      <CardContent className="space-y-2 p-4 text-sm">
        <div className="flex gap-2">
          <v.icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <div className="min-w-0">
            <p className="font-medium leading-snug [overflow-wrap:anywhere]">{v.title}</p>
            <p className="mt-1 text-muted-foreground">{v.todo}</p>
            {n.at && <p className="mt-1 text-xs text-muted-foreground" title={dateTimeUae(n.at)}>{ago(n.at)}</p>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2 pl-6">
          {v.link && <Button asChild size="sm" variant="outline"><Link to={v.link.to}>{v.link.label} <ArrowRight className="size-3.5" /></Link></Button>}
          {n.kind === 'exam_stopped' && (
            <Confirm
              destructive={false}
              trigger={<Button size="sm" variant="outline" disabled={busy}>Run again</Button>}
              title={`Run the ${examName(n.useCase, n.examTitle)} again?`}
              description={`This queues all ${n.total} cases on the same model. It waits its turn and always gives way to live service calls.`}
              confirmLabel="Run again"
              onConfirm={() => act(() => api.runExam(n.useCase, n.target), 'Exam queued')}
            />
          )}
          {n.kind === 'provider_off' && n.hasKey && (
            <Confirm
              destructive={false}
              trigger={<Button size="sm" variant="outline" disabled={busy}>Switch on</Button>}
              title={`Switch on ${n.name}?`}
              description="NexusHub may then send work to it. Cloud providers cost money; the daily token cap still applies, and Manifold work never goes to a cloud model."
              confirmLabel="Switch on"
              onConfirm={() => act(() => api.setProviderEnabled(n.providerId, true), `${n.name} switched on`)}
            />
          )}
          {(n.kind === 'exam_stopped' || n.kind === 'failed_debate') && (
            <Button size="sm" variant="ghost" disabled={busy}
              onClick={() => void act(() => api.markSeen(n.kind === 'exam_stopped' ? 'exam' : 'debate', n.kind === 'exam_stopped' ? n.runId : n.workflowId), 'Marked as seen')}>
              Mark as seen
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

// ---------------------------------------------------------------- recent results

function RecentRow({ r }: { r: TodayRecent }) {
  let icon = FlaskConical;
  let line: ReactNode;
  let extra: ReactNode;
  let to: string;
  if (r.kind === 'exam') {
    to = '/models';
    line = <>{examName(r.useCase, r.examTitle)} · <Named name={r.modelLabel ?? r.targetLabel} id={r.model} /> · {r.value == null ? <Measured value={null} reason="This exam reported no headline number" /> : `${Math.round(r.value * 100)}% ${metricWord[r.metric] ?? r.metric}`}</>;
    extra = <Source short="Exam checks" long={`Scored by the exam's fixed checks: the same ${r.cases} cases for every model.${r.errors ? ` ${plural(r.errors, 'case')} got no answer (server errors).` : ''}`} />;
  } else if (r.kind === 'debate') {
    icon = MessagesSquare;
    to = `/runs/${r.workflowId}`;
    const v = r.verdict ? verdict[r.verdict] : undefined;
    line = <>{r.viaService ? 'Think Tank call' : 'Debate'} · {r.title}</>;
    extra = r.status === 'failed' ? <Pill tone="bad" label="Failed" /> : <>
      {v && <Pill tone={v.tone} label={v.label} />}
      <Score value={r.score} source={r.scoringSource ?? undefined} />
      {r.dryRun && <Pill tone="neutral" label="Practice run" />}
    </>;
  } else {
    icon = CircleAlert;
    to = '/live';
    const why = Object.entries(r.byOutcome).map(([k, n]) => `${n} ${failWord[k] ?? k}`).join(', ');
    line = <><Named name={r.label} id={r.service} /> · {r.failed} of {plural(r.calls, 'call')} failed in the last day ({why})</>;
    extra = <Source short="Timing log" long="Counted from NexusHub's log of every service call (test calls left out)." />;
  }
  const Icon = icon;
  return (
    <div className="flex items-start gap-3 px-4 py-3 text-sm">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="[overflow-wrap:anywhere]"><Link to={to} className="font-medium hover:underline">{line}</Link></p>
        <div className="mt-1 flex flex-wrap items-center gap-2">{extra}</div>
      </div>
      <span className="shrink-0 text-xs text-muted-foreground" title={dateTimeUae(r.at)}>{ago(r.at)}</span>
    </div>
  );
}

function RecentResults({ items, className }: { items: TodayRecent[] | null; className?: string }) {
  return (
    <Section id="recent" title="Recent results" icon={<CircleCheck className="size-5 text-emerald-600" aria-hidden />}
      summary="The latest exams, debates and service failures from the last 7 days." className={className}
      action={<Link to="/runs" className="text-sm text-muted-foreground hover:text-foreground">All debates →</Link>}>
      {!items ? (
        <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
      ) : items.length === 0 ? (
        <p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">No results in the last 7 days.</p>
      ) : (
        <Card className="gap-0 divide-y py-0 shadow-none">{items.map((r) => <RecentRow key={r.key} r={r} />)}</Card>
      )}
    </Section>
  );
}
