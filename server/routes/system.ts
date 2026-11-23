import type { Express, Request, Response } from '../http.ts';
import { state } from '../state.ts';
import { redactProvider } from '../services/providerService.ts';

export function registerSystemRoutes(app: Express) {
// -------------------------------------------------------------
// System Monitor & Local Provider Resource Endpoints
// -------------------------------------------------------------

app.get('/api/v1/system/monitor', (req: Request, res: Response) => {
  // Real telemetry only — provider resources are hydrated by the providerService
  // watchdog from live discovery (Ollama /api/ps VRAM, measured latencies).
  // No fabricated fluctuations: if a metric isn't measurable, it reads 0/null.
  const inferenceProviders = state.providers.filter((p) => p.type !== 'simulation');
  const onlineProviders = inferenceProviders.filter((p) => p.status === 'online');
  const offlineProviders = inferenceProviders.filter((p) => p.status === 'offline');

  const totalVramUsedMb = inferenceProviders.reduce((acc, p) => acc + (p.resources?.vramUsedMb || 0), 0);
  const totalVramAllocatedMb = inferenceProviders.reduce((acc, p) => acc + (p.resources?.vramTotalMb || 0), 0);
  const totalRamUsedMb = inferenceProviders.reduce((acc, p) => acc + (p.resources?.ramUsedMb || 0), 0);
  const totalRamAllocatedMb = inferenceProviders.reduce((acc, p) => acc + (p.resources?.ramTotalMb || 0), 0);
  const totalLoadedModels = inferenceProviders.reduce((acc, p) => acc + (p.resources?.loadedModelNames?.length || 0), 0);
  const vramPercent = totalVramAllocatedMb > 0 ? Math.round((totalVramUsedMb / totalVramAllocatedMb) * 100) : 0;

  const connectedNodes = state.tailscaleNodes.filter((n) => n.status === 'connected');
  const offlineNodes = state.tailscaleNodes.filter((n) => n.status === 'offline');

  let overallStatus: 'healthy' | 'warning' | 'critical' = 'healthy';
  let statusMessage = `All ${connectedNodes.length}/${state.tailscaleNodes.length} nodes connected; ${onlineProviders.length}/${inferenceProviders.length} inference providers online.`;

  if (offlineProviders.length > 0 || offlineNodes.length > 0) {
    const names = [...offlineProviders.map((p) => p.name), ...offlineNodes.map((n) => n.name)];
    overallStatus = offlineProviders.length >= inferenceProviders.length ? 'critical' : 'warning';
    statusMessage = `Degraded: offline — ${names.join(', ')}. Check services and Tailscale connectivity.`;
  }
  if (vramPercent > 88) {
    overallStatus = 'critical';
    statusMessage = 'Critical VRAM pressure (>88%) across inference providers. Large contexts may OOM.';
  }

  res.json({
    timestamp: new Date().toISOString(),
    overallStatus,
    statusMessage,
    summary: {
      totalVramUsedMb,
      totalVramAllocatedMb,
      vramPercent,
      totalRamUsedMb,
      totalRamAllocatedMb,
      ramPercent: totalRamAllocatedMb > 0 ? Math.round((totalRamUsedMb / totalRamAllocatedMb) * 100) : 0,
      avgGpuPercent: null, // not measured: Ollama / LM Studio don't report it (honesty rule: never 0)
      avgCpuPercent: null,
      totalLoadedModels,
      onlineProvidersCount: onlineProviders.length,
      totalProvidersCount: inferenceProviders.length,
    },
    tailscaleMesh: {
      totalNodes: state.tailscaleNodes.length,
      connectedNodes: connectedNodes.length,
      directP2PCount: state.tailscaleNodes.filter((n) => n.meshType === 'direct_p2p').length,
      derpRelayCount: state.tailscaleNodes.filter((n) => n.meshType === 'derp_relay').length,
      totalMeshVramMb: state.tailscaleNodes.reduce((acc, n) => acc + n.vramTotalMb, 0),
      usedMeshVramMb: state.tailscaleNodes.reduce((acc, n) => acc + n.vramUsedMb, 0),
      meshVramPercent: 0,
      totalMeshRamMb: state.tailscaleNodes.reduce((acc, n) => acc + n.ramTotalMb, 0),
      usedMeshRamMb: state.tailscaleNodes.reduce((acc, n) => acc + n.ramUsedMb, 0),
      nodes: state.tailscaleNodes,
    },
    providers: state.providers.map(redactProvider),
  });
});

}
