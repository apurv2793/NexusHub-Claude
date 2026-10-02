import { state } from '../state.ts';
import type { Workflow, WorkflowTemplate } from '../../src/types/index.ts';

/**
 * Template feedback loop — templates learn from real run outcomes.
 *
 * Every completed workflow that was instantiated from a template updates that
 * template's health stats. A refined workflow (edited agents/prompts/thresholds
 * that reached consensus) can be promoted into a new template *version*.
 */

export function recordWorkflowOutcome(workflow: Workflow): void {
  if (!workflow.templateId) return;
  // Dry-runs are simulated — they must never feed a template's evolution stats.
  if (workflow.dryRun) return;
  const template = state.templates.find((t) => t.id === workflow.templateId);
  if (!template) return;

  const stats = template.stats ?? { usageCount: 0, successCount: 0, avgConsensusScore: 0, avgRounds: 0 };
  const score = workflow.consensusReport?.finalScore ?? 0;
  const rounds = workflow.currentRound;

  stats.avgConsensusScore =
    Math.round(((stats.avgConsensusScore * stats.usageCount + score) / (stats.usageCount + 1)) * 10) / 10;
  stats.avgRounds = Math.round(((stats.avgRounds * stats.usageCount + rounds) / (stats.usageCount + 1)) * 10) / 10;
  stats.usageCount += 1;
  if (workflow.consensusReport?.achieved) stats.successCount += 1;
  stats.lastUsedAt = new Date().toISOString();
  template.stats = stats;
}

/**
 * Promote a completed (possibly user-refined) workflow into a new template
 * version. The old version stays; the new one links back via parentVersionId.
 */
export function promoteWorkflowToTemplate(
  workflow: Workflow,
  overrides: { title?: string; description?: string } = {}
): WorkflowTemplate {
  const parent = workflow.templateId ? state.templates.find((t) => t.id === workflow.templateId) : undefined;

  const newTemplate: WorkflowTemplate = {
    id: `tpl-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    title: overrides.title || `${workflow.title} (v${(parent?.version ?? 1) + 1})`,
    category: parent?.category ?? 'custom',
    description: overrides.description || parent?.description || `Refined from workflow "${workflow.title}"`,
    detailedOverview:
      parent?.detailedOverview ||
      `Promoted from a live workflow run. Consensus: ${workflow.consensusReport?.finalScore ?? 'n/a'}% (${workflow.consensusReport?.status ?? 'unknown'}).`,
    protocol: workflow.protocol,
    defaultRounds: workflow.maxRounds,
    consensusThreshold: workflow.consensusThreshold,
    agents: workflow.agents.map((a) => ({ ...a })),
    nodes: parent?.nodes ?? [],
    edges: parent?.edges ?? [],
    exampleFlow: parent?.exampleFlow ?? { title: '', sampleScenario: '', sampleSteps: [] },
    tags: [...new Set([...(parent?.tags ?? []), 'promoted-from-run'])],
    createdAt: new Date().toISOString(),
    isBuiltIn: false,
    version: (parent?.version ?? 1) + 1,
    parentVersionId: parent?.id,
    humanInLoop: parent?.humanInLoop === true,
    maxClarifications: parent?.maxClarifications ?? 2,
    serviceContract: parent?.serviceContract,
    stats: { usageCount: 0, successCount: 0, avgConsensusScore: 0, avgRounds: 0 },
  };

  state.templates.push(newTemplate);
  return newTemplate;
}
