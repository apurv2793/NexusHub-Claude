import React, { useState } from 'react';
import { Workflow } from '../types/index.ts';
import { X, Copy, Check, Download, FileText, CheckCircle2 } from 'lucide-react';

interface ExportReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  workflow: Workflow;
}

export const ExportReportModal: React.FC<ExportReportModalProps> = ({
  isOpen,
  onClose,
  workflow,
}) => {
  const [format, setFormat] = useState<'markdown' | 'json'>('markdown');
  const [copied, setCopied] = useState(false);

  if (!isOpen) return null;

  const generateMarkdown = () => {
    let md = `# Autonomous Agent Consensus Report: ${workflow.title}\n\n`;
    md += `**Protocol:** ${workflow.protocol.toUpperCase()}  \n`;
    md += `**Status:** ${workflow.status.toUpperCase()}  \n`;
    md += `**Consensus Threshold:** ${workflow.consensusThreshold}%  \n`;
    md += `**Date:** ${new Date(workflow.createdAt).toUTCString()}  \n\n`;

    md += `## 1. Executive Objective\n\n${workflow.taskDescription}\n\n`;

    if (workflow.consensusReport) {
      md += `## 2. Certified Consensus Outcome\n\n`;
      md += `**Final Convergence Score:** ${workflow.consensusReport.finalScore}% (${(workflow.consensusReport.status || 'completed').toUpperCase()})\n\n`;
      md += `### Synthesised Solution\n\n${workflow.consensusReport.synthesisedSolution}\n\n`;

      if (workflow.consensusReport.keyAgreements && workflow.consensusReport.keyAgreements.length > 0) {
        md += `### Ratified Invariants & Agreements\n`;
        workflow.consensusReport.keyAgreements.forEach((item) => {
          md += `- ${item}\n`;
        });
        md += `\n`;
      }

      if (workflow.consensusReport.unresolvedDissents && workflow.consensusReport.unresolvedDissents.length > 0) {
        md += `### Recorded Boundary Dissents & Caveats\n`;
        workflow.consensusReport.unresolvedDissents.forEach((item) => {
          md += `- ${item}\n`;
        });
        md += `\n`;
      }

      if (workflow.consensusReport.actionPlan && workflow.consensusReport.actionPlan.length > 0) {
        md += `### Phase-Wise Action Plan\n`;
        workflow.consensusReport.actionPlan.forEach((step, idx) => {
          md += `${idx + 1}. ${step}\n`;
        });
        md += `\n`;
      }
    }

    md += `## 3. Structured Dialectic Transcript\n\n`;
    (workflow.rounds || []).forEach((round) => {
      md += `### Round ${round.roundNumber}: ${round.title}\n`;
      md += `*Focus: ${round.focusTopic}*  \n`;
      md += `*Round Alignment Score: ${round.roundConsensusScore}%*\n\n`;

      (round.turns || []).forEach((turn) => {
        md += `#### [${(turn.argumentNode?.type || 'argument').toUpperCase()}] ${turn.agentName} (${turn.agentRole})\n`;
        md += `**Platform & Model:** ${(turn.providerType || 'local').toUpperCase()} - \`${turn.modelId}\` (${turn.executionTimeMs}ms)\n\n`;
        md += `${turn.content}\n\n`;

        if (turn.argumentNode?.keyAssertions && turn.argumentNode.keyAssertions.length > 0) {
          md += `*Key Assertions:*\n`;
          turn.argumentNode.keyAssertions.forEach((assertion) => {
            md += `- ${assertion}\n`;
          });
          md += `\n`;
        }
      });
    });

    return md;
  };

  const contentText = format === 'markdown' ? generateMarkdown() : JSON.stringify(workflow, null, 2);

  const handleCopy = () => {
    navigator.clipboard.writeText(contentText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const blob = new Blob([contentText], {
      type: format === 'markdown' ? 'text/markdown;charset=utf-8;' : 'application/json;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${workflow.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-consensus.${format === 'markdown' ? 'md' : 'json'}`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-xs overflow-y-auto">
      <div className="relative w-full max-w-3xl rounded-xl border border-slate-800 bg-slate-900 p-6 shadow-2xl space-y-5 my-8">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-indigo-400" />
            <h3 className="text-base font-bold text-white">Export Consensus Report</h3>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1 p-1 bg-slate-950 border border-slate-800 rounded-lg text-xs">
            <button
              onClick={() => setFormat('markdown')}
              className={`px-3 py-1 rounded transition-colors ${
                format === 'markdown' ? 'bg-slate-800 text-white font-semibold' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Markdown (.md)
            </button>
            <button
              onClick={() => setFormat('json')}
              className={`px-3 py-1 rounded transition-colors ${
                format === 'json' ? 'bg-slate-800 text-white font-semibold' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Raw JSON (.json)
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleCopy}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-800 border border-slate-700 text-slate-200 hover:text-white transition-colors"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'Copied!' : 'Copy to Clipboard'}</span>
            </button>
            <button
              onClick={handleDownload}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-indigo-600 text-white hover:bg-indigo-500 transition-colors shadow-xs"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download File</span>
            </button>
          </div>
        </div>

        <div className="rounded-lg border border-slate-800 bg-slate-950 p-4 max-h-[460px] overflow-y-auto">
          <pre className="text-xs font-mono text-slate-300 whitespace-pre-wrap leading-relaxed">
            {contentText}
          </pre>
        </div>
      </div>
    </div>
  );
};
