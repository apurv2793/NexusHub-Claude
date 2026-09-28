import React, { useState, useEffect } from 'react';
import { ModelProvider, TailscaleNode, ProviderType } from '../types/index.ts';
import { fetchTailscaleNodes } from '../services/apiClient.ts';
import {
  X,
  Cpu,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Zap,
  Server,
  Network,
  Plus,
  Trash2,
  Activity,
  HardDrive,
  Flame,
  Radio,
  ExternalLink,
} from 'lucide-react';

interface ProvidersConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  providers: ModelProvider[];
  onTestProvider: (id: string) => Promise<any>;
  onUpdateProvider: (id: string, updates: Partial<ModelProvider>) => Promise<any>;
  onAddProvider?: (payload: Partial<ModelProvider>) => Promise<any>;
  onDeleteProvider?: (id: string) => Promise<void>;
  onOpenSystemMonitor?: () => void;
}

export const ProvidersConfigModal: React.FC<ProvidersConfigModalProps> = ({
  isOpen,
  onClose,
  providers,
  onTestProvider,
  onUpdateProvider,
  onAddProvider,
  onDeleteProvider,
  onOpenSystemMonitor,
}) => {
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, any>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editUrl, setEditUrl] = useState('');
  const [editKey, setEditKey] = useState('');
  const [editTsNodeId, setEditTsNodeId] = useState<string>('');

  const [tailscaleNodes, setTailscaleNodes] = useState<TailscaleNode[]>([]);
  const [isLoadingNodes, setIsLoadingNodes] = useState(false);

  // New Provider on Tailscale box form
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newProvName, setNewProvName] = useState('');
  const [newProvType, setNewProvType] = useState<ProviderType>('ollama');
  const [newProvTsNodeId, setNewProvTsNodeId] = useState('');
  const [newProvCustomIp, setNewProvCustomIp] = useState('');
  const [newProvPort, setNewProvPort] = useState('11434');
  const [newProvModels, setNewProvModels] = useState('llama3.2:latest, deepseek-r1:7b');
  const [newProvApiKey, setNewProvApiKey] = useState('');
  const [isSubmittingNew, setIsSubmittingNew] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    loadNodes();
  }, [isOpen]);

  const loadNodes = async () => {
    setIsLoadingNodes(true);
    try {
      const nodes = await fetchTailscaleNodes();
      setTailscaleNodes(nodes);
      if (nodes.length > 0 && !newProvTsNodeId) {
        setNewProvTsNodeId(nodes[0].id);
      }
    } catch (err) {
      console.error('Failed to load Tailscale nodes:', err);
    } finally {
      setIsLoadingNodes(false);
    }
  };

  if (!isOpen) return null;

  const handleTest = async (id: string) => {
    setTestingId(id);
    try {
      const res = await onTestProvider(id);
      setTestResults((prev) => ({ ...prev, [id]: res }));
    } catch (err: any) {
      setTestResults((prev) => ({ ...prev, [id]: { status: 'offline', error: err.message } }));
    } finally {
      setTestingId(null);
    }
  };

  const handleStartEdit = (provider: ModelProvider) => {
    setEditingId(provider.id);
    setEditUrl(provider.baseUrl);
    setEditKey(provider.apiKey || '');
    setEditTsNodeId(provider.tailscaleNodeId || '');
  };

  const handleSaveEdit = async (id: string) => {
    try {
      const updates: Partial<ModelProvider> = {
        baseUrl: editUrl,
        apiKey: editKey || undefined,
        tailscaleNodeId: editTsNodeId || undefined,
      };

      if (editTsNodeId) {
        const node = tailscaleNodes.find((n) => n.id === editTsNodeId);
        if (node) {
          updates.tailscaleIp = node.tailscaleIp;
          updates.tailscaleHostname = node.hostname;
          updates.networkRoute = node.meshType === 'derp_relay' ? 'tailscale_derp' : 'tailscale_direct';
        }
      } else {
        updates.networkRoute = 'local_loopback';
      }

      await onUpdateProvider(id, updates);
      setEditingId(null);
      handleTest(id);
    } catch (err) {
      console.error(err);
    }
  };

  const handleProviderTypeChange = (type: ProviderType) => {
    setNewProvType(type);
    if (type === 'ollama') setNewProvPort('11434');
    else if (type === 'lmstudio') setNewProvPort('1234');
    else if (type === 'custom_openai') setNewProvPort('8000');
  };

  const handleCreateRemoteProvider = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onAddProvider) return;

    setIsSubmittingNew(true);
    try {
      const selectedNode = tailscaleNodes.find((n) => n.id === newProvTsNodeId);
      const targetIp = selectedNode?.tailscaleIp || newProvCustomIp || '100.92.14.22';

      let baseUrl = `http://${targetIp}:${newProvPort}`;
      if (newProvType === 'lmstudio' || newProvType === 'custom_openai') {
        baseUrl += '/v1';
      }

      const models = newProvModels
        .split(',')
        .map((m) => m.trim())
        .filter(Boolean);

      const name =
        newProvName.trim() ||
        `${newProvType.toUpperCase()} (${selectedNode ? selectedNode.name.split(' ')[0] : 'Remote'} over Tailscale)`;

      await onAddProvider({
        name,
        type: newProvType,
        baseUrl,
        apiKey: newProvApiKey || undefined,
        tailscaleNodeId: selectedNode?.id,
        tailscaleIp: targetIp,
        tailscaleHostname: selectedNode?.hostname,
        networkRoute: selectedNode?.meshType === 'derp_relay' ? 'tailscale_derp' : 'tailscale_direct',
        availableModels: models.length > 0 ? models : ['llama3.2:latest', 'qwen2.5:7b'],
        defaultModel: models[0] || 'llama3.2:latest',
        latencyMs: selectedNode?.pingMs || 16,
      });

      setIsAddModalOpen(false);
      setNewProvName('');
      setNewProvApiKey('');
    } catch (err) {
      console.error('Failed to create remote provider:', err);
    } finally {
      setIsSubmittingNew(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-md overflow-y-auto animate-fadeIn">
      <div className="relative w-full max-w-4xl rounded-xl border border-slate-800 bg-slate-900 p-6 shadow-2xl space-y-6 my-8">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600/20 border border-indigo-500/30 text-indigo-400">
              <Cpu className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-white tracking-tight">
                  Model Providers & Tailscale Multi-Unit Mesh
                </h2>
                <span className="px-2 py-0.5 text-[10px] font-mono rounded bg-indigo-950/80 text-indigo-300 border border-indigo-800/60">
                  Carrier-Grade CGNAT (100.64.0.0/10)
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                Manage inference backends hosted locally and across remote machines connected via private Tailscale WireGuard mesh.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tailscale Private Mesh Fleet Callout Banner */}
        <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-3">
            <div className="h-8 w-8 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0 mt-0.5">
              <Network className="h-4 w-4" />
            </div>
            <div>
              <div className="font-semibold text-slate-200 flex items-center gap-2">
                <span>Tailscale WireGuard Mesh Active</span>
                <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                <span className="font-mono text-emerald-400 font-normal">
                  ({tailscaleNodes.length} Boxes Online)
                </span>
              </div>
              <p className="text-slate-400 text-[11px] mt-0.5 leading-relaxed">
                Local model requests are routed over peer-to-peer WireGuard tunnels with zero firewall punch-through. Dialectic agents run seamlessly across heterogenous GPU clusters.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {onOpenSystemMonitor && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSystemMonitor();
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono font-medium bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-300 hover:text-white transition-colors"
              >
                <Activity className="h-3.5 w-3.5 text-emerald-400" />
                <span>Hardware Telemetry</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsAddModalOpen(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono font-medium bg-indigo-600 hover:bg-indigo-500 text-white shadow-xs transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Connect Remote Box</span>
            </button>
          </div>
        </div>

        {/* Add Remote Tailscale Provider Modal/Form */}
        {isAddModalOpen && (
          <div className="p-4 bg-slate-950/90 border border-indigo-500/40 rounded-xl space-y-4 animate-fadeIn">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <div className="flex items-center gap-2">
                <Radio className="h-4 w-4 text-indigo-400" />
                <h3 className="text-sm font-bold text-white">
                  Add Remote Tailscale Model Provider
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="text-slate-500 hover:text-slate-300"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateRemoteProvider} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-400 mb-1 font-mono">
                    Host Tailscale Machine:
                  </label>
                  <select
                    value={newProvTsNodeId}
                    onChange={(e) => setNewProvTsNodeId(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-200 font-mono text-xs focus:outline-none focus:border-indigo-500"
                  >
                    {tailscaleNodes.map((node) => (
                      <option key={node.id} value={node.id}>
                        {node.name} ({node.tailscaleIp}) - {node.gpuName.split(' ')[0]}
                      </option>
                    ))}
                    <option value="">Custom Tailscale IP Address...</option>
                  </select>
                </div>

                {!newProvTsNodeId && (
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1 font-mono">
                      Custom Tailscale IP (100.x.y.z):
                    </label>
                    <input
                      type="text"
                      placeholder="100.92.14.22"
                      value={newProvCustomIp}
                      onChange={(e) => setNewProvCustomIp(e.target.value)}
                      className="w-full bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-200 font-mono text-xs focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1 font-mono">
                    Provider Engine Type:
                  </label>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleProviderTypeChange('ollama')}
                      className={`flex-1 py-1.5 rounded text-xs font-mono font-medium border transition-colors ${
                        newProvType === 'ollama'
                          ? 'bg-indigo-600 text-white border-indigo-500'
                          : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
                      }`}
                    >
                      Ollama (:11434)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleProviderTypeChange('lmstudio')}
                      className={`flex-1 py-1.5 rounded text-xs font-mono font-medium border transition-colors ${
                        newProvType === 'lmstudio'
                          ? 'bg-indigo-600 text-white border-indigo-500'
                          : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
                      }`}
                    >
                      LM Studio (:1234)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleProviderTypeChange('custom_openai')}
                      className={`flex-1 py-1.5 rounded text-xs font-mono font-medium border transition-colors ${
                        newProvType === 'custom_openai'
                          ? 'bg-indigo-600 text-white border-indigo-500'
                          : 'bg-slate-900 text-slate-400 border-slate-800 hover:text-white'
                      }`}
                    >
                      vLLM (:8000)
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1 font-mono">
                    Provider Display Name (Optional):
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Remote Rig-4090 Ollama"
                    value={newProvName}
                    onChange={(e) => setNewProvName(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-200 font-mono text-xs focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1 font-mono">
                    Available Models (comma-separated):
                  </label>
                  <input
                    type="text"
                    value={newProvModels}
                    onChange={(e) => setNewProvModels(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-800 rounded-lg px-2.5 py-1.5 text-slate-200 font-mono text-xs focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-3 py-1.5 text-xs text-slate-400 hover:text-white"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingNew}
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-500 transition-colors shadow-xs"
                >
                  {isSubmittingNew ? 'Connecting...' : 'Connect to Mesh'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Providers List */}
        <div className="space-y-3.5 max-h-[500px] overflow-y-auto pr-1">
          {providers.map((p) => {
            const isTesting = testingId === p.id;
            const result = testResults[p.id];
            const isEditing = editingId === p.id;
            const tsNode = tailscaleNodes.find((n) => n.id === p.tailscaleNodeId);

            return (
              <div
                key={p.id}
                className="p-4 rounded-xl border border-slate-800 bg-slate-950/70 space-y-3 hover:border-slate-700/80 transition-all"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-start gap-2.5">
                    <div className="h-8 w-8 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center text-indigo-400 shrink-0 mt-0.5">
                      <Server className="h-4 w-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-bold text-white">{p.name}</h3>
                        <span
                          className={`h-2 w-2 rounded-full ${
                            p.status === 'online' ? 'bg-emerald-400 shadow-sm shadow-emerald-500/50' : 'bg-rose-400'
                          }`}
                        />
                      </div>

                      <div className="text-xs text-slate-400 font-mono flex flex-wrap items-center gap-2 mt-0.5">
                        <span className="text-indigo-400">{p.baseUrl}</span>
                        <span>·</span>
                        <span className="capitalize">{p.type}</span>
                        {p.latencyMs && (
                          <>
                            <span>·</span>
                            <span className="text-slate-500">{p.latencyMs}ms RTT</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Actions & Status */}
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => handleTest(p.id)}
                      disabled={isTesting}
                      className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono font-medium rounded-md bg-slate-900 border border-slate-800 text-slate-300 hover:text-white hover:border-slate-700 transition-colors"
                    >
                      <RefreshCw className={`h-3 w-3 ${isTesting ? 'animate-spin' : ''}`} />
                      <span>{isTesting ? 'Testing...' : 'Test Connection'}</span>
                    </button>

                    <button
                      onClick={() => (isEditing ? handleSaveEdit(p.id) : handleStartEdit(p))}
                      className="px-2.5 py-1 text-xs font-mono font-medium rounded-md bg-slate-900 border border-slate-800 text-indigo-400 hover:bg-slate-800 transition-colors"
                    >
                      {isEditing ? 'Save' : 'Configure'}
                    </button>

                    {onDeleteProvider && p.id.startsWith('prov-') && (
                      <button
                        onClick={() => onDeleteProvider(p.id)}
                        className="p-1 text-slate-500 hover:text-rose-400 transition-colors"
                        title="Delete Provider"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Tailscale Node Metadata & Hardware Stats Badge */}
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                  {tsNode ? (
                    <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-800 px-2 py-0.5 rounded text-slate-300">
                      <Network className="h-3 w-3 text-indigo-400" />
                      <span>Hosted on: <strong className="text-white">{tsNode.name}</strong></span>
                      <span className="text-slate-500">({tsNode.tailscaleIp})</span>
                      <span
                        className={`px-1.5 py-0.2 rounded text-[10px] ${
                          tsNode.meshType === 'direct_p2p'
                            ? 'bg-emerald-950/60 text-emerald-400 border border-emerald-800/60'
                            : 'bg-amber-950/60 text-amber-400 border border-amber-800/60'
                        }`}
                      >
                        {tsNode.meshType === 'direct_p2p' ? 'WireGuard Direct P2P' : 'DERP Relay'}
                      </span>
                    </div>
                  ) : p.tailscaleIp ? (
                    <div className="flex items-center gap-1.5 bg-slate-900 border border-slate-800 px-2 py-0.5 rounded text-slate-300">
                      <Network className="h-3 w-3 text-indigo-400" />
                      <span>Tailscale IP: <strong className="text-indigo-400">{p.tailscaleIp}</strong></span>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5 bg-slate-900/60 border border-slate-800 px-2 py-0.5 rounded text-slate-500">
                      <span>Loopback / Local Host</span>
                    </div>
                  )}

                  {/* Hardware resource telemetry on this provider */}
                  {p.resources && p.type !== 'gemini' && (
                    <div className="flex items-center gap-2 text-slate-400">
                      <span className="flex items-center gap-1">
                        <HardDrive className="h-3 w-3 text-indigo-400" />
                        <span>VRAM: {(p.resources.vramUsedMb / 1024).toFixed(1)}/{(p.resources.vramTotalMb / 1024).toFixed(1)} GB</span>
                      </span>
                      <span>·</span>
                      <span className="flex items-center gap-1">
                        <Flame className="h-3 w-3 text-amber-400" />
                        <span>{p.resources.temperatureC}°C</span>
                      </span>
                      <span>·</span>
                      <span className="text-emerald-400">{p.resources.inferenceSpeedTps} tok/s</span>
                    </div>
                  )}
                </div>

                {/* Edit Form */}
                {isEditing && (
                  <div className="p-3.5 bg-slate-900 border border-slate-800 rounded-lg space-y-3 text-xs animate-fadeIn">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-[11px] text-slate-400 block mb-1 font-mono">
                          Assign to Tailscale Mesh Box:
                        </label>
                        <select
                          value={editTsNodeId}
                          onChange={(e) => {
                            const val = e.target.value;
                            setEditTsNodeId(val);
                            const n = tailscaleNodes.find((node) => node.id === val);
                            if (n) {
                              const port = p.type === 'ollama' ? '11434' : p.type === 'lmstudio' ? '1234/v1' : '8000/v1';
                              setEditUrl(`http://${n.tailscaleIp}:${port}`);
                            }
                          }}
                          className="w-full bg-slate-950 border border-slate-800 px-2.5 py-1.5 rounded text-slate-200 font-mono text-xs focus:outline-none focus:border-indigo-500"
                        >
                          <option value="">No Tailscale Node (Localhost / Loopback)</option>
                          {tailscaleNodes.map((n) => (
                            <option key={n.id} value={n.id}>
                              {n.name} ({n.tailscaleIp}) - {n.gpuName.split(' ')[0]}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="text-[11px] text-slate-400 block mb-1 font-mono">
                          Base Endpoint URL:
                        </label>
                        <input
                          type="text"
                          value={editUrl}
                          onChange={(e) => setEditUrl(e.target.value)}
                          className="w-full bg-slate-950 border border-slate-800 px-2.5 py-1.5 rounded text-slate-200 font-mono text-xs focus:outline-none focus:border-indigo-500"
                        />
                      </div>
                    </div>

                    {p.type !== 'simulation' && p.type !== 'ollama' && (
                      <div>
                        <label className="text-[11px] text-slate-400 block mb-1 font-mono">
                          API / Bearer Key (Optional):
                        </label>
                        <input
                          type="password"
                          value={editKey}
                          onChange={(e) => setEditKey(e.target.value)}
                          placeholder="Bearer token or leave empty"
                          className="w-full bg-slate-950 border border-slate-800 px-2.5 py-1.5 rounded text-slate-200 font-mono text-xs focus:outline-none focus:border-indigo-500"
                        />
                      </div>
                    )}

                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        onClick={() => setEditingId(null)}
                        className="px-3 py-1 text-xs text-slate-400 hover:text-white"
                      >
                        Cancel
                      </button>
                      <button
                        onClick={() => handleSaveEdit(p.id)}
                        className="px-3 py-1 text-xs font-semibold text-white bg-indigo-600 rounded hover:bg-indigo-500"
                      >
                        Save & Test
                      </button>
                    </div>
                  </div>
                )}

                {/* Result Feedback Banner */}
                {result && (
                  <div
                    className={`p-2.5 rounded-lg border text-xs font-mono ${
                      result.status === 'online'
                        ? 'bg-emerald-950/20 border-emerald-800/40 text-emerald-300'
                        : 'bg-rose-950/20 border-rose-800/40 text-rose-300'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      {result.status === 'online' ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <AlertCircle className="h-3.5 w-3.5 text-rose-400" />
                      )}
                      <span>
                        Status: {result.status.toUpperCase()}{' '}
                        {result.latencyMs ? `(${result.latencyMs}ms latency)` : ''}
                      </span>
                    </div>
                    {result.diagnostic && (
                      <p className="mt-1 text-[11px] text-slate-400 font-sans">
                        {result.diagnostic}
                      </p>
                    )}
                  </div>
                )}

                {/* Discovered Models Tags */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1 text-xs">
                  <span className="text-[11px] text-slate-500 font-mono">Available Models:</span>
                  {p.availableModels.map((m) => (
                    <span
                      key={m}
                      className="px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-[11px] font-mono text-slate-300"
                    >
                      {m}
                    </span>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-800 pt-4">
          <div className="text-xs text-slate-500 font-mono">
            {providers.length} configured model providers · Tailscale WireGuard peer encryption enabled
          </div>
          <button
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-white bg-indigo-600 rounded-lg hover:bg-indigo-500 transition-colors shadow-xs"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
