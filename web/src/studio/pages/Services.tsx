import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { KeyRound, Plus } from 'lucide-react';
import { api, type FleetLoad, type ServiceOverview } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { errorText, useStudio } from '../lib/data';
import { Confirm, InlineError } from '../components/dialogs';
import { CopyButton, Measured, Named, PageHeader, Pill } from '../components/bits';
import { ago, duration, machineName, type Tone } from '../lib/words';

// Use-case services (docs/SERVICES.md): what each one does, what serves it right
// now, its rules, how it's used, and who may call it.

const stageTone: Record<string, Tone> = { live: 'good', canary: 'attention', shadow: 'live', planned: 'neutral' };
const stageWord: Record<string, string> = { live: 'In use', canary: 'Trying out', shadow: 'Shadow test', planned: 'Planned' };

/**
 * UI audit H5: the model a service names is not always in memory. Shows what the machines report right now
 * (GET /api/v1/fleet/load): loaded, not loaded (it loads on the first call, which is slower), or "—" when no
 * machine could be asked.
 */
function LoadedNow({ model, loaded }: { model?: string; loaded: Set<string> | null }) {
  if (!model) return null;
  if (!loaded) return <Measured value={null} reason="Couldn't ask the machines what is loaded" />;
  return loaded.has(model)
    ? <Pill tone="good" label="In memory now" />
    : <Pill tone="neutral" label="Not loaded: first call loads it (slower)" />;
}
const kindWords: Record<string, string> = {
  model: 'One answer from a model',
  decision: 'A yes / no decision',
  workflow: 'A panel debate, run as a job',
};

export function Services() {
  const { providers } = useStudio();
  const [data, setData] = useState<ServiceOverview[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fleet, setFleet] = useState<FleetLoad | null>(null);
  const load = () => api.servicesOverview().then((d) => setData(d.services)).catch((e) => setError(errorText(e)));
  useEffect(() => {
    void load();
    api.fleetLoad().then(setFleet, () => setFleet(null));
  }, []);
  const names = Object.fromEntries(providers.map((p) => [p.id, machineName[p.id] ?? p.name]));
  // Models any machine reports loaded right now; null when no machine could be asked.
  const asked = fleet?.machines.filter((m) => m.loaded !== null) ?? [];
  const loaded = asked.length ? new Set(asked.flatMap((m) => m.loaded!.map((x) => x.model))) : null;
  // A link from Today (/services#manifold.supervisor) scrolls to that service once the cards exist.
  useEffect(() => {
    const id = decodeURIComponent(window.location.hash.slice(1));
    if (data && id) document.getElementById(id)?.scrollIntoView({ block: 'start' });
  }, [data]);

  if (error) return <InlineError>{error}</InlineError>;
  if (!data) return <div className="space-y-3"><Skeleton className="h-10 w-1/2" /><Skeleton className="h-64" /></div>;

  return (
    <>
      <PageHeader
        title="Services"
        summary={`${data.filter((s) => s.available).length} of ${data.length} services are ready. Other systems (Manifold, Greyspace) call these by name; NexusHub picks the model. Numbers shown are measured; "—" means not measured.`}
      />
      <div className="space-y-6">
        {data.map((s) => (
          <ServiceCard key={s.id} s={s} names={names} loaded={loaded} onChange={() => void load()} />
        ))}
      </div>
    </>
  );
}

function ServiceCard({ s, names, loaded, onChange }: { s: ServiceOverview; names: Record<string, string>; loaded: Set<string> | null; onChange: () => void }) {
  const u = s.usage ?? {};
  const n = (k: string) => (u[k] as number | null | undefined) ?? null;
  return (
    <Card id={s.id} className="scroll-mt-20">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2 text-lg">
          <Named name={s.label} id={s.id} />
          <Pill tone={stageTone[s.stage] ?? 'neutral'} label={stageWord[s.stage] ?? s.stage} />
          <Pill tone={s.available ? 'good' : 'bad'} label={s.available ? 'Ready' : 'Not ready'} />
        </CardTitle>
        <CardDescription>{kindWords[s.kind] ?? s.kind}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5 text-sm">
        {s.problem && <InlineError>{s.problem}</InlineError>}

        <div className="grid gap-5 md:grid-cols-2">
          <section>
            <h3 className="mb-1 font-medium">Served by, right now</h3>
            {s.kind === 'model' && s.servedBy?.model ? (
              <div className="space-y-1">
                <p>
                  <Named name={s.servedBy.modelLabel ?? s.servedBy.model} id={s.servedBy.model} /> on {names[s.servedBy.provider ?? ''] ?? s.servedBy.provider}
                  {s.servedBy.usedFallback && <span className="text-amber-700 dark:text-amber-300"> — backup model ({s.servedBy.reason})</span>}
                </p>
                <LoadedNow model={s.servedBy.model} loaded={loaded} />
              </div>
            ) : s.servedBy?.panel ? (
              <ul className="space-y-0.5">
                {s.servedBy.panel.map((a) => (
                  <li key={a.name} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span>{a.name} <span className="text-muted-foreground">· <Named name={a.modelLabel ?? a.model} id={a.model} /></span></span>
                    <LoadedNow model={a.model} loaded={loaded} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-muted-foreground">Nothing can serve it right now.</p>
            )}
          </section>

          <section>
            <h3 className="mb-1 font-medium">Rules</h3>
            <ul className="space-y-0.5">
              <li>Time limit: {duration(s.deadlineSeconds * 1000)}</li>
              <li>{s.dataRule}</li>
              {s.verificationSpec && <li className="text-muted-foreground [overflow-wrap:anywhere]">Verification: {s.verificationSpec}</li>}
            </ul>
          </section>
        </div>

        <section>
          <h3 className="mb-2 font-medium">Use</h3>
          {s.kind === 'model' ? (
            <dl className="grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-4">
              <Stat label="Calls kept (30 days)" value={n('keptCalls')} />
              <Stat label="Verified by caller" value={n('verified') == null ? null : n('verified')! + (n('backtested') ?? 0)} />
              <Stat label="Rejected by caller" value={n('notVerified')} />
              <Stat label="Waiting for verdict" value={n('awaitingFeedback')} />
              <Stat label="Verified rate, 7 days" value={n('verifiedRate7d') != null ? `${Math.round(n('verifiedRate7d')! * 100)}%` : null} />
              <Stat label="Typical answer time" value={n('medianLatencyMs') != null ? duration(n('medianLatencyMs')) : null} />
              <Stat label="Backtested" value={n('backtested')} />
            </dl>
          ) : (
            <dl className="grid grid-cols-2 gap-x-6 gap-y-1 sm:grid-cols-4">
              <Stat label="Runs" value={n('runs')} />
              <Stat label="Finished" value={n('succeeded')} />
              <Stat label="Failed" value={n('failed')} />
              <Stat label="Average run time" value={n('avgLatencyMs') != null ? duration(n('avgLatencyMs')) : null} />
            </dl>
          )}
        </section>

        <section>
          <h3 className="mb-1 font-medium">How to call it</h3>
          <div className="flex flex-wrap items-center gap-2">
            <code className="rounded bg-muted px-2 py-1 text-xs">POST /v1/services/{s.id}</code>
            <CopyButton text={`POST http://127.0.0.1:3200/v1/services/${s.id}`} label="Copy" />
            <span className="text-xs text-muted-foreground">Contract: docs/SERVICES.md</span>
          </div>
        </section>

        <Keys s={s} onChange={onChange} />
      </CardContent>
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: string | number | null }) {
  return (
    <div>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-medium">
        {/* a measured zero is a real answer, not "unmeasured" */}
        <Measured value={value === 0 ? '0' : value} reason="Nothing measured yet" />
      </dd>
    </div>
  );
}

function Keys({ s, onChange }: { s: ServiceOverview; onChange: () => void }) {
  const workflowKey = s.kind === 'workflow' ? (s.usage?.apiKeyPrefix as string | null) : null;
  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="font-medium">Who may call it</h3>
        <NewKey service={s.id} onCreated={onChange} />
      </div>
      {workflowKey && (
        <p className="mb-2 text-xs text-muted-foreground">
          Also accepts its panel API key ({workflowKey}) — managed on the APIs page.
        </p>
      )}
      {s.keys.length === 0 ? (
        <p className="text-muted-foreground">No caller keys yet.</p>
      ) : (
        <div className="rounded-lg border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Caller</TableHead>
                <TableHead>Key starts with</TableHead>
                <TableHead className="hidden sm:table-cell">Created</TableHead>
                <TableHead className="hidden sm:table-cell">Last used</TableHead>
                <TableHead className="text-right"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {s.keys.map((k) => (
                <TableRow key={k.id}>
                  <TableCell>{k.caller}</TableCell>
                  <TableCell className="font-mono text-xs">{k.keyPrefix}</TableCell>
                  <TableCell className="hidden sm:table-cell">{ago(k.createdAt)}</TableCell>
                  <TableCell className="hidden sm:table-cell">{k.lastUsedAt ? ago(k.lastUsedAt) : 'never'}</TableCell>
                  <TableCell className="text-right">
                    <Confirm
                      trigger={<Button variant="ghost" size="sm">Revoke</Button>}
                      title={`Revoke ${k.caller}'s key?`}
                      description={`${k.caller} will get "Invalid key" on its next call to ${s.label}. This can't be undone; you can issue a new key.`}
                      confirmLabel="Revoke key"
                      onConfirm={async () => {
                        try {
                          await api.revokeServiceKey(k.id);
                          toast.success(`Revoked ${k.caller}'s key`);
                          onChange();
                        } catch (e) {
                          toast.error(errorText(e, 'Could not revoke the key'));
                        }
                      }}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </section>
  );
}

function NewKey({ service, onCreated }: { service: string; onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [caller, setCaller] = useState('');
  const [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const close = (o: boolean) => {
    setOpen(o);
    if (!o) {
      setKey(null);
      setCaller('');
    }
  };
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm"><Plus className="size-4" /> New key</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New caller key</DialogTitle>
          <DialogDescription>Each caller gets its own key, so one can be revoked without affecting the others.</DialogDescription>
        </DialogHeader>
        {key ? (
          <div className="space-y-2">
            <p className="text-sm font-medium"><KeyRound className="mr-1 inline size-4" />Copy it now — it is shown only once.</p>
            <code className="block break-all rounded bg-muted p-2 text-xs">{key}</code>
            <CopyButton text={key} label="Copy key" />
            <p className="text-xs text-muted-foreground">Give it to the caller through a private file, not a chat. NexusHub keeps only a scrambled copy.</p>
          </div>
        ) : (
          <div className="space-y-2">
            <Label htmlFor="caller">Who will use it?</Label>
            <Input id="caller" placeholder="e.g. manifold, greyspace" value={caller} onChange={(e) => setCaller(e.target.value)} />
          </div>
        )}
        <DialogFooter>
          {key ? (
            <Button onClick={() => close(false)}>Done</Button>
          ) : (
            <Button
              disabled={!caller.trim() || busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const r = await api.createServiceKey(service, caller.trim());
                  setKey(r.apiKey);
                  onCreated();
                } catch (e) {
                  toast.error(errorText(e, 'Could not create the key'));
                } finally {
                  setBusy(false);
                }
              }}
            >
              Create key
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
