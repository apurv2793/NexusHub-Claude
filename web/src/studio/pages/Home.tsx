import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { ArrowRight, CircleCheck, Hand, Radio, Sparkles } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { activeProviders, errorText, useStudio } from '../lib/data';
import { ago, plural, verdict } from '../lib/words';
import { InlineError } from '../components/dialogs';
import { PageHeader, Pill, Score } from '../components/bits';

export function Home() {
  const { workflows, providers, loaded, health } = useStudio();

  const needsYou = workflows.filter((w) => w.status === 'awaiting_input');
  const running = workflows.filter((w) => w.status === 'running');
  const recent = workflows
    .filter((w) => w.status === 'completed' && !w.id.startsWith('wf-exec-'))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 5);
  const fleet = activeProviders(providers, health?.localOnly);
  const online = fleet.filter((p) => p.status === 'online').length;

  // Design principle 1: one plain sentence about what's going on.
  const sentence = !loaded
    ? 'Checking in with the server…'
    : needsYou.length > 0
      ? `${plural(needsYou.length, 'debate')} ${needsYou.length === 1 ? 'is' : 'are'} waiting for your answer.`
      : running.length > 0
        ? `${plural(running.length, 'debate')} in progress.`
        : 'All quiet. Ask the panel something.';

  return (
    <>
      <PageHeader title="Home" summary={sentence} />
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="space-y-6 min-w-0">
          <AskCard />

          {needsYou.length > 0 && (
            <section aria-labelledby="needs-you">
              <h2 id="needs-you" className="mb-3 flex items-center gap-2 text-lg font-semibold"><Hand className="size-5 text-amber-600" /> Needs you</h2>
              <div className="space-y-3">
                {needsYou.map((w) => (
                  <Link key={w.id} to={`/studio/runs/${w.id}`} className="block rounded-lg border border-amber-300 bg-amber-50 p-4 hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-500/10 dark:hover:bg-amber-500/15">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-medium line-clamp-1">{w.title}</span>
                      <span className="flex items-center gap-1 text-sm font-medium text-amber-900 dark:text-amber-200">Answer <ArrowRight className="size-4" /></span>
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">
                      The agents asked {plural(w.clarifications?.find((c) => !c.answer)?.questions.length ?? 0, 'question')} after round {w.currentRound - 1}.
                    </p>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {running.length > 0 && (
            <section aria-labelledby="running-now">
              <h2 id="running-now" className="mb-3 flex items-center gap-2 text-lg font-semibold"><Radio className="size-5 text-sky-600" /> Running now</h2>
              <div className="space-y-2">
                {running.map((w) => (
                  <Link key={w.id} to={`/studio/runs/${w.id}`} className="flex items-center justify-between gap-3 rounded-lg border bg-card p-4 hover:bg-accent">
                    <span className="font-medium line-clamp-1">{w.title}</span>
                    <span className="shrink-0 text-sm text-muted-foreground">Round {w.currentRound} of {w.maxRounds}</span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          <section aria-labelledby="recent">
            <div className="mb-3 flex items-center justify-between">
              <h2 id="recent" className="flex items-center gap-2 text-lg font-semibold"><CircleCheck className="size-5 text-emerald-600" /> Recent answers</h2>
              <Link to="/studio/runs" className="text-sm text-muted-foreground hover:text-foreground">All debates →</Link>
            </div>
            {!loaded ? (
              <div className="space-y-2">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 w-full" />)}</div>
            ) : recent.length === 0 ? (
              <p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">No finished debates yet — your answers will collect here.</p>
            ) : (
              <div className="space-y-2">
                {recent.map((w) => {
                  const r = w.consensusReport;
                  const v = r ? verdict[r.status] : undefined;
                  return (
                    <Link key={w.id} to={`/studio/runs/${w.id}`} className="block rounded-lg border bg-card p-4 hover:bg-accent">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium line-clamp-1">{w.title}</span>
                        <span className="text-xs text-muted-foreground">{ago(w.updatedAt)}</span>
                      </div>
                      <div className="mt-2 flex flex-wrap items-center gap-3">
                        {v && <Pill label={v.label} tone={v.tone} />}
                        <Score value={r?.finalScore} source={r?.scoringSource} />
                        {w.dryRun && <Pill label="Practice run" tone="neutral" />}
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <aside className="space-y-4" aria-label="Setup health">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Setup</CardTitle>
              <CardDescription>What the debates run on.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <HealthRow
                ok={fleet.length > 0 && online === fleet.length}
                warn={online > 0 && online < fleet.length}
                label="Models"
                value={loaded ? `${online} of ${fleet.length} online` : '…'}
                to="/studio/fleet"
              />
              <HealthRow
                ok={health?.status === 'ok'}
                label="Saving"
                value={!health ? '…' : health.status === 'ok' ? 'Working' : 'Failing'}
              />
              <HealthRow ok label="Debates so far" value={String(workflows.filter((w) => !w.id.startsWith('wf-exec-')).length)} />
              {health?.localOnly && (
                <p className="border-t pt-3 text-xs text-muted-foreground">
                  <span className="font-medium text-foreground">Local models only.</span> Kimi is switched off; its seat and the final write-up run on {health.brain}.
                </p>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>
    </>
  );
}

function HealthRow({ ok, warn, label, value, to }: { ok: boolean; warn?: boolean; label: string; value: string; to?: string }) {
  const tone = ok ? 'good' : warn ? 'attention' : 'bad';
  const dot = { good: 'bg-emerald-500', attention: 'bg-amber-500', bad: 'bg-red-500' }[tone];
  const body = (
    <div className="flex items-center justify-between gap-3">
      <span className="flex items-center gap-2"><span aria-hidden className={`size-2 rounded-full ${dot}`} />{label}</span>
      <span className="font-medium">{value}</span>
    </div>
  );
  return to ? <Link to={to} className="block rounded-md -mx-2 px-2 py-1 hover:bg-accent">{body}</Link> : <div className="py-1">{body}</div>;
}

function AskCard() {
  const { templates, refresh } = useStudio();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [question, setQuestion] = useState('');
  const [picked, setTemplateId] = useState<string>(params.get('panel') ?? '');
  const [practice, setPractice] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const sorted = useMemo(() => [...templates].sort((a, b) => (b.stats?.usageCount ?? 0) - (a.stats?.usageCount ?? 0)), [templates]);
  // Nothing picked yet → the most-used panel (derived, so it follows the list as it loads).
  const templateId = picked || sorted[0]?.id || '';
  const chosen = templates.find((t) => t.id === templateId);

  const start = async () => {
    if (!question.trim() || !templateId) return;
    setBusy(true);
    setError(null);
    try {
      const { workflow } = await api.instantiateTemplate(templateId, {
        taskDescription: question.trim(),
        title: question.trim().slice(0, 90),
        autoStart: true,
        dryRun: practice,
      });
      toast.success('Debate started');
      void refresh();
      navigate(`/studio/runs/${workflow.id}`);
    } catch (e) {
      setError(errorText(e, 'Could not start the debate'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="border-primary/30 shadow-sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg"><Sparkles className="size-5 text-primary" /> Ask the panel</CardTitle>
        <CardDescription>Describe the problem. A panel of AI agents will debate it in rounds and come back with an answer and how much they agree.</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void start(); }}>
          <div className="grid gap-2">
            <Label htmlFor="ask-question">Your question</Label>
            <Textarea
              id="ask-question"
              rows={4}
              placeholder="e.g. Should we move our nightly reports from a cron job to an event queue? We have 3 engineers and 40k events a day."
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void start(); }}
            />
          </div>
          <div className="space-y-4">
            <div className="grid gap-2 min-w-0">
              <Label htmlFor="ask-panel">Panel</Label>
              <Select value={templateId} onValueChange={setTemplateId}>
                <SelectTrigger id="ask-panel" className="w-full"><SelectValue placeholder="Choose a panel" /></SelectTrigger>
                <SelectContent>
                  {sorted.map((t) => (
                    <SelectItem key={t.id} value={t.id}>{t.title} · {plural(t.agents.length, 'agent')}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <Switch id="ask-practice" checked={practice} onCheckedChange={setPractice} />
              <Label htmlFor="ask-practice" className="font-normal">Practice run <span className="text-muted-foreground">(no real models)</span></Label>
            </div>
          </div>
          {chosen && <p className="text-sm text-muted-foreground line-clamp-2">{chosen.description}</p>}
          <InlineError>{error}</InlineError>
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={busy || !question.trim() || !templateId}>
              {busy ? 'Starting…' : 'Start debate'}
            </Button>
            <span className="hidden text-xs text-muted-foreground sm:inline">⌘/Ctrl + Enter</span>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

