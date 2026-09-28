import type { Express, Request, Response } from 'express';
import { state } from '../state.ts';

export function registerSystemRoutes(app: Express) {
// -------------------------------------------------------------
// System Monitor & Local Provider Resource Endpoints
// -------------------------------------------------------------

app.get('/api/v1/system/monitor', (req: Request, res: Response) => {
  // Simulate live dynamic resource fluctuations for realism across Tailscale nodes and state.providers
  state.providers.forEach((p) => {
    if (p.resources && p.type !== 'gemini') {
      const vramDrift = (Math.random() - 0.5) * 120;
      const ramDrift = (Math.random() - 0.5) * 200;
      p.resources.vramUsedMb = Math.round(Math.max(1024, Math.min(p.resources.vramTotalMb - 512, p.resources.vramUsedMb + vramDrift)));
      p.resources.ramUsedMb = Math.round(Math.max(2048, Math.min(p.resources.ramTotalMb - 1024, p.resources.ramUsedMb + ramDrift)));
      p.resources.cpuPercent = Math.round(Math.max(8, Math.min(92, p.resources.cpuPercent + (Math.random() - 0.5) * 6)));
      p.resources.gpuPercent = Math.round(Math.max(10, Math.min(95, p.resources.gpuPercent + (Math.random() - 0.5) * 8)));
    }
  });

  // Simulate dynamic Tailscale hardware box metric updates
  state.tailscaleNodes.forEach((node) => {
    const vramDrift = (Math.random() - 0.5) * 250;
    const ramDrift = (Math.random() - 0.5) * 400;
    node.vramUsedMb = Math.round(Math.max(2048, Math.min(node.vramTotalMb - 1024, node.vramUsedMb + vramDrift)));
    node.ramUsedMb = Math.round(Math.max(4096, Math.min(node.ramTotalMb - 2048, node.ramUsedMb + ramDrift)));
    node.gpuPercent = Math.round(Math.max(12, Math.min(96, node.gpuPercent + (Math.random() - 0.5) * 6)));
    node.cpuPercent = Math.round(Math.max(10, Math.min(88, node.cpuPercent + (Math.random() - 0.5) * 4)));
    node.pingMs = Math.round(Math.max(8, node.pingMs + (Math.random() - 0.5) * 2));
    node.lastSeen = new Date().toISOString();
  });

  const localProviders = state.providers.filter((p) => p.type === 'ollama' || p.type === 'lmstudio' || p.type === 'custom_openai');
  const totalVramUsedMb = localProviders.reduce((acc, p) => acc + (p.resources?.vramUsedMb || 0), 0);
  const totalVramAllocatedMb = localProviders.reduce((acc, p) => acc + (p.resources?.vramTotalMb || 0), 0);
  const totalRamUsedMb = localProviders.reduce((acc, p) => acc + (p.resources?.ramUsedMb || 0), 0);
  const totalRamAllocatedMb = localProviders.reduce((acc, p) => acc + (p.resources?.ramTotalMb || 0), 0);

  const avgGpuPercent = Math.round(localProviders.reduce((acc, p) => acc + (p.resources?.gpuPercent || 0), 0) / (localProviders.length || 1));
  const avgCpuPercent = Math.round(localProviders.reduce((acc, p) => acc + (p.resources?.cpuPercent || 0), 0) / (localProviders.length || 1));

  const totalLoadedModels = localProviders.reduce((acc, p) => acc + (p.resources?.loadedModelNames.length || 0), 0);

  const vramPercent = totalVramAllocatedMb > 0 ? Math.round((totalVramUsedMb / totalVramAllocatedMb) * 100) : 0;
  let overallStatus: 'healthy' | 'warning' | 'critical' = 'healthy';
  let statusMessage = `All ${state.tailscaleNodes.length} Tailscale boxes & local inference backends healthy & ready for multi-agent workflows.`;

  if (vramPercent > 88) {
    overallStatus = 'critical';
    statusMessage = 'Critical VRAM pressure (>88%) across Tailscale boxes. Large model context may cause Out-of-Memory faults.';
  } else if (vramPercent > 75) {
    overallStatus = 'warning';
    statusMessage = 'Moderate VRAM load across Tailscale nodes. Recommended to limit agent context length to 8k tokens.';
  }

  // Tailscale fleet aggregation
  const totalMeshVramMb = state.tailscaleNodes.reduce((acc, n) => acc + n.vramTotalMb, 0);
  const usedMeshVramMb = state.tailscaleNodes.reduce((acc, n) => acc + n.vramUsedMb, 0);
  const totalMeshRamMb = state.tailscaleNodes.reduce((acc, n) => acc + n.ramTotalMb, 0);
  const usedMeshRamMb = state.tailscaleNodes.reduce((acc, n) => acc + n.ramUsedMb, 0);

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
      avgGpuPercent,
      avgCpuPercent,
      totalLoadedModels,
      onlineProvidersCount: state.providers.filter((p) => p.status === 'online').length,
      totalProvidersCount: state.providers.length,
    },
    tailscaleMesh: {
      totalNodes: state.tailscaleNodes.length,
      connectedNodes: state.tailscaleNodes.filter((n) => n.status === 'connected').length,
      directP2PCount: state.tailscaleNodes.filter((n) => n.meshType === 'direct_p2p').length,
      derpRelayCount: state.tailscaleNodes.filter((n) => n.meshType === 'derp_relay').length,
      totalMeshVramMb,
      usedMeshVramMb,
      meshVramPercent: totalMeshVramMb > 0 ? Math.round((usedMeshVramMb / totalMeshVramMb) * 100) : 0,
      totalMeshRamMb,
      usedMeshRamMb,
      nodes: state.tailscaleNodes,
    },
    providers: state.providers,
  });
});

}
