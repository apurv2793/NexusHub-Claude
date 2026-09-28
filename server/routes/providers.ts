import type { Express, Request, Response } from 'express';
import { state } from '../state.ts';
import { refreshProvider, refreshAllProviders } from '../services/providerService.ts';
import type { ModelProvider } from '../../src/types/index.ts';

export function registerProviderRoutes(app: Express) {
// -------------------------------------------------------------
// REST API Endpoints
// -------------------------------------------------------------

// Providers API
app.get('/api/v1/providers', (req: Request, res: Response) => {
  res.json({ providers: state.providers });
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
  res.json({ providers: state.providers, refreshedAt: new Date().toISOString() });
});

app.put('/api/v1/providers/:id', (req: Request, res: Response) => {
  const { id } = req.params;
  const index = state.providers.findIndex((p) => p.id === id);
  if (index === -1) {
    res.status(404).json({ error: 'Provider not found' });
    return;
  }

  const updates = req.body;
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

  state.providers[index] = { ...state.providers[index], ...updates };
  res.json({ provider: state.providers[index] });
});

app.post('/api/v1/providers', (req: Request, res: Response) => {
  const payload = req.body;
  if (!payload.name || !payload.baseUrl) {
    res.status(400).json({ error: 'name and baseUrl are required' });
    return;
  }

  const newId = payload.id || `prov-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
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
    baseUrl: payload.baseUrl,
    apiKey: payload.apiKey,
    enabled: true,
    status: 'online',
    latencyMs: payload.latencyMs || 15,
    availableModels: payload.availableModels && payload.availableModels.length > 0
      ? payload.availableModels
      : ['llama3.2:latest', 'qwen2.5:7b'],
    defaultModel: payload.defaultModel || (payload.availableModels && payload.availableModels[0]) || 'llama3.2:latest',
    tailscaleNodeId: payload.tailscaleNodeId,
    tailscaleIp: tsIp,
    tailscaleHostname: tsHostname,
    networkRoute,
    resources: payload.resources || {
      vramUsedMb: 6144,
      vramTotalMb: 24576,
      ramUsedMb: 14200,
      ramTotalMb: 32768,
      cpuPercent: 22,
      gpuPercent: 45,
      loadedModelNames: payload.availableModels ? [payload.availableModels[0]] : ['llama3.2:latest'],
      contextLengthSupported: 32768,
      inferenceSpeedTps: 42.5,
      temperatureC: 58,
    },
  };

  state.providers.push(newProvider);
  res.status(201).json({ provider: newProvider });
});

app.delete('/api/v1/providers/:id', (req: Request, res: Response) => {
  const { id } = req.params;
  const index = state.providers.findIndex((p) => p.id === id);
  if (index === -1) {
    res.status(404).json({ error: 'Provider not found' });
    return;
  }
  state.providers.splice(index, 1);
  res.json({ success: true });
});

// Workflows API
}
