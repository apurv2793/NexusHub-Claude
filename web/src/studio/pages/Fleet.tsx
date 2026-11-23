import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Plus, RefreshCw } from 'lucide-react';
import { api, type FleetLoad, type TailscaleNode } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { errorText, realProviders, useMachineCount, useStudio } from '../lib/data';
import { ago, duration, machinesSentence, machineWord, nodeState, switchedOffWhy } from '../lib/words';
import { Confirm, InlineError } from '../components/dialogs';
import { Measured, Named, PageHeader, Pill } from '../components/bits';

export function Fleet() {
  const { providers, refresh, loaded, health } = useStudio();
  const fleet = realProviders(providers);
  const count = useMachineCount();
  const rowOf = Object.fromEntries(count.rows.map((r) => [r.id, r]));
  const [checking, setChecking] = useState(false);

  const checkAll = async () => {
    setChecking(true);
    try {
      await api.refreshProviders();
      await refresh();
      toast.success('Checked every provider');
    } catch (e) {
      toast.error(errorText(e, 'Check failed'));
    } finally {
      setChecking(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Fleet"
        summary={loaded ? `${machinesSentence(count)}${count.switchedOff.length ? ` · switched off on purpose: ${count.switchedOff.map((r) => r.name).join(', ')}` : ''}. Numbers shown are measured; "—" means not measured.` : 'Loading…'}
        actions={
          <>
            <Button variant="outline" onClick={() => void checkAll()} disabled={checking}>
              <RefreshCw className={checking ? 'size-4 animate-spin' : 'size-4'} /> {checking ? 'Checking…' : 'Check all'}
            </Button>
            <AddProvider />
          </>
        }
      />

      <MemoryAndLoad />

      <section aria-labelledby="providers" className="mb-10">
        <h2 id="providers" className="mb-3 text-lg font-semibold">Model providers</h2>
        <div className="rounded-lg border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Provider</TableHead>
                <TableHead>State</TableHead>
                <TableHead className="hidden md:table-cell">Models</TableHead>
                <TableHead className="hidden sm:table-cell">Response time</TableHead>
                <TableHead className="text-right"><span className="sr-only">Actions</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {fleet.map((p) => {
                const row = rowOf[p.id];
                const off = row?.state === 'switched_off';
                const st = row ? machineWord[row.state] : { label: p.status, tone: 'neutral' as const };
                return (
                  <TableRow key={p.id} className={off ? 'opacity-60' : undefined}>
                    <TableCell className="whitespace-normal min-w-[12rem]">
                      <div className="font-medium">{p.name}</div>
                      <div className="text-xs text-muted-foreground">{p.type}{p.hasApiKey ? ' · key stored' : ''}</div>
                      {off ? <div className="mt-1 max-w-sm text-xs text-muted-foreground">{switchedOffWhy(row.offBecause)}{row.offBecause === 'local_only' && health?.brain ? ` Its seats run on ${health.brain}.` : ''}</div>
                        : p.status === 'offline' && p.error && <div className="mt-1 max-w-sm text-xs text-destructive line-clamp-2">{p.error}</div>}
                    </TableCell>
                    <TableCell><Pill label={st.label} tone={st.tone} /></TableCell>
                    <TableCell className="hidden md:table-cell text-sm whitespace-normal">
                      {(p.availableModels?.length ?? 0) === 0 ? <span className="text-muted-foreground">none found</span> : (
                        <span title={p.availableModels!.join('\n')}>{p.defaultModel || p.availableModels![0]}{p.availableModels!.length > 1 ? ` +${p.availableModels!.length - 1}` : ''}</span>
                      )}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell"><Measured value={p.status === 'online' && p.latencyMs ? duration(p.latencyMs) : null} /></TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      <ProviderActions id={p.id} name={p.name} />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      </section>

      <Machines />
    </>
  );
}

function ProviderActions({ id, name }: { id: string; name: string }) {
  const { refresh } = useStudio();
  const [busy, setBusy] = useState(false);
  return (
    <div className="inline-flex gap-2">
      <Button
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const r = await api.testProvider(id);
            if (r.status === 'online') toast.success(`${name} answered${r.latencyMs ? ` in ${duration(r.latencyMs)}` : ''}`);
            else toast.error(`${name} did not answer`, { description: r.error ?? r.diagnostic });
            await refresh();
          } catch (e) {
            toast.error(errorText(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? 'Testing…' : 'Test'}
      </Button>
      <Confirm
        trigger={<Button size="sm" variant="ghost" className="text-destructive hover:text-destructive">Remove</Button>}
        title={`Remove ${name}?`}
        description="Agents that use this provider will fail until you point them at another one. The model server itself is not touched."
        confirmLabel="Remove provider"
        onConfirm={async () => {
          try {
            await api.removeProvider(id);
            toast.success(`${name} removed`);
            await refresh();
          } catch (e) {
            toast.error(errorText(e));
          }
        }}
      />
    </div>
  );
}

function AddProvider() {
  const { refresh } = useStudio();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', type: 'ollama', baseUrl: 'http://localhost:11434', apiKeyFile: '', defaultModel: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const { provider } = await api.addProvider({ ...form, apiKeyFile: form.apiKeyFile || undefined, defaultModel: form.defaultModel || undefined });
      await api.testProvider(provider.id).catch(() => undefined); // check it straight away
      await refresh();
      toast.success(`${provider.name} added`);
      setOpen(false);
      setForm({ name: '', type: 'ollama', baseUrl: 'http://localhost:11434', apiKeyFile: '', defaultModel: '' });
    } catch (e) {
      setError(errorText(e, 'Could not add the provider'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><Plus className="size-4" /> Add provider</Button></DialogTrigger>
      <DialogContent>
        <form onSubmit={(e) => { e.preventDefault(); void submit(); }} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Add a model provider</DialogTitle>
            <DialogDescription>
              A server that runs models (Ollama, LM Studio, or any OpenAI-compatible endpoint). For safety, NexusHub only connects to this
              machine, your Tailscale network, or hosts listed in <code>ALLOWED_PROVIDER_HOSTS</code>.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="p-name">Name</Label>
            <Input id="p-name" required value={form.name} onChange={(e) => set('name')(e.target.value)} placeholder="Studio Mac — Ollama" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="p-type">Kind</Label>
            <Select value={form.type} onValueChange={(v) => {
              set('type')(v);
              set('baseUrl')(v === 'ollama' ? 'http://localhost:11434' : v === 'lmstudio' ? 'http://localhost:1234' : '');
            }}>
              <SelectTrigger id="p-type" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ollama">Ollama</SelectItem>
                <SelectItem value="lmstudio">LM Studio</SelectItem>
                <SelectItem value="custom_openai">Other (OpenAI-compatible)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="p-url">Address</Label>
            <Input id="p-url" required value={form.baseUrl} onChange={(e) => set('baseUrl')(e.target.value)} placeholder="http://100.x.y.z:11434" />
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="p-model">Default model <span className="font-normal text-muted-foreground">(optional)</span></Label>
              <Input id="p-model" value={form.defaultModel} onChange={(e) => set('defaultModel')(e.target.value)} placeholder="qwen2.5:7b" />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="p-key">Key file <span className="font-normal text-muted-foreground">(optional · in data/provider-keys/, keys are never typed here)</span></Label>
              <Input id="p-key" autoComplete="off" value={form.apiKeyFile} onChange={(e) => set('apiKeyFile')(e.target.value)} placeholder="openrouter.key" />
            </div>
          </div>
          <InlineError>{error}</InlineError>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={busy || !form.name || !form.baseUrl}>{busy ? 'Adding…' : 'Add and test'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Machines() {
  const [nodes, setNodes] = useState<TailscaleNode[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // State is set in the promise callbacks, never synchronously, so calling load() from an effect is safe.
  const load = () =>
    api.nodes().then(
      (r) => { setNodes(r.nodes); setError(null); },
      (e) => setError(errorText(e)),
    );
  useEffect(() => { void load(); }, []);

  return (
    <section aria-labelledby="machines">
      <h2 id="machines" className="mb-1 text-lg font-semibold">Machines</h2>
      <p className="mb-3 text-sm text-muted-foreground">Computers on your Tailscale network that host models. GPU load and temperature can't be read remotely, so they aren't shown.</p>
      <InlineError>{error}</InlineError>
      {nodes && nodes.length === 0 && <p className="rounded-lg border border-dashed p-6 text-center text-muted-foreground">No machines registered.</p>}
      <div className="grid gap-4 md:grid-cols-2">
        {nodes?.map((n) => {
          const st = nodeState[n.status] ?? { label: n.status, tone: 'neutral' as const };
          const vramKnown = n.vramTotalMb > 0;
          return (
            <Card key={n.id}>
              <CardHeader>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <CardTitle className="text-base">{n.name}</CardTitle>
                    <CardDescription className="font-mono text-xs">{n.tailscaleIp} · {n.os}</CardDescription>
                  </div>
                  <Pill label={st.label} tone={st.tone} />
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div className="grid grid-cols-2 gap-3">
                  <div><div className="text-xs text-muted-foreground">Ping</div><Measured value={n.pingMs ? `${n.pingMs} ms` : null} /></div>
                  <div><div className="text-xs text-muted-foreground">Last seen</div>{ago(n.lastSeen)}</div>
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-xs text-muted-foreground">
                    <span>GPU memory in use{n.gpuName && n.gpuName !== 'Unknown GPU' ? ` · ${n.gpuName}` : ''}</span>
                    <span>{vramKnown ? `${(n.vramUsedMb / 1024).toFixed(1)} of ${(n.vramTotalMb / 1024).toFixed(0)} GB` : <Measured value={null} reason="Total GPU memory not known for this machine" />}</span>
                  </div>
                  {vramKnown && <Progress value={(n.vramUsedMb / n.vramTotalMb) * 100} aria-label="GPU memory in use" />}
                </div>
                <div className="flex flex-wrap gap-1">
                  {n.hostedModels.length === 0 ? <span className="text-muted-foreground">No models listed</span> : n.hostedModels.map((m) => <Badge key={m} variant="secondary" className="font-mono text-xs">{m}</Badge>)}
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy === n.id}
                  onClick={async () => {
                    setBusy(n.id);
                    try {
                      await api.refreshNode(n.id);
                      toast.success(`Checked ${n.name}`);
                    } catch (e) {
                      toast.error(`${n.name} didn't answer`, { description: errorText(e) });
                    } finally {
                      setBusy(null);
                      void load();
                    }
                  }}
                >
                  <RefreshCw className={busy === n.id ? 'size-4 animate-spin' : 'size-4'} /> {busy === n.id ? 'Checking…' : 'Check now'}
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </section>
  );
}

/** Read-only: what each machine holds in memory now, and how the models were used (docs/OPERATING-MODEL.md). */
function MemoryAndLoad() {
  const [data, setData] = useState<FleetLoad | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () =>
    api.fleetLoad().then(
      (d) => { setData(d); setError(null); },
      (e) => setError(errorText(e, 'Could not read machine load')),
    );
  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 15000);
    return () => clearInterval(t);
  }, []);

  return (
    <section aria-labelledby="load" className="mb-10">
      <h2 id="load" className="mb-1 text-lg font-semibold">Memory &amp; load</h2>
      <p className="mb-3 text-sm text-muted-foreground">
        What each machine holds in memory right now, and how often a model had to be loaded before it could answer (a "swap"). Refreshes every 15 s.
      </p>
      {error && <InlineError>{error}</InlineError>}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {data?.machines.map((m) => {
          const used = m.loadedGb;
          return (
            <Card key={m.providerId}>
              <CardHeader className="pb-2">
                <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                  {m.label}
                  {m.windowNow ? <Pill tone="attention" label={`${m.windowNow.name} window (until ${m.windowNow.to})`} /> : <Pill tone={m.online ? 'good' : 'bad'} label={m.online ? 'Online' : 'Offline'} />}
                </CardTitle>
                <CardDescription>
                  {m.memoryGb} GB memory{m.maxLoadedModels ? ` · up to ${m.maxLoadedModels} models loaded at once` : ''}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                <div>
                  <div className="mb-1 flex justify-between text-xs text-muted-foreground">
                    <span>Held by loaded models</span>
                    <span><Measured value={used != null ? `${used} of ${m.memoryGb} GB` : null} reason="This machine doesn't report model memory" /></span>
                  </div>
                  <Progress value={used != null ? Math.min(100, (used / m.memoryGb) * 100) : 0} aria-label="Memory held by loaded models" />
                </div>
                {m.loaded === null ? (
                  <p className="text-muted-foreground">Couldn't ask the machine what's loaded.</p>
                ) : m.loaded.length === 0 ? (
                  <p className="text-muted-foreground">No model loaded right now.</p>
                ) : (
                  <ul className="space-y-1">
                    {m.loaded.map((x) => (
                      <li key={x.model} className="flex justify-between gap-2">
                        <Named className="truncate" name={x.label ?? x.model} id={x.label ? x.model : null} />
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {x.gb != null ? `${x.gb} GB` : ''}{x.unloadsAt ? ` · unloads ${until(x.unloadsAt)}` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {m.notes && <p className="text-xs text-muted-foreground">{m.notes}</p>}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <h3 className="mb-2 mt-6 text-base font-semibold">Calls per model, last 24 hours</h3>
      <div className="rounded-lg border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Model</TableHead>
              <TableHead className="hidden sm:table-cell">Machine</TableHead>
              <TableHead className="text-right">Calls</TableHead>
              <TableHead className="text-right">Typical time</TableHead>
              <TableHead className="hidden md:table-cell text-right">Slowest 10%</TableHead>
              <TableHead className="text-right">Swaps</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data && data.activity.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="text-muted-foreground">No debate calls in the last 24 hours.</TableCell>
              </TableRow>
            )}
            {data?.activity.map((a) => (
              <TableRow key={`${a.provider}|${a.model}`}>
                <TableCell className="font-mono text-xs">{a.model}</TableCell>
                <TableCell className="hidden sm:table-cell text-xs">{a.provider}</TableCell>
                <TableCell className="text-right">{a.calls}</TableCell>
                <TableCell className="text-right">{duration(a.medianMs)}</TableCell>
                <TableCell className="hidden md:table-cell text-right">{duration(a.p90Ms)}</TableCell>
                <TableCell className="text-right">
                  {a.modelLoads ? `${a.modelLoads} (${a.modelLoadSeconds} s waiting)` : <Measured value={null} reason="No swap measured (older calls weren't timed for this)" />}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}

function until(iso: string): string {
  const min = Math.round((new Date(iso).getTime() - Date.now()) / 60000);
  if (min > 24 * 60) return 'when idle';
  return min <= 0 ? 'now' : `in ${min} min`;
}
