import React, { useState, useEffect } from 'react';
import { ModelProvider, TailscaleNode } from '../types/index.ts';
import {
  fetchSystemMonitor,
  benchmarkProvider,
  unloadProviderModels,
  fetchTailscaleNodes,
  addTailscaleNode,
  pingTailscaleNode,
  deleteTailscaleNode,
  refreshTailscaleNode,
  benchmarkTailscaleNode,
  purgeTailscaleNodeVram,
  SystemMonitorData,
} from '../services/apiClient.ts';
import {
  Activity,
  Cpu,
  HardDrive,
  Flame,
  Zap,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  RefreshCw,
  X,
  Play,
  RotateCcw,
  Layers,
  ShieldCheck,
  Maximize2,
  Minimize2,
  Sliders,
  Server,
  Network,
  Share2,
  Copy,
  Check,
  Plus,
  ArrowRight,
  Globe,
  Radio,
  Search,
  Trash2,
} from 'lucide-react';

interface SystemMonitorOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectProviderForTest?: (providerId: string) => void;
}

export const SystemMonitorOverlay: React.FC<SystemMonitorOverlayProps> = ({
  isOpen,
  onClose,
  onSelectProviderForTest,
}) => {
  const [monitorData, setMonitorData] = useState<SystemMonitorData | null>(null);
  const [tailscaleNodes, setTailscaleNodes] = useState<TailscaleNode[]>([]);
  const [activeTab, setActiveTab] = useState<'tailscale_mesh' | 'providers' | 'topology'>('tailscale_mesh');
  const [loading, setLoading] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [benchmarkingProviderId, setBenchmarkingProviderId] = useState<string | null>(null);
  const [pingingNodeId, setPingingNodeId] = useState<string | null>(null);
  const [benchmarkResult, setBenchmarkResult] = useState<{
    providerName: string;
    latencyMs: number;
    inferenceSpeedTps: number;
    message: string;
  } | null>(null);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [copiedIp, setCopiedIp] = useState<string | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [nodeActionLoadingId, setNodeActionLoadingId] = useState<string | null>(null);

  // Add Tailscale Machine Modal state
  const [isAddNodeModalOpen, setIsAddNodeModalOpen] = useState(false);
  const [newNodeName, setNewNodeName] = useState('');
  const [newNodeHostname, setNewNodeHostname] = useState('');
  const [newNodeIp, setNewNodeIp] = useState('');
  const [newNodeOs, setNewNodeOs] = useState<'linux' | 'darwin' | 'windows'>('linux');
  const [newNodeGpu, setNewNodeGpu] = useState('NVIDIA RTX 4090 24GB');
  const [newNodeVramGb, setNewNodeVramGb] = useState('24');
  const [newNodeRamGb, setNewNodeRamGb] = useState('64');
  const [newNodeModels, setNewNodeModels] = useState('llama3.2:latest, deepseek-r1:7b');

  useEffect(() => {
    if (!isOpen) return;

    loadMonitorData();

    if (!autoRefresh) return;
    const interval = setInterval(() => {
      loadMonitorData(false);
    }, 3000);

    return () => clearInterval(interval);
  }, [isOpen, autoRefresh]);

  const loadMonitorData = async (showLoading = true) => {
    if (showLoading) setLoading(true);
    try {
      const data = await fetchSystemMonitor();
      setMonitorData(data);
      if (data.tailscaleMesh?.nodes) {
        setTailscaleNodes(data.tailscaleMesh.nodes);
      }
    } catch (err) {
      console.error('Failed to load system monitor:', err);
    } finally {
      if (showLoading) setLoading(false);
    }
  };

  const handleBenchmark = async (providerId: string) => {
    setBenchmarkingProviderId(providerId);
    setBenchmarkResult(null);
    try {
      const result = await benchmarkProvider(providerId);
      setBenchmarkResult({
        providerName: result.providerName,
        latencyMs: result.latencyMs,
        inferenceSpeedTps: result.inferenceSpeedTps,
        message: result.message,
      });
      loadMonitorData(false);
    } catch (err) {
      console.error('Benchmark failed:', err);
    } finally {
      setBenchmarkingProviderId(null);
    }
  };

  const handlePingNode = async (nodeId: string) => {
    setPingingNodeId(nodeId);
    try {
      const res = await pingTailscaleNode(nodeId);
      setActionMessage(res.message);
      setTimeout(() => setActionMessage(null), 4000);
      loadMonitorData(false);
    } catch (err) {
      console.error('Failed to ping Tailscale node:', err);
    } finally {
      setPingingNodeId(null);
    }
  };

  const handleRefreshNode = async (nodeId: string) => {
    setNodeActionLoadingId(nodeId);
    try {
      const updatedNode = await refreshTailscaleNode(nodeId);
      setTailscaleNodes((prev) => prev.map((n) => (n.id === nodeId ? updatedNode : n)));
      setActionMessage(`Refreshed telemetry for ${updatedNode.name} (${updatedNode.tailscaleIp}).`);
      setTimeout(() => setActionMessage(null), 3000);
      loadMonitorData(false);
    } catch (err) {
      console.error('Failed to refresh node:', err);
    } finally {
      setNodeActionLoadingId(null);
    }
  };

  const handleBenchmarkNodeAction = async (nodeId: string) => {
    setNodeActionLoadingId(nodeId);
    try {
      const res = await benchmarkTailscaleNode(nodeId);
      setActionMessage(res.message);
      setTimeout(() => setActionMessage(null), 4000);
      loadMonitorData(false);
    } catch (err) {
      console.error('Failed to benchmark node:', err);
    } finally {
      setNodeActionLoadingId(null);
    }
  };

  const handlePurgeNodeVramAction = async (nodeId: string) => {
    setNodeActionLoadingId(nodeId);
    try {
      const res = await purgeTailscaleNodeVram(nodeId);
      setActionMessage(res.message);
      setTimeout(() => setActionMessage(null), 4000);
      loadMonitorData(false);
    } catch (err) {
      console.error('Failed to purge node VRAM:', err);
    } finally {
      setNodeActionLoadingId(null);
    }
  };

  const handleDeleteNodeAction = async (nodeId: string) => {
    try {
      await deleteTailscaleNode(nodeId);
      setTailscaleNodes((prev) => prev.filter((n) => n.id !== nodeId));
      setActionMessage('Tailscale node disconnected from mesh.');
      setTimeout(() => setActionMessage(null), 3000);
      loadMonitorData(false);
    } catch (err) {
      console.error('Failed to delete node:', err);
    }
  };

  const handleUnloadModels = async (providerId: string) => {
    try {
      const res = await unloadProviderModels(providerId);
      setActionMessage(res.message);
      setTimeout(() => setActionMessage(null), 4000);
      loadMonitorData(false);
    } catch (err) {
      console.error('Failed to unload models:', err);
    }
  };

  const handleCopyIp = (ip: string) => {
    navigator.clipboard.writeText(ip);
    setCopiedIp(ip);
    setTimeout(() => setCopiedIp(null), 2000);
  };

  const handleAddNodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newNodeName.trim() || !newNodeIp.trim()) return;

    try {
      const vramMb = parseInt(newNodeVramGb, 10) * 1024 || 24576;
      const ramMb = parseInt(newNodeRamGb, 10) * 1024 || 65536;
      const modelsList = newNodeModels.split(',').map((m) => m.trim()).filter(Boolean);

      await addTailscaleNode({
        name: newNodeName.trim(),
        hostname: newNodeHostname.trim() || `${newNodeName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.tailnet.ts.net`,
        tailscaleIp: newNodeIp.trim(),
        os: newNodeOs,
        gpuName: newNodeGpu.trim(),
        vramTotalMb: vramMb,
        ramTotalMb: ramMb,
        hostedModels: modelsList,
      });

      setIsAddNodeModalOpen(false);
      setNewNodeName('');
      setNewNodeIp('');
      setActionMessage(`Tailscale unit "${newNodeName}" registered to mesh fleet.`);
      setTimeout(() => setActionMessage(null), 4000);
      loadMonitorData(false);
    } catch (err) {
      console.error('Failed to add Tailscale node:', err);
    }
  };

  if (!isOpen) return null;

  const summary = monitorData?.summary;
  const tailscaleMesh = monitorData?.tailscaleMesh;
  const providers = monitorData?.providers || [];

  const getTempColor = (tempC: number) => {
    if (tempC > 75) return 'text-red-400';
    if (tempC > 60) return 'text-amber-400';
    return 'text-emerald-400';
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-slate-950/80 backdrop-blur-md animate-fadeIn">
      <div
        className={`bg-slate-900 border border-slate-800 rounded-xl shadow-2xl flex flex-col overflow-hidden transition-all duration-300 ${
          isExpanded ? 'w-full h-full max-w-7xl max-h-[96vh]' : 'w-full max-w-5xl max-h-[92vh]'
        }`}
      >
        {/* Top Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 bg-slate-950/70">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
              <Network className="h-5 w-5 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-white tracking-tight">
                  Tailscale Mesh Hardware Telemetry
                </h2>
                <span className="px-2 py-0.5 text-[11px] font-mono rounded bg-slate-800 text-indigo-300 border border-slate-700">
                  Multi-Unit Mesh Fleet
                </span>
                {monitorData?.overallStatus === 'healthy' ? (
                  <span className="flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-emerald-400 bg-emerald-950/50 border border-emerald-800/60 rounded">
                    <CheckCircle2 className="h-3 w-3" />
                    <span>All Tailscale Boxes Healthy</span>
                  </span>
                ) : (
                  <span className="flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-amber-400 bg-amber-950/50 border border-amber-800/60 rounded">
                    <AlertTriangle className="h-3 w-3" />
                    <span>High Resource Load</span>
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Real-time GPU VRAM, RAM, and thermals tracked across machines connected over Tailscale WireGuard private mesh.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setAutoRefresh(!autoRefresh)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                autoRefresh
                  ? 'bg-indigo-950/50 border-indigo-700/60 text-indigo-300'
                  : 'bg-slate-800 border-slate-700 text-slate-400 hover:text-white'
              }`}
              title={autoRefresh ? 'Auto-refresh active (3s)' : 'Auto-refresh paused'}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${autoRefresh ? 'animate-spin' : ''}`} style={{ animationDuration: '3s' }} />
              <span className="hidden sm:inline">{autoRefresh ? 'Live (3s)' : 'Paused'}</span>
            </button>

            <button
              onClick={() => loadMonitorData(true)}
              className="p-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 hover:text-white hover:bg-slate-700 transition-colors"
              title="Refresh telemetry"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </button>

            <button
              onClick={() => setIsExpanded(!isExpanded)}
              className="p-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-400 hover:text-white hover:bg-slate-700 transition-colors"
            >
              {isExpanded ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>

            <button
              onClick={onClose}
              className="p-1.5 rounded-lg bg-slate-800 border border-slate-700 text-slate-400 hover:text-white hover:bg-slate-700 transition-colors"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* View Switcher Bar */}
        <div className="flex items-center justify-between px-5 py-2.5 bg-slate-950/90 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setActiveTab('tailscale_mesh')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === 'tailscale_mesh'
                  ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/30'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
            >
              <Server className="h-3.5 w-3.5" />
              <span>Tailscale Machine Boxes ({tailscaleNodes.length})</span>
            </button>

            <button
              onClick={() => setActiveTab('providers')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === 'providers'
                  ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/30'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
            >
              <Cpu className="h-3.5 w-3.5" />
              <span>Inference Providers ({providers.length})</span>
            </button>

            <button
              onClick={() => setActiveTab('topology')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                activeTab === 'topology'
                  ? 'bg-indigo-600 text-white shadow-sm shadow-indigo-600/30'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
            >
              <Share2 className="h-3.5 w-3.5" />
              <span>Mesh WireGuard Topology</span>
            </button>
          </div>

          <button
            onClick={() => setIsAddNodeModalOpen(true)}
            className="flex items-center gap-1 px-3 py-1 rounded-lg bg-indigo-950/60 hover:bg-indigo-900/60 border border-indigo-800 text-indigo-300 text-xs font-medium transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Connect Tailscale Box</span>
          </button>
        </div>

        {/* Action / Benchmark Feedback Toast */}
        {actionMessage && (
          <div className="bg-emerald-950/80 border-b border-emerald-800/80 px-6 py-2.5 flex items-center justify-between text-xs text-emerald-300 animate-fadeIn">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              <span>{actionMessage}</span>
            </div>
            <button onClick={() => setActionMessage(null)} className="text-emerald-400 hover:text-emerald-200">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {benchmarkResult && (
          <div className="bg-indigo-950/80 border-b border-indigo-800/80 px-6 py-2.5 flex items-center justify-between text-xs text-indigo-300 animate-fadeIn">
            <div className="flex items-center gap-2">
              <Zap className="h-4 w-4 text-amber-400 animate-pulse" />
              <span>
                <strong>{benchmarkResult.providerName}</strong>: {benchmarkResult.message}
              </span>
            </div>
            <button onClick={() => setBenchmarkResult(null)} className="text-indigo-400 hover:text-indigo-200">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6">
          {/* Cluster Summary Metrics */}
          {summary && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
              {/* Total Mesh VRAM */}
              <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-4 flex flex-col justify-between">
                <div className="flex items-center justify-between text-slate-400 text-xs mb-2">
                  <span className="flex items-center gap-1.5 font-medium">
                    <HardDrive className="h-3.5 w-3.5 text-indigo-400" />
                    <span>Total Mesh VRAM</span>
                  </span>
                  <span className="font-mono font-bold text-slate-300">
                    {tailscaleMesh?.meshVramPercent ?? summary.vramPercent}%
                  </span>
                </div>
                <div className="text-xl font-bold font-mono text-white mb-2">
                  {((tailscaleMesh?.usedMeshVramMb ?? summary.totalVramUsedMb) / 1024).toFixed(1)}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    / {((tailscaleMesh?.totalMeshVramMb ?? summary.totalVramAllocatedMb) / 1024).toFixed(1)} GB
                  </span>
                </div>
                <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden">
                  <div
                    className="h-full rounded-full transition-all duration-500 bg-indigo-500"
                    style={{ width: `${Math.min(100, tailscaleMesh?.meshVramPercent ?? summary.vramPercent)}%` }}
                  />
                </div>
              </div>

              {/* Total Mesh RAM */}
              <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-4 flex flex-col justify-between">
                <div className="flex items-center justify-between text-slate-400 text-xs mb-2">
                  <span className="flex items-center gap-1.5 font-medium">
                    <Cpu className="h-3.5 w-3.5 text-blue-400" />
                    <span>Total Mesh Host RAM</span>
                  </span>
                  <span className="font-mono font-bold text-slate-300">
                    {tailscaleMesh ? Math.round((tailscaleMesh.usedMeshRamMb / tailscaleMesh.totalMeshRamMb) * 100) : summary.ramPercent}%
                  </span>
                </div>
                <div className="text-xl font-bold font-mono text-white mb-2">
                  {((tailscaleMesh?.usedMeshRamMb ?? summary.totalRamUsedMb) / 1024).toFixed(1)}{' '}
                  <span className="text-xs font-normal text-slate-500">
                    / {((tailscaleMesh?.totalMeshRamMb ?? summary.totalRamAllocatedMb) / 1024).toFixed(1)} GB
                  </span>
                </div>
                <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden">
                  <div
                    className="h-full bg-blue-500 rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, summary.ramPercent)}%` }}
                  />
                </div>
              </div>

              {/* Tailscale Nodes Online */}
              <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-4 flex flex-col justify-between">
                <div className="flex items-center justify-between text-slate-400 text-xs mb-2">
                  <span className="flex items-center gap-1.5 font-medium">
                    <Radio className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Tailscale Machines</span>
                  </span>
                  <span className="font-mono font-bold text-emerald-400">100% P2P Active</span>
                </div>
                <div className="text-xl font-bold font-mono text-white mb-2">
                  {tailscaleMesh?.connectedNodes ?? tailscaleNodes.length}{' '}
                  <span className="text-xs font-normal text-slate-500">Boxes Connected</span>
                </div>
                <div className="text-[11px] text-slate-400 truncate">
                  {tailscaleMesh?.directP2PCount ?? 2} Direct P2P · {tailscaleMesh?.derpRelayCount ?? 1} DERP Relay
                </div>
              </div>

              {/* Loaded Distributed LLMs */}
              <div className="bg-slate-950/60 border border-slate-800/80 rounded-xl p-4 flex flex-col justify-between">
                <div className="flex items-center justify-between text-slate-400 text-xs mb-2">
                  <span className="flex items-center gap-1.5 font-medium">
                    <Layers className="h-3.5 w-3.5 text-purple-400" />
                    <span>Hosted Local LLMs</span>
                  </span>
                  <span className="font-mono text-xs text-purple-400">
                    Across {tailscaleNodes.length} Boxes
                  </span>
                </div>
                <div className="text-xl font-bold font-mono text-white mb-2">
                  {tailscaleNodes.reduce((a, n) => a + n.hostedModels.length, 0)}{' '}
                  <span className="text-xs font-normal text-slate-500">Models Ready</span>
                </div>
                <div className="text-[11px] text-slate-400 truncate">
                  Available for cross-box dialectic debate
                </div>
              </div>
            </div>
          )}

          {/* TAB 1: TAILSCALE MACHINE FLEET VIEW */}
          {activeTab === 'tailscale_mesh' && (
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider font-mono">
                    Tailscale Mesh Hardware Units ({tailscaleNodes.length})
                  </h3>
                  <span className="text-xs text-slate-500 font-mono">
                    Connected via Tailnet WireGuard Mesh (100.64.0.0/10)
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      placeholder="Filter boxes by name, IP, GPU..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="bg-slate-950 border border-slate-800 rounded-lg pl-8 pr-3 py-1.5 text-xs text-slate-200 font-mono focus:outline-none focus:border-indigo-500 w-56 sm:w-64"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {tailscaleNodes
                  .filter(
                    (node) =>
                      !searchQuery ||
                      node.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
                      node.tailscaleIp.includes(searchQuery) ||
                      node.gpuName.toLowerCase().includes(searchQuery.toLowerCase())
                  )
                  .map((node) => {
                    const vramPercent = Math.round((node.vramUsedMb / node.vramTotalMb) * 100);
                    const ramPercent = Math.round((node.ramUsedMb / node.ramTotalMb) * 100);
                    const isPinging = pingingNodeId === node.id;
                    const isNodeLoading = nodeActionLoadingId === node.id;

                    return (
                      <div
                        key={node.id}
                        className="bg-slate-950/80 border border-slate-800 hover:border-slate-700 transition-colors rounded-xl p-4 flex flex-col justify-between space-y-4"
                      >
                        <div>
                          {/* Node Header */}
                          <div className="flex items-start justify-between gap-2 mb-2">
                            <div>
                              <div className="flex items-center gap-2">
                                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-sm shadow-emerald-500/50" />
                                <h4 className="text-sm font-bold text-white tracking-tight">{node.name}</h4>
                                <span className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-slate-800 text-slate-400 uppercase">
                                  {node.os}
                                </span>
                              </div>
                              <div className="text-xs text-slate-400 mt-1 font-mono flex items-center gap-2">
                                <span>{node.gpuName}</span>
                              </div>
                            </div>

                            <div className="flex flex-col items-end">
                              <span
                                className={`px-2 py-0.5 text-[10px] font-mono rounded ${
                                  node.meshType === 'direct_p2p'
                                    ? 'bg-emerald-950/60 text-emerald-400 border border-emerald-800/60'
                                    : 'bg-amber-950/60 text-amber-400 border border-amber-800/60'
                                }`}
                              >
                                {node.meshType === 'direct_p2p' ? 'WireGuard P2P' : 'DERP Relay'}
                              </span>
                              <span className="text-[11px] font-mono text-slate-400 mt-1">
                                {node.pingMs}ms latency
                              </span>
                            </div>
                          </div>

                          {/* Network Addresses */}
                          <div className="bg-slate-900 border border-slate-800/80 rounded-lg p-2.5 flex items-center justify-between text-xs font-mono mb-3">
                            <div className="truncate">
                              <span className="text-slate-500">IP: </span>
                              <span className="text-indigo-400 font-bold">{node.tailscaleIp}</span>
                              <span className="text-slate-600 mx-2">|</span>
                              <span className="text-slate-400 truncate">{node.hostname}</span>
                            </div>
                            <button
                              onClick={() => handleCopyIp(node.tailscaleIp)}
                              className="p-1 hover:bg-slate-800 rounded text-slate-400 hover:text-white transition-colors"
                              title="Copy Tailscale IP"
                            >
                              {copiedIp === node.tailscaleIp ? (
                                <Check className="h-3.5 w-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="h-3.5 w-3.5" />
                              )}
                            </button>
                          </div>

                          {/* Hardware Metrics Gauges */}
                          <div className="space-y-3">
                            {/* VRAM Allocation */}
                            <div>
                              <div className="flex justify-between text-xs mb-1 font-mono">
                                <span className="text-slate-400 flex items-center gap-1">
                                  <HardDrive className="h-3 w-3 text-indigo-400" />
                                  <span>GPU VRAM:</span>
                                </span>
                                <span className="text-slate-200">
                                  {(node.vramUsedMb / 1024).toFixed(1)} GB / {(node.vramTotalMb / 1024).toFixed(1)} GB ({vramPercent}%)
                                </span>
                              </div>
                              <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden">
                                <div
                                  className={`h-full rounded-full transition-all duration-500 ${
                                    vramPercent > 85 ? 'bg-red-500' : vramPercent > 70 ? 'bg-amber-500' : 'bg-indigo-500'
                                  }`}
                                  style={{ width: `${Math.min(100, vramPercent)}%` }}
                                />
                              </div>
                            </div>

                            {/* Host RAM */}
                            <div>
                              <div className="flex justify-between text-xs mb-1 font-mono">
                                <span className="text-slate-400 flex items-center gap-1">
                                  <Cpu className="h-3 w-3 text-blue-400" />
                                  <span>Host RAM:</span>
                                </span>
                                <span className="text-slate-200">
                                  {(node.ramUsedMb / 1024).toFixed(1)} GB / {(node.ramTotalMb / 1024).toFixed(1)} GB ({ramPercent}%)
                                </span>
                              </div>
                              <div className="w-full bg-slate-800 rounded-full h-1.5 overflow-hidden">
                                <div
                                  className="h-full bg-blue-500 rounded-full transition-all duration-500"
                                  style={{ width: `${Math.min(100, ramPercent)}%` }}
                                />
                              </div>
                            </div>

                            {/* Badges: GPU, CPU, Temp, Power */}
                            <div className="grid grid-cols-4 gap-2 pt-1 font-mono text-[11px]">
                              <div className="bg-slate-900 border border-slate-800/80 rounded-lg p-1.5 text-center">
                                <div className="text-slate-500 text-[9px]">GPU LOAD</div>
                                <div className="text-amber-400 font-bold mt-0.5">{node.gpuPercent}%</div>
                              </div>
                              <div className="bg-slate-900 border border-slate-800/80 rounded-lg p-1.5 text-center">
                                <div className="text-slate-500 text-[9px]">CPU LOAD</div>
                                <div className="text-blue-400 font-bold mt-0.5">{node.cpuPercent}%</div>
                              </div>
                              <div className="bg-slate-900 border border-slate-800/80 rounded-lg p-1.5 text-center">
                                <div className="text-slate-500 text-[9px]">TEMP</div>
                                <div className={`font-bold mt-0.5 ${getTempColor(node.temperatureC)}`}>
                                  {node.temperatureC}°C
                                </div>
                              </div>
                              <div className="bg-slate-900 border border-slate-800/80 rounded-lg p-1.5 text-center">
                                <div className="text-slate-500 text-[9px]">POWER</div>
                                <div className="text-emerald-400 font-bold mt-0.5">
                                  {node.powerWatts || 220}W
                                </div>
                              </div>
                            </div>

                            {/* Hosted Models on This Box */}
                            <div>
                              <div className="text-[11px] text-slate-400 font-medium mb-1.5">
                                Hosted Models on this Tailscale Box:
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {node.hostedModels.map((m, idx) => (
                                  <span
                                    key={idx}
                                    className="px-2 py-0.5 rounded text-[11px] font-mono bg-indigo-950/60 text-indigo-300 border border-indigo-800/50"
                                  >
                                    {m}
                                  </span>
                                ))}
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Card Footer Actions */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-800/80">
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => handlePingNode(node.id)}
                              disabled={isPinging}
                              className="flex items-center gap-1 px-2.5 py-1 text-xs font-mono font-medium rounded-md bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 transition-colors disabled:opacity-50"
                              title="Send WireGuard P2P Ping"
                            >
                              <Radio className={`h-3 w-3 ${isPinging ? 'animate-spin' : ''}`} />
                              <span>{isPinging ? 'Pinging...' : 'Ping'}</span>
                            </button>

                            <button
                              onClick={() => handleBenchmarkNodeAction(node.id)}
                              disabled={isNodeLoading}
                              className="flex items-center gap-1 px-2.5 py-1 text-xs font-mono font-medium rounded-md bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-800 transition-colors"
                              title="Benchmark token throughput & RTT"
                            >
                              <Zap className="h-3 w-3 text-amber-400" />
                              <span>Benchmark</span>
                            </button>

                            <button
                              onClick={() => handlePurgeNodeVramAction(node.id)}
                              disabled={isNodeLoading}
                              className="flex items-center gap-1 px-2.5 py-1 text-xs font-mono font-medium rounded-md bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-800 transition-colors"
                              title="Clear VRAM cache on this box"
                            >
                              <RotateCcw className="h-3 w-3 text-blue-400" />
                              <span>Purge VRAM</span>
                            </button>

                            <button
                              onClick={() => handleRefreshNode(node.id)}
                              disabled={isNodeLoading}
                              className="p-1 rounded-md bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-white border border-slate-800 transition-colors"
                              title="Refresh telemetry"
                            >
                              <RefreshCw className={`h-3 w-3 ${isNodeLoading ? 'animate-spin' : ''}`} />
                            </button>
                          </div>

                          <div className="flex items-center gap-2">
                            <span className="text-[10px] font-mono text-slate-500">
                              {node.derpRegion ? `DERP: ${node.derpRegion.split(' ')[0]}` : 'Direct P2P'}
                            </span>

                            {tailscaleNodes.length > 1 && (
                              <button
                                onClick={() => handleDeleteNodeAction(node.id)}
                                className="p-1 rounded text-slate-600 hover:text-rose-400 transition-colors"
                                title="Disconnect node from mesh"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {/* TAB 2: INFERENCE PROVIDERS VIEW */}
          {activeTab === 'providers' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider font-mono">
                  Daemon Providers & Associated Tailscale Nodes ({providers.length})
                </h3>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {providers.map((p) => {
                  const res = p.resources;
                  const vramPercent = res && res.vramTotalMb > 0 ? Math.round((res.vramUsedMb / res.vramTotalMb) * 100) : 0;
                  const isBenchmarking = benchmarkingProviderId === p.id;
                  const associatedNode = tailscaleNodes.find((n) => n.id === p.tailscaleNodeId);

                  return (
                    <div
                      key={p.id}
                      className="bg-slate-950/70 border border-slate-800 hover:border-slate-700 transition-colors rounded-xl p-4 flex flex-col justify-between"
                    >
                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <div className="flex items-center gap-2">
                            <span className="h-2 w-2 rounded-full bg-emerald-400" />
                            <h4 className="text-sm font-bold text-white tracking-tight">{p.name}</h4>
                          </div>

                          <div className="flex items-center gap-1.5 text-xs font-mono text-slate-400">
                            {p.latencyMs !== undefined && (
                              <span className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300">
                                {p.latencyMs}ms
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Tailscale Route Badge */}
                        <div className="flex items-center gap-2 mb-3">
                          <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-indigo-950/80 text-indigo-300 border border-indigo-800/60 font-semibold">
                            {p.networkRoute === 'tailscale_direct' ? 'TAILSCALE DIRECT P2P' : p.networkRoute === 'tailscale_derp' ? 'TAILSCALE DERP RELAY' : 'LOCAL LOOPBACK'}
                          </span>
                          {associatedNode && (
                            <span className="text-[11px] font-mono text-slate-400 truncate">
                              on {associatedNode.name} ({associatedNode.tailscaleIp})
                            </span>
                          )}
                        </div>

                        <div className="text-xs text-slate-500 font-mono mb-3 truncate">
                          Endpoint: {p.baseUrl}
                        </div>

                        {res && (
                          <div className="space-y-2 mb-3">
                            <div className="flex justify-between text-xs font-mono text-slate-400">
                              <span>VRAM Load:</span>
                              <span className="text-slate-200">
                                {(res.vramUsedMb / 1024).toFixed(1)} GB / {(res.vramTotalMb / 1024).toFixed(1)} GB ({vramPercent}%)
                              </span>
                            </div>
                            <div className="w-full bg-slate-800 rounded-full h-1.5 overflow-hidden">
                              <div
                                className="h-full bg-indigo-500 rounded-full transition-all"
                                style={{ width: `${Math.min(100, vramPercent)}%` }}
                              />
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between pt-3 border-t border-slate-800 mt-2">
                        <button
                          onClick={() => handleBenchmark(p.id)}
                          disabled={isBenchmarking}
                          className="flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 border border-indigo-500/30 transition-colors disabled:opacity-50"
                        >
                          <Zap className={`h-3 w-3 ${isBenchmarking ? 'animate-spin' : ''}`} />
                          <span>{isBenchmarking ? 'Testing...' : 'Benchmark Latency'}</span>
                        </button>

                        {res && res.loadedModelNames.length > 0 && (
                          <button
                            onClick={() => handleUnloadModels(p.id)}
                            className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition-colors"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Purge Cache</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 3: MESH TOPOLOGY MAP */}
          {activeTab === 'topology' && (
            <div className="bg-slate-950 border border-slate-800 rounded-xl p-6 space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <span>WireGuard Mesh Network Topology</span>
                    <span className="px-2 py-0.5 text-[10px] font-mono rounded bg-emerald-950/80 text-emerald-400 border border-emerald-800/60">
                      Mesh Status: Healthy (P2P WireGuard)
                    </span>
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Peer-to-peer encrypted WireGuard tunnels interconnecting remote LLM host units across Tailscale CGNAT subnet (100.64.0.0/10).
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="px-2 py-1 text-xs font-mono text-indigo-300 bg-indigo-950/60 border border-indigo-800/60 rounded">
                    Total Mesh VRAM: {(tailscaleNodes.reduce((a, n) => a + n.vramTotalMb, 0) / 1024).toFixed(1)} GB
                  </span>
                </div>
              </div>

              {/* Central Orchestrator & Peer Star-Mesh Visualization */}
              <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-xl space-y-4">
                <div className="text-center pb-2">
                  <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-indigo-600/20 border border-indigo-500/40 text-indigo-300 font-mono text-xs font-bold shadow-sm">
                    <Server className="h-4 w-4 text-indigo-400" />
                    <span>NexusDialectic Orchestrator Gateway (Host Master)</span>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  {tailscaleNodes.map((node) => (
                    <div
                      key={node.id}
                      className="bg-slate-950 border border-slate-800/90 rounded-xl p-4 flex flex-col justify-between space-y-3 relative group hover:border-indigo-500/50 transition-all"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span
                            className={`px-1.5 py-0.5 text-[10px] font-mono rounded font-semibold ${
                              node.meshType === 'direct_p2p'
                                ? 'bg-emerald-950 text-emerald-400 border border-emerald-800/60'
                                : 'bg-amber-950 text-amber-400 border border-amber-800/60'
                            }`}
                          >
                            {node.meshType === 'direct_p2p' ? 'Direct WireGuard' : 'DERP Relay'}
                          </span>
                          <span className="text-xs font-mono text-slate-300 font-bold">{node.pingMs}ms</span>
                        </div>

                        <div className="font-bold text-white text-xs truncate mt-1">{node.name}</div>
                        <div className="text-[11px] font-mono text-indigo-400">{node.tailscaleIp}</div>
                        <div className="text-[10px] text-slate-400 truncate">{node.gpuName}</div>
                      </div>

                      <div className="p-2 bg-slate-900/80 rounded border border-slate-800/60 text-[10px] font-mono space-y-1 text-slate-400">
                        <div className="flex justify-between">
                          <span>VRAM:</span>
                          <span className="text-slate-200">
                            {(node.vramUsedMb / 1024).toFixed(1)} / {(node.vramTotalMb / 1024).toFixed(1)} GB
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>Power:</span>
                          <span className="text-emerald-400">{node.powerWatts || 220}W</span>
                        </div>
                        <div className="flex justify-between">
                          <span>Models:</span>
                          <span className="text-indigo-300 font-bold">{node.hostedModels.length} loaded</span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 pt-1">
                        <span>P2P Handshake: Active</span>
                        <span className="text-emerald-400">0% Loss</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Mesh Node Route Interconnect Table */}
              <div className="overflow-x-auto rounded-lg border border-slate-800">
                <table className="w-full text-left text-xs font-mono">
                  <thead className="bg-slate-900 text-slate-400 text-[11px] border-b border-slate-800">
                    <tr>
                      <th className="py-2.5 px-3">Node Name</th>
                      <th className="py-2.5 px-3">Tailscale IP</th>
                      <th className="py-2.5 px-3">Tunnel Type</th>
                      <th className="py-2.5 px-3">Peer Latency</th>
                      <th className="py-2.5 px-3">GPU Hardware</th>
                      <th className="py-2.5 px-3">VRAM Load</th>
                      <th className="py-2.5 px-3">Power</th>
                      <th className="py-2.5 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-slate-300 text-[11px]">
                    {tailscaleNodes.map((n) => (
                      <tr key={n.id} className="hover:bg-slate-900/50">
                        <td className="py-2.5 px-3 font-bold text-white">{n.name}</td>
                        <td className="py-2.5 px-3 text-indigo-400">{n.tailscaleIp}</td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] ${
                              n.meshType === 'direct_p2p'
                                ? 'bg-emerald-950 text-emerald-400 border border-emerald-800/60'
                                : 'bg-amber-950 text-amber-400 border border-amber-800/60'
                            }`}
                          >
                            {n.meshType === 'direct_p2p' ? 'P2P WireGuard' : 'DERP Relay'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-bold">{n.pingMs}ms</td>
                        <td className="py-2.5 px-3 truncate max-w-[160px] text-slate-400">{n.gpuName}</td>
                        <td className="py-2.5 px-3">
                          {(n.vramUsedMb / 1024).toFixed(1)} / {(n.vramTotalMb / 1024).toFixed(1)} GB
                        </td>
                        <td className="py-2.5 px-3 text-emerald-400">{n.powerWatts || 220}W</td>
                        <td className="py-2.5 px-3 text-emerald-400 flex items-center gap-1">
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                          <span>Connected</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-5 py-3 border-t border-slate-800 bg-slate-950/80 text-xs text-slate-400">
          <div className="flex items-center gap-2 font-mono text-[11px]">
            <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
            <span>Tailscale mesh fleet synchronized (Tailnet WireGuard Tunnel)</span>
          </div>

          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium transition-colors"
          >
            Close Telemetry
          </button>
        </div>
      </div>

      {/* Connect Tailscale Box Modal */}
      {isAddNodeModalOpen && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-sm animate-fadeIn">
          <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Network className="h-4 w-4 text-indigo-400" />
                <h3 className="text-base font-bold text-white">Connect Tailscale Machine Box</h3>
              </div>
              <button onClick={() => setIsAddNodeModalOpen(false)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleAddNodeSubmit} className="space-y-3 text-xs">
              <div>
                <label className="text-slate-300 font-medium block mb-1">Machine Name / Identifier:</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Rig-Dual-4090 or MacStudio-M2Ultra"
                  value={newNodeName}
                  onChange={(e) => setNewNodeName(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-white"
                />
              </div>

              <div>
                <label className="text-slate-300 font-medium block mb-1">Tailscale IP (100.x.y.z):</label>
                <input
                  type="text"
                  required
                  placeholder="100.92.14.22"
                  value={newNodeIp}
                  onChange={(e) => setNewNodeIp(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-white font-mono"
                />
              </div>

              <div>
                <label className="text-slate-300 font-medium block mb-1">GPU Hardware Specification:</label>
                <input
                  type="text"
                  placeholder="2x NVIDIA RTX 4090 (48GB VRAM)"
                  value={newNodeGpu}
                  onChange={(e) => setNewNodeGpu(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-slate-300 font-medium block mb-1">Total VRAM (GB):</label>
                  <input
                    type="number"
                    value={newNodeVramGb}
                    onChange={(e) => setNewNodeVramGb(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-white font-mono"
                  />
                </div>
                <div>
                  <label className="text-slate-300 font-medium block mb-1">Host RAM (GB):</label>
                  <input
                    type="number"
                    value={newNodeRamGb}
                    onChange={(e) => setNewNodeRamGb(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-white font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="text-slate-300 font-medium block mb-1">Hosted Models (comma separated):</label>
                <input
                  type="text"
                  value={newNodeModels}
                  onChange={(e) => setNewNodeModels(e.target.value)}
                  placeholder="llama3.2:latest, deepseek-r1:7b, mistral:latest"
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-1.5 text-white font-mono"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsAddNodeModalOpen(false)}
                  className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-medium"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium"
                >
                  Connect Box to Mesh
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
