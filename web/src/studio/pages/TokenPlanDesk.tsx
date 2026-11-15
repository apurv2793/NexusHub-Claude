import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ClipboardList, Hand, Inbox } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { errorText } from '../lib/data';
import { deskApi, type DeskLane, type DeskTask, type QwenUsage } from '../lib/desk';
import { ago, deskState } from '../lib/words';
import { Confirm, InlineError } from '../components/dialogs';
import { CopyButton, Measured, PageHeader, Pill, Stat } from '../components/bits';
import { Prose } from '../components/Prose';

// Token Plan desk (docs/TOKEN-PLAN-DESK.md). The Token Plan may only be used by hand, in Qwen Code. So this page
// only gets a task ready, shows the owner what to copy, and shows the answer once their Qwen Code session saves
// RESULT.md. It never runs anything itself. Refreshes every 10 s.
const LANE = 'token-plan';
const UPLOAD_LIMIT = 512 * 1024;

const fmt = (n: number) => n.toLocaleString();

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(new Error(`Could not read ${file.name}`));
    r.readAsDataURL(file);
  });
}

export function TokenPlanDesk() {
  const [lane, setLane] = useState<DeskLane | null>(null);
  const [tasks, setTasks] = useState<DeskTask[] | null>(null);
  const [usage, setUsage] = useState<QwenUsage | null>(null);
  const [usageError, setUsageError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [l, t, u] = await Promise.allSettled([deskApi.lanes(), deskApi.tasks(LANE), deskApi.qwenUsage()]);
    if (l.status === 'fulfilled') setLane(l.value.lanes[LANE] ?? null);
    if (t.status === 'fulfilled') { setTasks(t.value.tasks); setError(null); } else setError(errorText(t.reason));
    if (u.status === 'fulfilled') { setUsage(u.value); setUsageError(null); } else setUsageError(errorText(u.reason));
  }, []);

  useEffect(() => {
    const first = setTimeout(() => void load(), 0);
    const t = setInterval(() => void load(), 10_000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [load]);

  const waiting = tasks?.filter((t) => t.status === 'ready' || t.status === 'handed_off') ?? [];
  const finished = tasks?.filter((t) => t.status === 'done' || t.status === 'abandoned') ?? [];

  return (
    <>
      <PageHeader
        title="Token Plan desk"
        summary="Your Token Plan may only be used by you, by hand, in Qwen Code — never by an app or a script. So NexusHub only gets a task ready; you run it yourself, and NexusHub picks up the answer."
      />
      {error && <InlineError>{error}</InlineError>}
      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <div className="min-w-0 space-y-6">
          <NewTask lane={lane} onCreated={load} />

          <section aria-labelledby="desk-waiting">
            <h2 id="desk-waiting" className="mb-3 flex items-center gap-2 text-lg font-semibold"><Hand className="size-5 text-amber-600" /> Waiting for you</h2>
            {!tasks ? (
              <Skeleton className="h-32 w-full" />
            ) : waiting.length === 0 ? (
              <p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">Nothing waiting. New tasks appear here.</p>
            ) : (
              <div className="space-y-3">{waiting.map((t) => <TaskCard key={t.id} task={t} onChange={load} />)}</div>
            )}
          </section>

          {finished.length > 0 && (
            <section aria-labelledby="desk-finished">
              <h2 id="desk-finished" className="mb-3 flex items-center gap-2 text-lg font-semibold"><Inbox className="size-5 text-emerald-600" /> Finished</h2>
              <div className="space-y-3">{finished.map((t) => <TaskCard key={t.id} task={t} onChange={load} />)}</div>
            </section>
          )}
        </div>

        <aside aria-label="Token Plan usage">
          <UsagePanel usage={usage} error={usageError} lane={lane} />
        </aside>
      </div>
    </>
  );
}

function UsagePanel({ usage, error, lane }: { usage: QwenUsage | null; error: string | null; lane: DeskLane | null }) {
  const month = usage?.to.slice(0, 7);
  const provider = lane?.usageProvider ?? 'token-plan';
  const rows = usage?.days.filter((d) => d.day.startsWith(month ?? '-') && d.provider === provider) ?? [];
  const sum = (k: 'requests' | 'inputTokens' | 'outputTokens') => rows.reduce((n, r) => n + r[k], 0);
  const none = 'No Token Plan use recorded by Qwen Code this month';
  const credits = lane?.monthlyCredits ?? usage?.monthlyCredits;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Token Plan this month</CardTitle>
        <CardDescription>Counted from Qwen Code's own session files on this Mac (UAE days). NexusHub never asks the Token Plan.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {error && !usage ? (
          <InlineError>{error}</InlineError>
        ) : !usage ? (
          <Skeleton className="h-20" />
        ) : !usage.found ? (
          <p className="text-muted-foreground">Qwen Code's usage folder wasn't found on this Mac, so there is nothing to count yet.</p>
        ) : (
          <div className="grid grid-cols-2 gap-4">
            <Stat label="Requests"><Measured value={sum('requests') || null} reason={none} /></Stat>
            <Stat label="Tokens in"><Measured value={sum('inputTokens') ? fmt(sum('inputTokens')) : null} reason={none} /></Stat>
            <Stat label="Tokens out"><Measured value={sum('outputTokens') ? fmt(sum('outputTokens')) : null} reason={none} /></Stat>
          </div>
        )}
        <p className="border-t pt-3 text-muted-foreground">
          <span className="font-medium text-foreground">{credits ? fmt(credits) : '—'} credits / month (Standard).</span>{' '}
          Exact credits: Token Plan console. Credits per request depend on the model, so NexusHub doesn't guess them.
        </p>
      </CardContent>
    </Card>
  );
}

function NewTask({ lane, onCreated }: { lane: DeskLane | null; onCreated: () => Promise<void> }) {
  const [title, setTitle] = useState('');
  const [prompt, setPrompt] = useState('');
  const [picked, setModel] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [paths, setPaths] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fileKey, setFileKey] = useState(0);
  const model = picked || lane?.defaultModel || '';

  const submit = async () => {
    if (!title.trim() || !prompt.trim() || !model) return;
    const tooBig = files.find((f) => f.size > UPLOAD_LIMIT);
    if (tooBig) { setError(`${tooBig.name} is over 512 KB. For a bigger file, give its path on this Mac instead.`); return; }
    setBusy(true);
    setError(null);
    try {
      const uploads = await Promise.all(files.map(async (f) => ({ name: f.name, contentBase64: await toBase64(f) })));
      const filePaths = paths.split('\n').map((p) => p.trim()).filter(Boolean);
      await deskApi.create({ lane: LANE, title: title.trim(), prompt, model, files: uploads, filePaths });
      toast.success('Task ready — copy the command below');
      setTitle(''); setPrompt(''); setFiles([]); setPaths(''); setFileKey((k) => k + 1);
      await onCreated();
    } catch (e) {
      setError(errorText(e, 'Could not get the task ready'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="border-primary/30 shadow-sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg"><ClipboardList className="size-5 text-primary" /> New task</CardTitle>
        <CardDescription>NexusHub writes it into its own folder with a TASK.md. You then run it in Qwen Code, one task at a time.</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <div className="grid gap-2">
            <Label htmlFor="desk-title">Title</Label>
            <Input id="desk-title" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Second opinion on the cache plan" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="desk-prompt">What should Qwen Code do?</Label>
            <Textarea id="desk-prompt" rows={6} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Describe the task as you would to a colleague." />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="desk-model">Suggested model</Label>
              <Select value={model} onValueChange={setModel} disabled={!lane}>
                <SelectTrigger id="desk-model"><SelectValue placeholder="Loading models…" /></SelectTrigger>
                <SelectContent>
                  {lane?.models.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="desk-files">Files to include (optional)</Label>
              <Input key={fileKey} id="desk-files" type="file" multiple onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="desk-paths">Or files already on this Mac (optional, one full path per line)</Label>
            <Textarea id="desk-paths" rows={2} value={paths} onChange={(e) => setPaths(e.target.value)} placeholder="/Users/you/Documents/plan.md" className="font-mono text-xs" />
            <p className="text-xs text-muted-foreground">They are copied into the task folder. Settings and key folders (like ~/.qwen) are refused.</p>
          </div>
          <InlineError>{error}</InlineError>
          <Button type="submit" disabled={busy || !title.trim() || !prompt.trim() || !model}>{busy ? 'Getting it ready…' : 'Get the task ready'}</Button>
        </form>
      </CardContent>
    </Card>
  );
}

function TaskCard({ task, onChange }: { task: DeskTask; onChange: () => Promise<void> }) {
  const state = deskState[task.status] ?? { label: task.status, tone: 'neutral' as const };
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(done);
      await onChange();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const open = task.status === 'ready' || task.status === 'handed_off';
  const by = task.createdBy.kind === 'owner' ? 'you' : task.createdBy.name;

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <CardTitle className="text-base">{task.title}</CardTitle>
          <Pill label={state.label} tone={state.tone} />
        </div>
        <CardDescription>
          Model {task.model} · made by {by} {ago(task.createdAt)}
          {task.files.length > 0 && ` · ${task.files.map((f) => f.name).join(', ')}`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {open && (
          <>
            <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
              <li><span className="text-foreground">Copy the command</span> and paste it into Terminal. Qwen Code opens with the task.</li>
              <li>Work with it as usual. When it asks to save RESULT.md, allow it.</li>
              <li>The answer shows up here by itself (checked every 10 seconds).</li>
            </ol>
            {task.command ? (
              <pre className="whitespace-pre-wrap break-all rounded-md border bg-muted p-3 font-mono text-xs">{task.command}</pre>
            ) : (
              <p className="text-muted-foreground">This lane is no longer set up, so there is no command to copy.</p>
            )}
            <div className="flex flex-wrap gap-2">
              {task.command && <CopyButton text={task.command} label="Copy command" />}
              <CopyButton text={task.taskText} label="Copy prompt" />
              {task.status === 'ready' && (
                <Button size="sm" disabled={busy} onClick={() => void act(() => deskApi.handedOff(task.id), 'Marked as handed off')}>I've handed it off</Button>
              )}
              <Confirm
                trigger={<Button size="sm" variant="outline" disabled={busy}>Abandon</Button>}
                title="Abandon this task?"
                description={<>NexusHub stops waiting for its answer. The folder and its files stay where they are:<br /><span className="font-mono text-xs break-all">{task.folder}</span></>}
                confirmLabel="Abandon task"
                onConfirm={() => act(() => deskApi.abandon(task.id), 'Task abandoned')}
              />
            </div>
            <p className="text-xs text-muted-foreground">
              Prompt only? "Copy prompt" gives you the full task text to paste into a Qwen Code window you already have open.
              {task.handedOffAt && ` Handed off ${ago(task.handedOffAt)}.`}
            </p>
          </>
        )}
        {task.status === 'done' && task.result && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>Collected {ago(task.doneAt)} from RESULT.md</span>
              <CopyButton text={task.result.text} label="Copy answer" />
            </div>
            {task.result.truncated && (
              <p className="text-xs text-amber-800 dark:text-amber-300">The answer file is {fmt(task.result.bytes)} bytes; only the first 256 KB is shown. The full file is in {task.folder}.</p>
            )}
            <div className="max-h-[32rem] overflow-y-auto rounded-md border p-4"><Prose text={task.result.text} /></div>
          </div>
        )}
        {task.status === 'abandoned' && <p className="text-muted-foreground">Abandoned {ago(task.abandonedAt)}. The folder is kept: <span className="font-mono text-xs break-all">{task.folder}</span></p>}
      </CardContent>
    </Card>
  );
}
