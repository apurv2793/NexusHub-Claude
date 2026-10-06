import { useState } from 'react';
import { Link } from 'react-router';
import { toast } from 'sonner';
import { ChevronDown, FlaskConical, KeyRound } from 'lucide-react';
import { api, type PublishedApi } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { errorText, useStudio } from '../lib/data';
import { ago, apiState, duration, plural } from '../lib/words';
import { Confirm, KeyOnceDialog } from '../components/dialogs';
import { CopyButton, Measured, PageHeader, Pill, Stat } from '../components/bits';

export function Apis() {
  const { apis, loaded } = useStudio();
  const [fresh, setFresh] = useState<{ key: string; name: string } | null>(null);

  return (
    <>
      <PageHeader
        title="APIs"
        summary={<>Panels you've shared with other programs. To publish one, open a finished debate and choose <em>Publish as API</em>.</>}
      />
      {!loaded ? (
        <div className="space-y-4">{[0, 1].map((i) => <Skeleton key={i} className="h-56" />)}</div>
      ) : apis.length === 0 ? (
        <p className="rounded-lg border border-dashed p-10 text-center text-muted-foreground">
          Nothing published yet. <Link to="/studio/runs?show=done" className="underline">Pick a finished debate</Link> to publish.
        </p>
      ) : (
        <div className="space-y-4">
          {apis.map((a) => <ApiCard key={a.id} api={a} onNewKey={(key) => setFresh({ key, name: a.name })} />)}
        </div>
      )}
      <KeyOnceDialog apiKey={fresh?.key ?? null} apiName={fresh?.name} onClose={() => setFresh(null)} />
    </>
  );
}

function ApiCard({ api: a, onNewKey }: { api: PublishedApi; onNewKey: (key: string) => void }) {
  const { refresh } = useStudio();
  const [testing, setTesting] = useState(false);
  const st = apiState[a.status] ?? { label: a.status, tone: 'neutral' as const };
  const success = a.totalRequests > 0 ? Math.round((a.successfulRequests / a.totalRequests) * 100) : null;
  const origin = window.location.origin;
  const curl = `curl -X POST ${origin}/v1/run/${a.slug}?wait=true \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: YOUR_KEY" \\
  -d '{"task": "Your question for the panel"}'`;

  const rotate = async () => {
    try {
      const r = await api.rotateApiKey(a.id);
      onNewKey(r.apiKey);
      void refresh();
    } catch (e) {
      toast.error(errorText(e, 'Could not create a key'));
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <CardTitle className="text-base">{a.name}</CardTitle>
            <CardDescription className="font-mono text-xs">/v1/run/{a.slug} · model "{a.slug}"</CardDescription>
          </div>
          <div className="flex items-center gap-3">
            <Pill label={st.label} tone={st.tone} />
            <div className="flex items-center gap-2">
              <Switch
                id={`live-${a.id}`}
                checked={a.status === 'active'}
                onCheckedChange={async (on) => {
                  try {
                    await api.updateApi(a.id, { status: on ? 'active' : 'paused' });
                    toast.success(on ? `${a.name} is live` : `${a.name} paused — callers get an error until you turn it back on`);
                    void refresh();
                  } catch (e) {
                    toast.error(errorText(e));
                  }
                }}
              />
              <Label htmlFor={`live-${a.id}`} className="font-normal">Accept calls</Label>
            </div>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Stat label="Calls">{a.totalRequests}</Stat>
          <Stat label="Succeeded"><Measured value={success != null ? `${success}%` : null} reason="No calls yet" /></Stat>
          <Stat label="Typical time"><Measured value={a.avgLatencyMs ? duration(a.avgLatencyMs) : null} reason="No calls yet" /></Stat>
          <Stat label="Last call">{a.lastInvokedAt ? ago(a.lastInvokedAt) : <span className="text-muted-foreground">never</span>}</Stat>
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-md border bg-muted/40 p-3 text-sm">
          <KeyRound className="size-4 text-muted-foreground" aria-hidden />
          {a.authType === 'none' ? (
            <span>No key required — anyone who can reach this server can call it.</span>
          ) : a.hasKey ? (
            <span>Key <code className="font-mono">{a.apiKeyPrefix}</code> · limit {a.rateLimitPerMinute}/min, {plural(a.concurrencyLimit, 'call')} at once</span>
          ) : (
            <span className="text-amber-800 dark:text-amber-300">No key yet — every call is refused until you create one.</span>
          )}
          <span className="ml-auto">
            {a.hasKey ? (
              <Confirm
                trigger={<Button size="sm" variant="outline">Rotate key</Button>}
                title="Replace this API's key?"
                description="The current key stops working immediately. Anything still using it will be refused until you give it the new key."
                confirmLabel="Replace key"
                onConfirm={rotate}
              />
            ) : (
              <Button size="sm" onClick={() => void rotate()}>Create key</Button>
            )}
          </span>
        </div>

        <Collapsible>
          <CollapsibleTrigger asChild>
            <Button variant="ghost" size="sm" className="-ml-2">How to call it <ChevronDown className="size-4" /></Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="space-y-2 pt-2">
            <pre className="overflow-x-auto rounded-md border bg-muted p-3 text-xs"><code>{curl}</code></pre>
            <div className="flex flex-wrap gap-2">
              <CopyButton text={curl} label="Copy command" />
              <Button asChild size="sm" variant="outline"><a href={`/api/v1/published-apis/${a.id}/openapi.json`} target="_blank" rel="noreferrer">OpenAPI description</a></Button>
            </div>
            <p className="text-xs text-muted-foreground">Works with any Anthropic SDK too: base URL {origin}, model "{a.slug}".</p>
          </CollapsibleContent>
        </Collapsible>

        <div className="flex flex-wrap items-center gap-3 border-t pt-4">
          <Button
            size="sm"
            variant="outline"
            disabled={testing}
            onClick={async () => {
              setTesting(true);
              const t = toast.loading('Running contract tests — this can take a few minutes');
              try {
                const r = await api.runContractTests(a.id);
                toast.success(`${r.passed} passed · ${r.failed} failed · ${r.errored} errored`, { id: t });
                void refresh();
              } catch (e) {
                toast.error(errorText(e), { id: t });
              } finally {
                setTesting(false);
              }
            }}
          >
            <FlaskConical className="size-4" /> {testing ? 'Testing…' : 'Run contract tests'}
          </Button>
          {(a.contractTests ?? []).slice(0, 3).map((t) => (
            <Pill key={t.id} label={`${t.title}: ${t.status}`} tone={t.status === 'passed' ? 'good' : 'bad'} />
          ))}
          {(a.contractTests ?? []).length === 0 && <span className="text-sm text-muted-foreground">No contract tests run yet.</span>}
        </div>
      </CardContent>
    </Card>
  );
}
