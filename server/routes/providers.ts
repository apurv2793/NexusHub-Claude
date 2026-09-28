import type { Express, Request, Response } from 'express';
import { state } from '../state.ts';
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

  const start = Date.now();
  try {
    if (provider.type === 'ollama') {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4000);
      const pingRes = await fetch(`${provider.baseUrl}/api/tags`, { signal: controller.signal });
      clearTimeout(timeout);
      if (pingRes.ok) {
        const data = await pingRes.json();
        const models = Array.isArray(data?.models) ? data.models.map((m: any) => m.name) : [];
        provider.status = 'online';
        provider.latencyMs = Date.now() - start;
        if (models.length > 0) provider.availableModels = models;
        provider.lastChecked = new Date().toISOString();
        res.json({ status: 'online', latencyMs: provider.latencyMs, availableModels: provider.availableModels });
        return;
      }
    } else if (provider.type === 'lmstudio' || provider.type === 'custom_openai') {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4000);
      const headers: Record<string, string> = {};
      if (provider.apiKey) headers['Authorization'] = `Bearer ${provider.apiKey}`;
      const pingRes = await fetch(`${provider.baseUrl}/models`, { headers, signal: controller.signal });
      clearTimeout(timeout);
      if (pingRes.ok) {
        const data = await pingRes.json();
        const models = Array.isArray(data?.data) ? data.data.map((m: any) => m.id) : [];
        provider.status = 'online';
        provider.latencyMs = Date.now() - start;
        if (models.length > 0) provider.availableModels = models;
        provider.lastChecked = new Date().toISOString();
        res.json({ status: 'online', latencyMs: provider.latencyMs, availableModels: provider.availableModels });
        return;
      }
    } else if (provider.type === 'gemini') {
      provider.status = process.env.GEMINI_API_KEY ? 'online' : 'offline';
      provider.latencyMs = 85;
      provider.lastChecked = new Date().toISOString();
      res.json({ status: provider.status, latencyMs: provider.latencyMs, availableModels: provider.availableModels });
      return;
    } else if (provider.type === 'simulation') {
      provider.status = 'online';
      provider.latencyMs = 12;
      provider.lastChecked = new Date().toISOString();
      res.json({ status: 'online', latencyMs: 12, availableModels: provider.availableModels });
      return;
    }

    throw new Error('Local server connection refused');
  } catch (err: any) {
    provider.status = 'offline';
    provider.error = err.message || 'Connection refused. Ensure local daemon is running and CORS/port is open.';
    provider.lastChecked = new Date().toISOString();
    res.json({
      status: 'offline',
      error: provider.error,
      diagnostic: `Could not reach ${provider.baseUrl}. If running Ollama, ensure OLLAMA_ORIGINS="*" is set if connecting from a remote origin, or run Ollama locally.`,
    });
  }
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
