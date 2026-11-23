import type { Express, Request, Response } from '../http.ts';
import { sitDryRun } from '../sit.ts';
import { state } from '../state.ts';
import type { TailscaleNode } from '../../shared/types.ts';
import { keyFor, openAiBaseUrl, redactProvider } from '../services/providerService.ts';
import { uid } from '../util.ts';
import { assertIp } from '../net.ts';
import { isCloudProvider, isYugaModel } from '../modelRegistry.ts';
import { toTrash } from '../trash.ts';
import { assertUnderCap, recordCloudUsage } from '../cloudSpend.ts';

// -------------------------------------------------------------
// Real telemetry helpers — nothing here is invented. If a metric
// cannot be measured remotely, it stays 0 and is listed under
// `unmeasurable` in the response.
// -------------------------------------------------------------

const PROBE_TIMEOUT_MS = 8000;

function nodeOllamaUrl(node: TailscaleNode): string {
  return node.endpoints?.ollama || `http://${node.tailscaleIp}:11434`;
}

async function timedGet(url: string, timeoutMs = PROBE_TIMEOUT_MS): Promise<{ res: globalThis.Response; latencyMs: number }> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const start = Date.now();
  try {
    const res = await fetch(url, { signal: controller.signal });
    return { res, latencyMs: Date.now() - start };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Probe a node for real telemetry: ping, installed models (/api/tags),
 * loaded models + true VRAM footprint (/api/ps). GPU/CPU/temperature/RAM
 * are not exposed by Ollama/LM Studio and are left untouched (0 = unknown).
 */
async function probeNode(node: TailscaleNode): Promise<{ measured: string[]; error?: string }> {
  const measured: string[] = [];
  const target = node.endpoints?.ollama || node.endpoints?.lmstudio || `http://${node.tailscaleIp}:11434`;
  const isOllama = !target.includes(':1234');
  const probePath = isOllama ? '/api/tags' : '/v1/models';

  const { res, latencyMs } = await timedGet(target + probePath);
  if (!res.ok) throw new Error(`${target}${probePath} returned ${res.status}`);
  node.pingMs = latencyMs;
  node.status = 'connected';
  node.lastSeen = new Date().toISOString();
  measured.push('pingMs', 'status');

  const data = await res.json();
  if (isOllama) {
    node.hostedModels = (data.models || []).map((m: any) => m.name);
    measured.push('hostedModels');
    try {
      const ps = await timedGet(`${target}/api/ps`, 4000);
      if (ps.res.ok) {
        const psData = await ps.res.json();
        const vramBytes = (psData.models || []).reduce((acc: number, m: any) => acc + (m.size_vram || 0), 0);
        node.vramUsedMb = Math.round(vramBytes / (1024 * 1024));
        measured.push('vramUsedMb');
      }
    } catch {
      /* /api/ps is best-effort */
    }
  } else {
    node.hostedModels = (data.data || []).map((m: any) => m.id);
    measured.push('hostedModels');
  }
  return { measured };
}

export function registerTailscaleRoutes(app: Express) {
// -------------------------------------------------------------
// Tailscale Mesh Nodes Management Endpoints
// -------------------------------------------------------------

// List Tailscale machines
app.get('/api/v1/tailscale/nodes', (req: Request, res: Response) => {
  res.json({ nodes: state.tailscaleNodes });
});

// Add new Tailscale machine box
app.post('/api/v1/tailscale/nodes', (req: Request, res: Response) => {
  const { name, hostname, tailscaleIp, os, gpuName, vramTotalMb, ramTotalMb, hostedModels, derpRegion } = req.body;
  if (!name || !tailscaleIp) {
    res.status(400).json({ error: 'name and tailscaleIp are required' });
    return;
  }
  // The IP is interpolated into probe URLs — it must be a literal IP address.
  try {
    assertIp(tailscaleIp);
  } catch (err: any) {
    res.status(400).json({ error: err.message });
    return;
  }

  const newNode: TailscaleNode = {
    id: uid('ts-box'),
    name,
    hostname: hostname || `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.tailnet.ts.net`,
    tailscaleIp,
    os: os || 'linux',
    // Not yet probed — idle until /refresh or /ping measures the node.
    status: 'idle',
    meshType: 'direct_p2p',
    pingMs: 0, // 0 = not measured
    lastSeen: new Date().toISOString(),
    gpuName: gpuName || 'Unknown GPU',
    vramUsedMb: 0,
    vramTotalMb: vramTotalMb || 0,
    ramUsedMb: 0,
    ramTotalMb: ramTotalMb || 0,
    gpuPercent: 0, // not remotely measurable
    cpuPercent: 0,
    temperatureC: 0,
    hostedProviderIds: [],
    hostedModels: hostedModels || [],
    derpRegion,
  };

  state.tailscaleNodes.push(newNode);
  res.status(201).json({
    node: newNode,
    note: 'Telemetry not measured yet — POST /api/v1/tailscale/nodes/:id/refresh to probe the node for real values.',
  });
});

// Ping Tailscale machine over WireGuard mesh
app.post('/api/v1/tailscale/nodes/:id/ping', async (req: Request, res: Response) => {
  const { id } = req.params;
  const node = state.tailscaleNodes.find((n) => n.id === id);
  if (!node) {
    res.status(404).json({ error: 'Tailscale node not found' });
    return;
  }

  // Real latency measurement against the node's primary inference endpoint.
  const target = node.endpoints?.ollama || node.endpoints?.lmstudio || `http://${node.tailscaleIp}:11434`;
  const probePath = target.includes('1234') ? '/v1/models' : '/api/tags';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  const start = Date.now();
  try {
    const probe = await fetch(target + probePath, { signal: controller.signal });
    clearTimeout(timeout);
    node.pingMs = Date.now() - start;
    node.lastSeen = new Date().toISOString();
    node.status = probe.ok ? 'connected' : 'idle';
    res.json({
      node,
      pingMs: node.pingMs,
      meshType: node.meshType,
      probed: target + probePath,
      message: `Measured ${node.pingMs}ms to ${node.name} (${target})`,
    });
  } catch (err: any) {
    clearTimeout(timeout);
    node.status = 'offline';
    res.json({
      node,
      pingMs: null,
      error: err.name === 'AbortError' ? 'timeout after 8000ms' : err.message,
      message: `Node ${node.name} unreachable at ${target}`,
    });
  }
});

// Delete Tailscale machine
app.delete('/api/v1/tailscale/nodes/:id', (req: Request, res: Response) => {
  const { id } = req.params;
  const index = state.tailscaleNodes.findIndex((n) => n.id === id);
  if (index === -1) {
    res.status(404).json({ error: 'Tailscale node not found' });
    return;
  }
  toTrash('machine', id, state.tailscaleNodes[index]);
  state.tailscaleNodes.splice(index, 1);
  res.json({ success: true });
});

// Refresh hardware stats for a specific Tailscale node (real probe)
app.post('/api/v1/tailscale/nodes/:id/refresh', async (req: Request, res: Response) => {
  const { id } = req.params;
  const node = state.tailscaleNodes.find((n) => n.id === id);
  if (!node) {
    res.status(404).json({ error: 'Tailscale node not found' });
    return;
  }

  try {
    const { measured } = await probeNode(node);
    res.json({
      node,
      measured,
      unmeasurable: ['gpuPercent', 'cpuPercent', 'temperatureC', 'ramUsedMb'],
      message: `Measured ${measured.join(', ')} on ${node.name}. GPU/CPU/temperature/RAM are not exposed remotely and were left unchanged.`,
    });
  } catch (err: any) {
    node.status = 'offline';
    res.status(502).json({
      node,
      measured: [],
      error: err.name === 'AbortError' ? `timeout after ${PROBE_TIMEOUT_MS}ms` : err.message,
      message: `Node ${node.name} unreachable — no telemetry updated.`,
    });
  }
});

// Run a REAL micro-benchmark on a Tailscale node (Ollama only):
// a short timed generation whose eval_count/eval_duration give true tok/s.
app.post('/api/v1/tailscale/nodes/:id/benchmark', async (req: Request, res: Response) => {
  if (sitDryRun(res, 'speed test')) return;
  const { id } = req.params;
  const node = state.tailscaleNodes.find((n) => n.id === id);
  if (!node) {
    res.status(404).json({ error: 'Tailscale node not found' });
    return;
  }

  const ollama = node.endpoints?.ollama || `http://${node.tailscaleIp}:11434`;
  const model = req.body?.model || node.hostedModels[0];
  if (!model) {
    res.status(400).json({ error: 'No model known on this node — refresh the node first or pass { model } in the body.' });
    return;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 120000);
  const start = Date.now();
  try {
    const gen = await fetch(`${ollama}/api/generate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt: 'Say hello in one short sentence.', stream: false, options: { num_predict: 32 } }),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!gen.ok) throw new Error(`Ollama /api/generate returned ${gen.status}`);
    const data = await gen.json();
    const latencyMs = Date.now() - start;
    const evalCount = data.eval_count || 0;
    const evalDurationS = (data.eval_duration || 0) / 1e9;
    const tps = evalDurationS > 0 ? Math.round((evalCount / evalDurationS) * 10) / 10 : null;

    node.pingMs = latencyMs;
    node.lastSeen = new Date().toISOString();
    node.status = 'connected';

    res.json({
      nodeId: node.id,
      name: node.name,
      model,
      measured: true,
      latencyMs,
      inferenceSpeedTps: tps,
      message: tps !== null
        ? `Measured on ${node.name}: ${tps} tok/s (${evalCount} tokens in ${evalDurationS.toFixed(1)}s), ${latencyMs}ms total RTT.`
        : `Generation succeeded on ${node.name} in ${latencyMs}ms but Ollama did not report eval timing — tok/s unavailable.`,
    });
  } catch (err: any) {
    clearTimeout(timeout);
    node.status = 'offline';
    res.status(502).json({
      nodeId: node.id,
      name: node.name,
      measured: false,
      error: err.name === 'AbortError' ? 'benchmark timed out after 120s' : err.message,
      message: `Benchmark failed on ${node.name} — no synthetic numbers substituted.`,
    });
  }
});

// Purge VRAM on a specific Tailscale node — really unload models via Ollama
// (keep_alive: 0), then re-measure. Honest error on non-Ollama/unreachable nodes.
app.post('/api/v1/tailscale/nodes/:id/purge-vram', async (req: Request, res: Response) => {
  if (sitDryRun(res, 'free GPU memory')) return;
  const { id } = req.params;
  const node = state.tailscaleNodes.find((n) => n.id === id);
  if (!node) {
    res.status(404).json({ error: 'Tailscale node not found' });
    return;
  }

  const ollama = node.endpoints?.ollama || `http://${node.tailscaleIp}:11434`;
  try {
    const ps = await timedGet(`${ollama}/api/ps`, 6000);
    if (!ps.res.ok) throw new Error(`/api/ps returned ${ps.res.status}`);
    const psData = await ps.res.json();
    // Owner rule: YUGA's models stay loaded; Free GPU memory unloads everything else.
    const all: string[] = (psData.models || []).map((m: any) => m.name);
    const kept = all.filter(isYugaModel);
    const loaded = all.filter((n) => !isYugaModel(n));
    const beforeMb = Math.round((psData.models || []).reduce((acc: number, m: any) => acc + (m.size_vram || 0), 0) / (1024 * 1024));

    if (loaded.length === 0) {
      if (!kept.length) node.vramUsedMb = 0;
      res.json({ success: true, message: kept.length ? `Only YUGA's models are loaded on ${node.name}; they are never touched. Nothing unloaded.` : `No models currently loaded on ${node.name} — nothing to purge.`, node, unloadedModels: [], keptYuga: kept });
      return;
    }

    for (const model of loaded) {
      await fetch(`${ollama}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, keep_alive: 0 }),
      });
    }

    // Re-measure after unload
    const after = await timedGet(`${ollama}/api/ps`, 6000);
    const afterData = after.res.ok ? await after.res.json() : { models: [] };
    node.vramUsedMb = Math.round((afterData.models || []).reduce((acc: number, m: any) => acc + (m.size_vram || 0), 0) / (1024 * 1024));
    node.lastSeen = new Date().toISOString();

    state.providers
      .filter((p) => p.tailscaleNodeId === id && p.resources)
      .forEach((p) => {
        if (p.resources) {
          p.resources.vramUsedMb = node.vramUsedMb;
          p.resources.loadedModelNames = (afterData.models || []).map((m: any) => m.name);
        }
      });

    res.json({
      success: true,
      unloadedModels: loaded,
      keptYuga: kept,
      vramBeforeMb: beforeMb,
      vramAfterMb: node.vramUsedMb,
      message: `Unloaded ${loaded.length} model(s) on ${node.name}: VRAM ${beforeMb}MB → ${node.vramUsedMb}MB (measured).`,
      node,
    });
  } catch (err: any) {
    res.status(502).json({
      success: false,
      error: err.name === 'AbortError' ? 'timeout' : err.message,
      message: `Could not purge VRAM on ${node.name} — Ollama unreachable. No state was changed.`,
    });
  }
});

// Real benchmark on a provider: measures latency always; measures true tok/s
// via a tiny timed generation on Ollama and OpenAI-compatible providers.
app.post('/api/v1/system/benchmark', async (req: Request, res: Response) => {
  if (sitDryRun(res, 'fleet benchmark')) return;
  const { providerId } = req.body;
  const provider = state.providers.find((p) => p.id === providerId);
  if (!provider) {
    res.status(404).json({ error: `Provider "${providerId}" not found` });
    return;
  }
  if (provider.type === 'simulation') {
    res.status(400).json({ error: 'Simulation provider has no real endpoint to benchmark.' });
    return;
  }

  const model = req.body?.model || provider.defaultModel || provider.availableModels[0];
  const testedAt = new Date().toISOString();

  try {
    if (provider.type === 'ollama') {
      if (!model) throw new Error('no model known — run a provider test first');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 120000);
      const start = Date.now();
      const gen = await fetch(`${provider.baseUrl}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, prompt: 'Say hello in one short sentence.', stream: false, options: { num_predict: 32 } }),
        signal: controller.signal,
      });
      clearTimeout(timeout);
      if (!gen.ok) throw new Error(`/api/generate returned ${gen.status}`);
      const data = await gen.json();
      const latencyMs = Date.now() - start;
      const evalDurationS = (data.eval_duration || 0) / 1e9;
      const tps = evalDurationS > 0 ? Math.round(((data.eval_count || 0) / evalDurationS) * 10) / 10 : null;

      provider.latencyMs = latencyMs;
      provider.status = 'online';
      provider.lastChecked = testedAt;
      if (provider.resources && tps !== null) provider.resources.inferenceSpeedTps = tps;

      res.json({
        providerId: provider.id, providerName: provider.name, testedAt, measured: true,
        latencyMs, inferenceSpeedTps: tps, model, status: 'healthy',
        message: tps !== null
          ? `Measured: ${tps} tok/s on ${model}, ${latencyMs}ms total.`
          : `Generation succeeded in ${latencyMs}ms; Ollama did not report eval timing.`,
      });
      return;
    }

    // OpenAI-compatible (LM Studio, custom, kimi): timed chat completion.
    const cloud = isCloudProvider(provider);
    if (cloud) assertUnderCap(provider); // a cloud benchmark spends tokens too (W6)
    const key = keyFor(provider);
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (key) headers['Authorization'] = `Bearer ${key}`;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 120000);
    const start = Date.now();
    const r = await fetch(`${openAiBaseUrl(provider.baseUrl)}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: model || undefined,
        messages: [{ role: 'user', content: 'Say hello in one short sentence.' }],
        max_tokens: 32,
      }),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!r.ok) throw new Error(`chat/completions returned ${r.status}`);
    const data = await r.json();
    if (cloud) recordCloudUsage(provider.id, model || '?', data?.usage);
    const latencyMs = Date.now() - start;
    const completionTokens = data?.usage?.completion_tokens;
    const tps = completionTokens ? Math.round((completionTokens / (latencyMs / 1000)) * 10) / 10 : null;

    provider.latencyMs = latencyMs;
    provider.status = 'online';
    provider.lastChecked = testedAt;
    if (provider.resources && tps !== null) provider.resources.inferenceSpeedTps = tps;

    res.json({
      providerId: provider.id, providerName: provider.name, testedAt, measured: true,
      latencyMs, inferenceSpeedTps: tps, model, status: 'healthy',
      message: tps !== null
        ? `Measured: ~${tps} tok/s (${completionTokens} tokens in ${(latencyMs / 1000).toFixed(1)}s wall clock).`
        : `Completion succeeded in ${latencyMs}ms; provider did not report token usage — tok/s unavailable.`,
    });
  } catch (err: any) {
    provider.status = 'offline';
    provider.error = err.message;
    provider.lastChecked = testedAt;
    res.status(502).json({
      providerId: provider.id, providerName: provider.name, testedAt, measured: false,
      status: 'unreachable',
      error: err.name === 'AbortError' ? 'benchmark timed out after 120s' : err.message,
      message: `Benchmark failed for ${provider.name} — no synthetic numbers substituted.`,
    });
  }
});

// Unload models to free VRAM — real Ollama unload (keep_alive: 0).
app.post('/api/v1/system/providers/:id/unload', async (req: Request, res: Response) => {
  if (sitDryRun(res, 'unload models')) return;
  const { id } = req.params;
  const provider = state.providers.find((p) => p.id === id);
  if (!provider) {
    res.status(404).json({ error: 'Provider not found' });
    return;
  }
  if (provider.type !== 'ollama') {
    res.status(422).json({ error: `Model unload is only supported for Ollama providers (got ${provider.type}).` });
    return;
  }

  try {
    const ps = await timedGet(`${provider.baseUrl}/api/ps`, 6000);
    if (!ps.res.ok) throw new Error(`/api/ps returned ${ps.res.status}`);
    const psData = await ps.res.json();
    // Studio v2 Machines: { model } unloads just that one; no body unloads everything (as before).
    const only = typeof req.body?.model === 'string' && req.body.model ? String(req.body.model) : null;
    if (only && isYugaModel(only)) {
      res.status(400).json({ success: false, error: 'YUGA models are never touched.' });
      return;
    }
    // Owner rule: "unload all" never unloads YUGA's models.
    const loaded: string[] = (psData.models || []).map((m: any) => m.name).filter((n: string) => (!only || n === only) && !isYugaModel(n));
    if (only && !loaded.length) {
      res.status(404).json({ success: false, error: `${only} is not loaded on ${provider.name}.` });
      return;
    }

    for (const model of loaded) {
      await fetch(`${provider.baseUrl}/api/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, keep_alive: 0 }),
      });
    }

    const after = await timedGet(`${provider.baseUrl}/api/ps`, 6000);
    const afterData = after.res.ok ? await after.res.json() : { models: [] };
    const vramAfterMb = Math.round((afterData.models || []).reduce((acc: number, m: any) => acc + (m.size_vram || 0), 0) / (1024 * 1024));

    if (provider.resources) {
      provider.resources.vramUsedMb = vramAfterMb;
      provider.resources.loadedModelNames = (afterData.models || []).map((m: any) => m.name);
    }

    res.json({
      success: true,
      unloadedModels: loaded,
      vramAfterMb,
      message: loaded.length > 0
        ? `Unloaded ${loaded.length} model(s) on ${provider.name}; VRAM now ${vramAfterMb}MB (measured).`
        : `No models were loaded on ${provider.name} — nothing to unload.`,
      provider: redactProvider(provider),
    });
  } catch (err: any) {
    res.status(502).json({
      success: false,
      error: err.name === 'AbortError' ? 'timeout' : err.message,
      message: `Unload failed on ${provider.name} — Ollama unreachable. No state was changed.`,
    });
  }
});

// OpenAPI 3.0 Specification
app.get('/api/v1/openapi.json', (req: Request, res: Response) => {
  const host = req.get('host') || 'localhost:3000';
  const protocol = req.protocol;
  const openApiDoc = {
    openapi: '3.0.3',
    info: {
      title: 'NexusHub Local LLM Orchestration & Consensus API',
      version: '1.0.0',
      description: 'REST and Real-time SSE API for triggering, orchestrating, and monitoring local multi-agent debates, structured argumentation, and consensus synthesis.',
    },
    servers: [{ url: `${protocol}://${host}/api/v1` }],
    paths: {
      '/workflows': {
        get: {
          summary: 'List all agentic workflows',
          description: 'Returns all consensus workflows with summary metrics, agent counts, and current round state.',
          responses: { '200': { description: 'Successful response' } },
        },
        post: {
          summary: 'Trigger a new agentic debate / consensus workflow',
          description: 'Creates and launches multi-agent structured debate with designated local LLM models and consensus criteria.',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  required: ['title', 'taskDescription'],
                  properties: {
                    title: { type: 'string', example: 'Consensus on Microservices vs Monolith' },
                    taskDescription: { type: 'string', example: 'Evaluate transaction consistency vs scalability' },
                    protocol: { type: 'string', enum: ['dialectic', 'red_teaming', 'task_decomposition', 'delphi'], default: 'dialectic' },
                    maxRounds: { type: 'integer', default: 3 },
                    consensusThreshold: { type: 'integer', default: 80 },
                    autoStart: { type: 'boolean', default: true },
                    webhookUrl: { type: 'string', example: 'https://api.mycorp.internal/hooks/consensus' },
                  },
                },
              },
            },
          },
          responses: { '201': { description: 'Workflow created and queued' } },
        },
      },
      '/workflows/{id}': {
        get: {
          summary: 'Get workflow details and complete argument transcript',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Full workflow object with rounds, turns, and consensus report' } },
        },
      },
      '/workflows/{id}/stream': {
        get: {
          summary: 'Server-Sent Events (SSE) real-time workflow monitor',
          description: 'Streams live turn emissions, confidence scores, token speeds, and consensus convergence events.',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'SSE stream event feed' } },
        },
      },
      '/providers': {
        get: {
          summary: 'List configured local LLM platforms (Ollama, LM Studio, vLLM)',
          responses: { '200': { description: 'List of providers with active status and model catalogues' } },
        },
      },
      '/providers/{id}/test': {
        post: {
          summary: 'Ping and verify local LLM endpoint health and model discovery',
          parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
          responses: { '200': { description: 'Connectivity test result with measured latency in ms' } },
        },
      },
    },
  };
  res.json(openApiDoc);
});

}
