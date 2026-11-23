import type { Express, Request, Response } from '../http.ts';
import { state } from '../state.ts';
import { pick, uid } from '../util.ts';
import { assertProviderUrl } from '../net.ts';
import { redactProvider, refreshProvider, refreshAllProviders } from '../services/providerService.ts';
import { isCloudProvider } from '../modelRegistry.ts';
import { cloudUsageReport } from '../cloudSpend.ts';
import { toTrash } from '../trash.ts';

/** Owner rule: keys live in files only. A request that carries a key is refused, never stored. */
const carriesKey = (b: unknown) => !!b && typeof b === 'object' && typeof (b as any).apiKey === 'string' && (b as any).apiKey.trim() !== '';
const KEY_REFUSED = 'Keys are never saved in NexusHub. Put the key in data/provider-keys/<file> and send { apiKeyFile: "<file>" } instead.';

/** Fields a caller may set on a provider. id, status, and measured resources are server-owned. */
const PROVIDER_EDITABLE = [
  'name', 'type', 'baseUrl', 'apiKeyFile', 'enabled', 'defaultModel', 'availableModels',
  'tailscaleNodeId', 'networkRoute', 'dailyTokenCap',
] as const satisfies readonly (keyof ModelProvider)[];
import type { ModelProvider } from '../../shared/types.ts';

export function registerProviderRoutes(app: Express) {
// -------------------------------------------------------------
// REST API Endpoints
// -------------------------------------------------------------

// Providers API
app.get('/api/v1/providers', (req: Request, res: Response) => {
  res.json({ providers: state.providers.map(redactProvider) });
});

// W6: tokens the cloud providers used (today against each daily cap, plus the kept days). Counts only, never keys.
app.get('/api/v1/providers/cloud-usage', (req: Request, res: Response) => {
  res.json(cloudUsageReport(state.providers.filter((p) => p.cloud === true || (isCloudProvider(p) && p.dailyTokenCap !== undefined))));
});

app.post('/api/v1/providers/:id/test', async (req: Request, res: Response) => {
  const { id } = req.params;
  const provider = state.providers.find((p) => p.id === id);
  if (!provider) {
    res.status(404).json({ error: 'Provider not found' });
    return;
  }

  await refreshProvider(provider);
  if (provider.status === 'online') {
    res.json({
      status: 'online',
      latencyMs: provider.latencyMs,
      availableModels: provider.availableModels,
      capabilities: provider.capabilities,
      loadedModelNames: provider.resources?.loadedModelNames ?? [],
      vramUsedMb: provider.resources?.vramUsedMb ?? 0,
    });
  } else {
    res.json({
      status: 'offline',
      error: provider.error,
      diagnostic: `Could not reach ${provider.baseUrl}. Check the service is running and reachable over the network route (${provider.networkRoute ?? 'unknown'}).`,
    });
  }
});

// Refresh all providers on demand (the watchdog also does this every 30s)
app.post('/api/v1/providers/refresh-all', async (req: Request, res: Response) => {
  await refreshAllProviders();
  res.json({ providers: state.providers.map(redactProvider), refreshedAt: new Date().toISOString() });
});

app.put('/api/v1/providers/:id', (req: Request, res: Response) => {
  const { id } = req.params;
  const index = state.providers.findIndex((p) => p.id === id);
  if (index === -1) {
    res.status(404).json({ error: 'Provider not found' });
    return;
  }

  const updates: Partial<ModelProvider> = pick<ModelProvider>(req.body, PROVIDER_EDITABLE);
  // Keys are never sent to the client, so an edit form posts an empty key
  // when it was not changed: treat empty as "keep the stored key".
  if (carriesKey(req.body)) return void res.status(400).json({ error: KEY_REFUSED });
  if (updates.dailyTokenCap !== undefined && !(Number.isInteger(updates.dailyTokenCap) && updates.dailyTokenCap >= 0)) {
    res.status(400).json({ error: 'dailyTokenCap must be a whole number of tokens (0 or more).' });
    return;
  }
  if (updates.baseUrl !== undefined) {
    try {
      updates.baseUrl = assertProviderUrl(updates.baseUrl);
    } catch (err: any) {
      res.status(400).json({ error: err.message });
      return;
    }
  }
  if (updates.tailscaleNodeId) {
    const node = state.tailscaleNodes.find((n) => n.id === updates.tailscaleNodeId);
    if (node) {
      updates.tailscaleIp = node.tailscaleIp;
      updates.tailscaleHostname = node.hostname;
      updates.networkRoute = node.meshType === 'derp_relay' ? 'tailscale_derp' : 'tailscale_direct';
      if (!node.hostedProviderIds.includes(id)) {
        node.hostedProviderIds.push(id);
      }
    }
  }

  Object.assign(state.providers[index], updates);
  res.json({ provider: redactProvider(state.providers[index]) });
});

app.post('/api/v1/providers', (req: Request, res: Response) => {
  const payload = req.body || {};
  if (carriesKey(payload)) return void res.status(400).json({ error: KEY_REFUSED });
  if (!payload.name || !payload.baseUrl) {
    res.status(400).json({ error: 'name and baseUrl are required' });
    return;
  }
  let baseUrl: string;
  try {
    baseUrl = assertProviderUrl(payload.baseUrl);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
    return;
  }

  const newId = uid('prov'); // server-assigned: a client-chosen id could collide with an existing provider
  let tsIp = payload.tailscaleIp;
  let tsHostname = payload.tailscaleHostname;
  let networkRoute = payload.networkRoute || 'local_loopback';

  if (payload.tailscaleNodeId) {
    const node = state.tailscaleNodes.find((n) => n.id === payload.tailscaleNodeId);
    if (node) {
      tsIp = node.tailscaleIp;
      tsHostname = node.hostname;
      networkRoute = node.meshType === 'derp_relay' ? 'tailscale_derp' : 'tailscale_direct';
      if (!node.hostedProviderIds.includes(newId)) {
        node.hostedProviderIds.push(newId);
      }
    }
  }

  const newProvider: ModelProvider = {
    id: newId,
    name: payload.name,
    type: payload.type || 'ollama',
    baseUrl,
    apiKeyFile: typeof payload.apiKeyFile === 'string' && payload.apiKeyFile ? payload.apiKeyFile : undefined,
    enabled: true,
    // Honesty: nothing is measured until the watchdog (or /providers/:id/test)
    // actually probes the endpoint. No invented models, latency, or resources.
    status: 'untested',
    availableModels: payload.availableModels || [],
    defaultModel: payload.defaultModel || (payload.availableModels && payload.availableModels[0]) || '',
    tailscaleNodeId: payload.tailscaleNodeId,
    tailscaleIp: tsIp,
    tailscaleHostname: tsHostname,
    networkRoute,
    resources: {
      vramUsedMb: 0,
      vramTotalMb: 0,
      ramUsedMb: 0,
      ramTotalMb: 0,
      cpuPercent: 0,
      gpuPercent: 0,
      loadedModelNames: [],
      contextLengthSupported: 0,
      inferenceSpeedTps: 0,
      temperatureC: 0,
    },
  };

  state.providers.push(newProvider);
  res.status(201).json({ provider: redactProvider(newProvider) });
});

app.delete('/api/v1/providers/:id', (req: Request, res: Response) => {
  const { id } = req.params;
  const index = state.providers.findIndex((p) => p.id === id);
  if (index === -1) {
    res.status(404).json({ error: 'Provider not found' });
    return;
  }
  toTrash('provider', id, state.providers[index]);
  state.providers.splice(index, 1);
  res.json({ success: true });
});

// Workflows API
}
