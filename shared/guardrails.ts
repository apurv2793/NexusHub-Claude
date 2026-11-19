// The one guardrails list (owner, 19 Nov 2026). Settings › Guardrails shows it; tests/guardrails.test.ts fails if an
// entry's enforcing file or test is missing. Adding or weakening a rule: only on the owner's word, through a PR.
// ponytail: owner rules not yet enforced in NexusHub code (deletes to Trash, downloads ask per model, 419c quiet hours
// for NexusHub's own jobs, no remote installs) join this list in the plan that adds their check and test.
export interface Guardrail { id: string; words: string; enforcedIn: string; provenBy: string }

export const GUARDRAILS: Guardrail[] = [
  { id: 'yuga-untouched', words: 'YUGA models are never used for anything else, and its night window is left alone', enforcedIn: 'server/modelRegistry.ts', provenBy: 'tests/registry.test.ts' },
  { id: 'keys-never-shown', words: 'Keys stay in files and are never returned by any screen or endpoint', enforcedIn: 'server/services/providerService.ts', provenBy: 'tests/security.test.ts' },
  { id: 'cloud-kept-out', words: 'Manifold never reaches a cloud model; cloud trials stay locked to their jobs, under a daily cap', enforcedIn: 'server/cloudSpend.ts', provenBy: 'tests/alibaba-trial.test.ts' },
  { id: 'kimi-off', words: 'Kimi is off: every "brain" job runs on a local model', enforcedIn: 'server/services/brain.ts', provenBy: 'tests/local-only.test.ts' },
  { id: 'measured-only', words: 'Only measured numbers are shown; anything unmeasured reads "—"', enforcedIn: 'server/services/liveMetrics.ts', provenBy: 'tests/live-metrics.test.ts' },
  { id: 'sit-no-fleet-change', words: 'The SIT test copy never changes what a machine has loaded', enforcedIn: 'server/sit.ts', provenBy: 'tests/sit.test.ts' },
];
