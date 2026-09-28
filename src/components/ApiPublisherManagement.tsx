import React, { useState } from 'react';
import { PublishedApi, Workflow } from '../types/index.ts';
import {
  Server,
  Plus,
  Play,
  Copy,
  Check,
  Trash2,
  ExternalLink,
  Code,
  Shield,
  Zap,
  Clock,
  Layers,
  Sparkles,
  ToggleLeft,
  ToggleRight,
  TrendingUp,
} from 'lucide-react';

interface ApiPublisherManagementProps {
  publishedApis: PublishedApi[];
  workflows: Workflow[];
  onPublishApi: (payload: any) => Promise<any>;
  onUpdateApi: (id: string, updates: Partial<PublishedApi>) => Promise<any>;
  onDeleteApi: (id: string) => Promise<any>;
  onTestDispatch: (apiId: string) => void;
  onNavigateToOrchestrator: () => void;
}

export const ApiPublisherManagement: React.FC<ApiPublisherManagementProps> = ({
  publishedApis,
  workflows,
  onPublishApi,
  onUpdateApi,
  onDeleteApi,
  onTestDispatch,
  onNavigateToOrchestrator,
}) => {
  const [isPublishModalOpen, setIsPublishModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [description, setDescription] = useState('');
  const [selectedWorkflowId, setSelectedWorkflowId] = useState(workflows[0]?.id || '');
  const [authType, setAuthType] = useState<'api_key' | 'bearer' | 'none'>('api_key');
  const [rateLimit, setRateLimit] = useState(60);
  const [concurrency, setConcurrency] = useState(3);
  const [tagInput, setTagInput] = useState('Production, Consensus, Architecture');

  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);
  const [copiedCurlId, setCopiedCurlId] = useState<string | null>(null);
  const [activeCodeTab, setActiveCodeTab] = useState<string | null>(null);

  const currentHost = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';

  const handleCopyKey = (id: string, key: string) => {
    navigator.clipboard.writeText(key);
    setCopiedKeyId(id);
    setTimeout(() => setCopiedKeyId(null), 2000);
  };

  const handleCopyCurl = (api: PublishedApi) => {
    const curl = `curl -X POST "${currentHost}/api/v1/orchestrator/dispatch" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: ${api.apiKey || 'YOUR_KEY'}" \\
  -d '{
    "apiId": "${api.id}",
    "taskTitle": "Autonomous Dialectic Analysis Task",
    "priority": "high",
    "customParameters": { "depth": "rigorous", "verifyInvariants": true }
  }'`;
    navigator.clipboard.writeText(curl);
    setCopiedCurlId(api.id);
    setTimeout(() => setCopiedCurlId(null), 2000);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name || !selectedWorkflowId) return;

    const tags = tagInput.split(',').map((t) => t.trim()).filter(Boolean);
    try {
      await onPublishApi({
        name,
        slug: slug.trim() || undefined,
        description,
        workflowTemplateId: selectedWorkflowId,
        authType,
        rateLimitPerMinute: Number(rateLimit),
        concurrencyLimit: Number(concurrency),
        tags,
      });

      setName('');
      setSlug('');
      setDescription('');
      setIsPublishModalOpen(false);
    } catch (err) {
      console.error(err);
    }
  };

  const toggleStatus = async (api: PublishedApi) => {
    const nextStatus = api.status === 'active' ? 'paused' : 'active';
    await onUpdateApi(api.id, { status: nextStatus });
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto px-4 sm:px-6 py-6">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <div className="flex items-center gap-2 text-xs font-mono text-indigo-400 uppercase tracking-wider mb-1">
            <span>External Service Integration</span>
            <span>·</span>
            <span>Agentic Workflow APIs</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            API Publisher & Management
          </h1>
          <p className="text-sm text-slate-400 mt-1 max-w-3xl leading-relaxed">
            Expose any structured multi-agent debate workflow as a high-throughput, secured HTTP endpoint for microservices, CI/CD pipelines, and autonomous external agents.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={onNavigateToOrchestrator}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-mono font-medium text-slate-300 bg-slate-900 border border-slate-800 rounded-lg hover:bg-slate-800 hover:text-white transition-colors"
          >
            <Clock className="h-3.5 w-3.5 text-indigo-400" />
            <span>View Live Request Queue</span>
          </button>

          <button
            onClick={() => setIsPublishModalOpen(true)}
            className="flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors shadow-xs"
          >
            <Plus className="h-4 w-4" />
            <span>Publish New Workflow API</span>
          </button>
        </div>
      </div>

      {/* Aggregate Overview Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
        <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-xl space-y-1">
          <span className="text-slate-400 font-mono text-[11px]">Published Endpoints</span>
          <div className="text-2xl font-bold font-mono text-white tabular-nums">
            {publishedApis.length}
          </div>
        </div>

        <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-xl space-y-1">
          <span className="text-slate-400 font-mono text-[11px]">Total Executions Triggered</span>
          <div className="text-2xl font-bold font-mono text-indigo-400 tabular-nums">
            {publishedApis.reduce((acc, a) => acc + (a.totalRequests || 0), 0)}
          </div>
        </div>

        <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-xl space-y-1">
          <span className="text-slate-400 font-mono text-[11px]">Avg Success Rate</span>
          <div className="text-2xl font-bold font-mono text-emerald-400 tabular-nums">
            {publishedApis.length > 0
              ? Math.round(
                  (publishedApis.reduce((acc, a) => acc + (a.successfulRequests || 0), 0) /
                    Math.max(1, publishedApis.reduce((acc, a) => acc + (a.totalRequests || 0), 0))) *
                    100
                )
              : 100}
            %
          </div>
        </div>

        <div className="p-4 bg-slate-900/60 border border-slate-800 rounded-xl space-y-1">
          <span className="text-slate-400 font-mono text-[11px]">Avg Execution Latency</span>
          <div className="text-2xl font-bold font-mono text-amber-400 tabular-nums">
            {publishedApis.length > 0
              ? Math.round(
                  publishedApis.reduce((acc, a) => acc + (a.avgLatencyMs || 0), 0) / publishedApis.length
                )
              : 1450}
            ms
          </div>
        </div>
      </div>

      {/* Published APIs Cards */}
      <div className="space-y-4">
        {publishedApis.map((api) => {
          const associatedWorkflow = workflows.find((w) => w.id === api.workflowTemplateId);
          const isCodeOpen = activeCodeTab === api.id;

          return (
            <div
              key={api.id}
              className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 space-y-4 hover:border-slate-700 transition-all shadow-xs"
            >
              {/* Card Header */}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-800/80 pb-3">
                <div className="flex items-start gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-950/70 border border-indigo-700/50 text-indigo-400 shrink-0 mt-0.5">
                    <Server className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold text-white tracking-tight">
                        {api.name}
                      </h3>
                      <span className="text-[11px] font-mono text-slate-500">v{api.version}</span>
                      <span
                        className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded font-bold border ${
                          api.status === 'active'
                            ? 'bg-emerald-950/40 border-emerald-800/60 text-emerald-400'
                            : 'bg-amber-950/40 border-amber-800/60 text-amber-400'
                        }`}
                      >
                        {api.status}
                      </span>
                    </div>

                    <p className="text-xs text-slate-400 mt-1 line-clamp-2">
                      {api.description}
                    </p>

                    <div className="flex flex-wrap items-center gap-2 mt-2 text-[11px] font-mono text-slate-400">
                      <span className="text-slate-500">Slug:</span>
                      <span className="text-indigo-300 bg-slate-950 px-2 py-0.5 rounded border border-slate-800">
                        /api/v1/orchestrator/{api.slug}
                      </span>
                      <span className="text-slate-600">·</span>
                      <span className="text-slate-500">Template:</span>
                      <span className="text-slate-300 truncate max-w-xs">
                        {associatedWorkflow?.title || api.workflowTemplateId}
                      </span>
                      <span className="text-slate-600">·</span>
                      <span className="text-slate-500">Rate Limit:</span>
                      <span className="text-slate-300">{api.rateLimitPerMinute} req/min</span>
                      <span className="text-slate-600">·</span>
                      <span className="text-slate-500">Concurrency:</span>
                      <span className="text-slate-300">{api.concurrencyLimit} active</span>
                    </div>
                  </div>
                </div>

                {/* API Action Controls */}
                <div className="flex items-center gap-2 shrink-0 self-end lg:self-center">
                  <button
                    onClick={() => toggleStatus(api)}
                    className="flex items-center gap-1 px-2.5 py-1 text-xs font-mono rounded bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors"
                    title="Toggle active status"
                  >
                    <span>{api.status === 'active' ? 'Pause' : 'Activate'}</span>
                  </button>

                  <button
                    onClick={() => onTestDispatch(api.id)}
                    className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded bg-indigo-600 hover:bg-indigo-500 text-white transition-colors"
                  >
                    <Play className="h-3 w-3 fill-current" />
                    <span>Trigger Test</span>
                  </button>

                  <button
                    onClick={() => setActiveCodeTab(isCodeOpen ? null : api.id)}
                    className={`flex items-center gap-1 px-2.5 py-1.5 text-xs font-mono rounded transition-colors ${
                      isCodeOpen
                        ? 'bg-indigo-950 border border-indigo-700 text-indigo-300'
                        : 'bg-slate-950 border border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    <Code className="h-3.5 w-3.5" />
                    <span>Snippet</span>
                  </button>

                  <button
                    onClick={() => onDeleteApi(api.id)}
                    className="p-1.5 text-slate-500 hover:text-rose-400 hover:bg-rose-950/20 rounded transition-colors"
                    title="Delete Published API"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* API Key & Telemetry Row */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs bg-slate-950/80 p-3 rounded-lg border border-slate-800/80">
                <div className="flex items-center gap-2">
                  <Shield className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                  <span className="text-slate-400 font-mono text-[11px]">API Key:</span>
                  <span className="font-mono text-slate-300 text-xs bg-slate-900 px-2 py-0.5 rounded border border-slate-800">
                    {api.apiKey ? `${api.apiKey.slice(0, 10)}••••••••••••` : 'None'}
                  </span>
                  {api.apiKey && (
                    <button
                      onClick={() => handleCopyKey(api.id, api.apiKey!)}
                      className="text-slate-400 hover:text-white transition-colors p-1"
                      title="Copy API Key"
                    >
                      {copiedKeyId === api.id ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-4 text-[11px] font-mono text-slate-400">
                  <div>
                    Total Requests: <span className="text-slate-200 font-bold">{api.totalRequests}</span>
                  </div>
                  <div>
                    Success: <span className="text-emerald-400 font-bold">{api.successfulRequests}</span>
                  </div>
                  <div>
                    Failed: <span className="text-rose-400 font-bold">{api.failedRequests}</span>
                  </div>
                  <div>
                    Avg Latency: <span className="text-amber-400 font-bold">{api.avgLatencyMs}ms</span>
                  </div>
                </div>
              </div>

              {/* Code Snippet Drawer */}
              {isCodeOpen && (
                <div className="p-4 bg-slate-950 rounded-lg border border-slate-800 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-mono text-indigo-400 font-semibold">
                      cURL Integration for External Services
                    </span>
                    <button
                      onClick={() => handleCopyCurl(api)}
                      className="flex items-center gap-1 text-slate-400 hover:text-white transition-colors text-xs font-mono"
                    >
                      {copiedCurlId === api.id ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copiedCurlId === api.id ? 'Copied' : 'Copy cURL'}</span>
                    </button>
                  </div>
                  <pre className="p-3 bg-slate-900 rounded font-mono text-xs text-slate-300 overflow-x-auto leading-relaxed">
{`curl -X POST "${currentHost}/api/v1/orchestrator/dispatch" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: ${api.apiKey || 'YOUR_KEY'}" \\
  -d '{
    "apiId": "${api.id}",
    "taskTitle": "Autonomous Dialectic Analysis Task",
    "priority": "high",
    "customParameters": { "depth": "rigorous", "verifyInvariants": true }
  }'`}
                  </pre>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Publish New API Modal */}
      {isPublishModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-xs overflow-y-auto">
          <div className="relative w-full max-w-2xl rounded-xl border border-slate-800 bg-slate-900 p-6 shadow-2xl space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="h-5 w-5 text-indigo-400" />
                <h3 className="text-base font-bold text-white">
                  Publish Workflow Structure as API
                </h3>
              </div>
              <button
                onClick={() => setIsPublishModalOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block text-slate-300 font-medium mb-1">
                  API Service Name
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Distributed Ledger Consensus Pipeline"
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-300 font-medium mb-1">
                    URL Endpoint Slug (Optional)
                  </label>
                  <input
                    type="text"
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    placeholder="e.g. ledger-consensus-service"
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 font-medium mb-1">
                    Select Workflow Template
                  </label>
                  <select
                    value={selectedWorkflowId}
                    onChange={(e) => setSelectedWorkflowId(e.target.value)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-indigo-500"
                  >
                    {workflows.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.title} ({w.agents.length} agents)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-slate-300 font-medium mb-1">
                  Endpoint Description & Mission
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Specify what this agentic consensus API evaluates and returns to callers..."
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-300 font-medium mb-1">
                    Authentication
                  </label>
                  <select
                    value={authType}
                    onChange={(e) => setAuthType(e.target.value as any)}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-indigo-500 font-mono"
                  >
                    <option value="api_key">X-API-Key Header</option>
                    <option value="bearer">Bearer Token</option>
                    <option value="none">Public / Internal Gateway</option>
                  </select>
                </div>

                <div>
                  <label className="block text-slate-300 font-medium mb-1">
                    Rate Limit (req/min)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={300}
                    value={rateLimit}
                    onChange={(e) => setRateLimit(Number(e.target.value))}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 font-medium mb-1">
                    Max Concurrent Requests
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={concurrency}
                    onChange={(e) => setConcurrency(Number(e.target.value))}
                    className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 font-mono focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-300 font-medium mb-1">
                  Tags (comma separated)
                </label>
                <input
                  type="text"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  placeholder="Security, Production, Red-Team"
                  className="w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-slate-200 focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsPublishModalOpen(false)}
                  className="px-4 py-2 text-slate-400 hover:text-white transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold shadow-xs"
                >
                  Publish API Endpoint
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
