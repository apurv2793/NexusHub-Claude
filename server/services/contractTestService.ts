import type { ContractTestResult, PublishedApi } from '../../src/types/index.ts';
import { state } from '../state.ts';
import { dispatchApiRequest } from './apiGateway.ts';
import { extractJson, kimiChat } from './advisorService.ts';

// ---------------------------------------------------------------
// Contract test rig: runs the advisor's accepted adversarial test
// cases against a published API as DRY-RUN dispatches through the
// real gateway + engine, then asks Kimi to judge each case's
// passCriteria against the actual consensus report. Results persist
// on the API record (api.contractTests, newest first, capped).
// ---------------------------------------------------------------

const MAX_RESULTS_KEPT = 25;

interface TestCase {
  title: string;
  taskDescription: string;
  passCriteria: string;
}

/** Accepted test cases generated for this API's backing workflow/template. */
export function findAcceptedTestCases(api: PublishedApi): TestCase[] {
  const cases: TestCase[] = [];
  for (const session of state.advisorSessions) {
    if (session.kind !== 'testgen' || session.status !== 'completed') continue;
    if (session.subjectId !== api.workflowTemplateId && session.subjectId !== api.id) continue;
    for (const sug of session.suggestions) {
      if (sug.status !== 'accepted' || sug.action.type !== 'test_cases') continue;
      for (const c of sug.action.cases || []) {
        if (c?.title && c?.taskDescription) {
          cases.push({
            title: String(c.title),
            taskDescription: String(c.taskDescription),
            passCriteria: String(c.passCriteria || 'Workflow completes with a coherent consensus report'),
          });
        }
      }
    }
  }
  return cases;
}

async function judgeCase(
  test: TestCase,
  report: Record<string, any>,
): Promise<{ passed: boolean; rationale: string }> {
  try {
    const raw = await kimiChat(
      'You are a strict contract-test judge. Decide whether the PASS CRITERIA is satisfied by the workflow\'s actual consensus report. Answer ONLY JSON: { "passed": boolean, "rationale": string (one sentence, cite the numbers you relied on) }',
      `TEST: ${test.title}\nPASS CRITERIA: ${test.passCriteria}\n\nACTUAL CONSENSUS REPORT:\n${JSON.stringify(report, null, 2).slice(0, 4000)}`,
    );
    const parsed = extractJson(raw);
    return { passed: parsed.passed === true, rationale: String(parsed.rationale || '') };
  } catch (err) {
    return {
      passed: false,
      rationale: `Judge unavailable (${err instanceof Error ? err.message : 'unknown'}); recorded as failed rather than guessed.`,
    };
  }
}

/**
 * Run all accepted contract tests for an API. Synchronous from the caller's
 * perspective: resolves when every case has run and been judged.
 */
export async function runContractTests(apiId: string): Promise<{
  api: PublishedApi;
  results: ContractTestResult[];
  casesFound: number;
}> {
  const api = state.publishedApis.find((a) => a.id === apiId);
  if (!api) throw new Error('Published API not found');
  const cases = findAcceptedTestCases(api);
  const results: ContractTestResult[] = [];

  for (const test of cases) {
    const startedAt = Date.now();
    const result: ContractTestResult = {
      id: `ct-${startedAt}-${Math.random().toString(36).substring(2, 6)}`,
      title: test.title,
      taskDescription: test.taskDescription,
      passCriteria: test.passCriteria,
      ranAt: new Date().toISOString(),
      status: 'error',
    };
    try {
      const { request, done } = dispatchApiRequest(api, {
        taskTitle: `[contract-test] ${test.title}`,
        customParameters: { task: test.taskDescription, contractTest: true },
        dryRun: true, // contract rig never burns real inference
        callerIp: 'contract-test-rig',
      });
      result.requestId = request.id;
      const finished = await done;
      result.durationMs = Date.now() - startedAt;

      if (finished.status !== 'completed' || !finished.resultPayload) {
        result.status = 'error';
        result.error = finished.error || 'Dry-run did not complete';
      } else {
        result.consensusScore = finished.consensusScore;
        const verdict = await judgeCase(test, {
          finalScore: finished.consensusScore,
          status: finished.resultPayload.status,
          verdictSummary: finished.resultSummary,
          keyAgreements: finished.resultPayload.keyAgreements,
          unresolvedDissents: finished.resultPayload.unresolvedDissents,
        });
        result.status = verdict.passed ? 'passed' : 'failed';
        result.judgeRationale = verdict.rationale;
      }
    } catch (err) {
      result.status = 'error';
      result.error = err instanceof Error ? err.message : 'Dispatch failed';
    }
    results.push(result);
  }

  if (results.length > 0) {
    api.contractTests = [...results, ...(api.contractTests || [])].slice(0, MAX_RESULTS_KEPT);
  }
  return { api, results, casesFound: cases.length };
}
