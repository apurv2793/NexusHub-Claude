import React, { useState } from 'react';
import {
  X,
  Terminal,
  Copy,
  Check,
  Play,
  Download,
  Code,
  Layers,
  Sparkles,
  Server,
  Zap,
} from 'lucide-react';

interface ApiExplorerModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeWorkflowId?: string;
}

export const ApiExplorerModal: React.FC<ApiExplorerModalProps> = ({
  isOpen,
  onClose,
  activeWorkflowId,
}) => {
  const [selectedEndpoint, setSelectedEndpoint] = useState<'create' | 'get' | 'stream' | 'providers'>('create');
  const [activeLang, setActiveLang] = useState<'curl' | 'python' | 'javascript'>('curl');
  const [copied, setCopied] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [apiResponse, setApiResponse] = useState<any>(null);

  if (!isOpen) return null;

  const currentHost = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const targetId = activeWorkflowId || 'wf-rfc-monolith-vs-microservices';

  const snippets = {
    create: {
      curl: `curl -X POST "${currentHost}/api/v1/workflows" \\
  -H "Content-Type: application/json" \\
  -d '{
    "title": "Automated Security Assessment",
    "taskDescription": "Evaluate vulnerability severity and determine mitigation strategy",
    "protocol": "dialectic",
    "maxRounds": 3,
    "consensusThreshold": 85,
    "autoStart": true,
    "webhookUrl": "https://api.mycorp.internal/hooks/consensus"
  }'`,
      python: `import requests

url = "${currentHost}/api/v1/workflows"
payload = {
    "title": "Automated Security Assessment",
    "taskDescription": "Evaluate vulnerability severity and determine mitigation strategy",
    "protocol": "dialectic",
    "maxRounds": 3,
    "consensusThreshold": 85,
    "autoStart": True,
    "webhookUrl": "https://api.mycorp.internal/hooks/consensus"
}

response = requests.post(url, json=payload)
data = response.json()
print("Launched workflow ID:", data["workflow"]["id"])`,
      javascript: `const response = await fetch("${currentHost}/api/v1/workflows", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    title: "Automated Security Assessment",
    taskDescription: "Evaluate vulnerability severity and determine mitigation strategy",
    protocol: "dialectic",
    maxRounds: 3,
    consensusThreshold: 85,
    autoStart: true,
    webhookUrl: "https://api.mycorp.internal/hooks/consensus"
  })
});

const { workflow } = await response.json();
console.log("Launched workflow ID:", workflow.id);`,
    },
    get: {
      curl: `curl -X GET "${currentHost}/api/v1/workflows/${targetId}"`,
      python: `import requests

url = "${currentHost}/api/v1/workflows/${targetId}"
response = requests.get(url)
workflow = response.json()["workflow"]
print("Consensus Score:", workflow.get("consensusReport", {}).get("finalScore"))`,
      javascript: `const response = await fetch("${currentHost}/api/v1/workflows/${targetId}");
const { workflow } = await response.json();
console.log("Consensus Verdict:", workflow.consensusReport?.verdictSummary);`,
    },
    stream: {
      curl: `curl -N -H "Accept: text/event-stream" "${currentHost}/api/v1/workflows/${targetId}/stream"`,
      python: `import requests
import sseclient # pip install sseclient-py

url = "${currentHost}/api/v1/workflows/${targetId}/stream"
response = requests.get(url, stream=True, headers={'Accept': 'text/event-stream'})
client = sseclient.SSEClient(response)

for event in client.events():
    print(f"Event: {event.event} -> {event.data}")`,
      javascript: `// Real-Time Server-Sent Events (SSE) Stream
const eventSource = new EventSource("${currentHost}/api/v1/workflows/${targetId}/stream");

eventSource.addEventListener("turn_completed", (e) => {
  const { turn } = JSON.parse(e.data);
  console.log(\`Agent \${turn.agentName} completed turn: \${turn.argumentNode.type}\`);
});

eventSource.addEventListener("workflow_completed", (e) => {
  const { workflow } = JSON.parse(e.data);
  console.log("Consensus Achieved:", workflow.consensusReport.achieved);
  eventSource.close();
});`,
    },
    providers: {
      curl: `curl -X GET "${currentHost}/api/v1/providers"`,
      python: `import requests

url = "${currentHost}/api/v1/providers"
response = requests.get(url)
print(response.json())`,
      javascript: `const response = await fetch("${currentHost}/api/v1/providers");
const data = await response.json();
console.log(data.providers);`,
    },
  };

  const handleCopy = () => {
    const text = snippets[selectedEndpoint][activeLang];
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleExecuteLiveTest = async () => {
    setIsExecuting(true);
    setApiResponse(null);
    const start = Date.now();

    try {
      let res;
      if (selectedEndpoint === 'create') {
        res = await fetch('/api/v1/workflows', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: 'Automated Microservice Migration Triage (API Triggered)',
            taskDescription: 'Live API test payload evaluating memory allocation constraints.',
            protocol: 'dialectic',
            maxRounds: 2,
            consensusThreshold: 80,
            autoStart: true,
          }),
        });
      } else if (selectedEndpoint === 'get') {
        res = await fetch(`/api/v1/workflows/${targetId}`);
      } else if (selectedEndpoint === 'providers') {
        res = await fetch('/api/v1/providers');
      } else {
        // SSE stream test: test connectivity
        res = await fetch(`/api/v1/workflows/${targetId}`);
      }

      const json = await res.json();
      setApiResponse({
        status: res.status,
        latencyMs: Date.now() - start,
        data: json,
      });
    } catch (err: any) {
      setApiResponse({
        status: 'Error',
        error: err.message,
      });
    } finally {
      setIsExecuting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-xs overflow-y-auto">
      <div className="relative w-full max-w-4xl rounded-xl border border-slate-800 bg-slate-900 p-6 shadow-2xl space-y-6 my-8">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
              <Terminal className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-white">
                Autonomous Agent API & Integration Hub
              </h2>
              <p className="text-xs text-slate-400">
                Trigger workflows, stream turn emissions via SSE, and consume consensus results in other services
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

        {/* Endpoint Selector Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1 text-xs">
          <button
            onClick={() => {
              setSelectedEndpoint('create');
              setApiResponse(null);
            }}
            className={`px-3 py-1.5 rounded-lg font-mono font-medium transition-colors flex items-center gap-1.5 ${
              selectedEndpoint === 'create'
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-950 text-slate-400 hover:text-slate-200 border border-slate-800'
            }`}
          >
            <span className="font-bold text-emerald-400">POST</span>
            <span>/api/v1/workflows</span>
          </button>

          <button
            onClick={() => {
              setSelectedEndpoint('stream');
              setApiResponse(null);
            }}
            className={`px-3 py-1.5 rounded-lg font-mono font-medium transition-colors flex items-center gap-1.5 ${
              selectedEndpoint === 'stream'
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-950 text-slate-400 hover:text-slate-200 border border-slate-800'
            }`}
          >
            <span className="font-bold text-blue-400">GET (SSE)</span>
            <span>/workflows/:id/stream</span>
          </button>

          <button
            onClick={() => {
              setSelectedEndpoint('get');
              setApiResponse(null);
            }}
            className={`px-3 py-1.5 rounded-lg font-mono font-medium transition-colors flex items-center gap-1.5 ${
              selectedEndpoint === 'get'
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-950 text-slate-400 hover:text-slate-200 border border-slate-800'
            }`}
          >
            <span className="font-bold text-blue-400">GET</span>
            <span>/workflows/:id</span>
          </button>

          <button
            onClick={() => {
              setSelectedEndpoint('providers');
              setApiResponse(null);
            }}
            className={`px-3 py-1.5 rounded-lg font-mono font-medium transition-colors flex items-center gap-1.5 ${
              selectedEndpoint === 'providers'
                ? 'bg-indigo-600 text-white'
                : 'bg-slate-950 text-slate-400 hover:text-slate-200 border border-slate-800'
            }`}
          >
            <span className="font-bold text-blue-400">GET</span>
            <span>/providers</span>
          </button>
        </div>

        {/* Code Snippet Box */}
        <div className="rounded-xl border border-slate-800 bg-slate-950 overflow-hidden">
          {/* Top Bar inside Code Box */}
          <div className="flex items-center justify-between px-4 py-2.5 bg-slate-900/80 border-b border-slate-800">
            <div className="flex items-center gap-2">
              <button
                onClick={() => setActiveLang('curl')}
                className={`text-xs font-mono font-medium px-2 py-1 rounded transition-colors ${
                  activeLang === 'curl' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                cURL
              </button>
              <button
                onClick={() => setActiveLang('python')}
                className={`text-xs font-mono font-medium px-2 py-1 rounded transition-colors ${
                  activeLang === 'python' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Python
              </button>
              <button
                onClick={() => setActiveLang('javascript')}
                className={`text-xs font-mono font-medium px-2 py-1 rounded transition-colors ${
                  activeLang === 'javascript' ? 'bg-slate-800 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Node.js
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={handleCopy}
                className="flex items-center gap-1 text-xs text-slate-400 hover:text-white transition-colors"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Copied' : 'Copy'}</span>
              </button>

              <button
                onClick={handleExecuteLiveTest}
                disabled={isExecuting}
                className="flex items-center gap-1 rounded bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-500 transition-colors disabled:opacity-50"
              >
                <Play className="h-3 w-3 fill-current" />
                <span>{isExecuting ? 'Sending...' : 'Send Live Request'}</span>
              </button>
            </div>
          </div>

          <pre className="p-4 text-xs font-mono text-slate-300 overflow-x-auto leading-relaxed max-h-56">
            {snippets[selectedEndpoint][activeLang]}
          </pre>
        </div>

        {/* Live Execution Output Panel */}
        {apiResponse && (
          <div className="rounded-xl border border-slate-800 bg-slate-950 p-4 space-y-2">
            <div className="flex items-center justify-between text-xs font-mono">
              <div className="flex items-center gap-2">
                <span className="text-slate-400">Response Status:</span>
                <span
                  className={`font-bold ${
                    apiResponse.status >= 200 && apiResponse.status < 300
                      ? 'text-emerald-400'
                      : 'text-rose-400'
                  }`}
                >
                  {apiResponse.status}
                </span>
                {apiResponse.latencyMs && (
                  <span className="text-slate-500">({apiResponse.latencyMs}ms)</span>
                )}
              </div>
              <span className="text-slate-500 font-sans">Live Gateway Response</span>
            </div>
            <pre className="text-xs font-mono text-emerald-300 max-h-48 overflow-y-auto bg-slate-900/60 p-3 rounded border border-slate-800/80">
              {JSON.stringify(apiResponse.data || apiResponse.error, null, 2)}
            </pre>
          </div>
        )}

        {/* Webhook Specification Callout */}
        <div className="p-3.5 bg-slate-950/70 border border-slate-800 rounded-lg text-xs space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-indigo-400 font-mono">
              Webhook Event Delivery Schema
            </span>
            <a
              href="/api/v1/openapi.json"
              target="_blank"
              rel="noreferrer"
              className="text-slate-400 hover:text-white flex items-center gap-1 font-mono text-[11px]"
            >
              <span>Download OpenAPI 3.0</span>
              <Download className="h-3 w-3" />
            </a>
          </div>
          <p className="text-slate-300 leading-relaxed text-[11px]">
            When configured on any workflow, the orchestration engine posts an HTTP payload to your service upon consensus certification:
          </p>
          <pre className="p-2 bg-slate-900 rounded font-mono text-[11px] text-slate-400 overflow-x-auto">
{`{
  "event": "workflow.completed",
  "workflowId": "wf-17180029",
  "title": "Ledger Architecture RFC",
  "consensusStatus": "reached",
  "finalScore": 92,
  "completedAt": "2026-09-28T08:14:00Z"
}`}
          </pre>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end border-t border-slate-800 pt-4">
          <button
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-white bg-slate-800 rounded-lg hover:bg-slate-700 transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
