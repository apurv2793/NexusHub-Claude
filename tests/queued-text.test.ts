import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HOLD_MS, recoverTickets, sweepTickets, type PlannerFile } from '../server/services/planner.ts';

// Owner, 29 Nov ("fix queued-text storage"): a queued call's text lives only in its ticket, only as long as needed.
const NOW = Date.parse('2026-12-01T12:00:00Z'), ago = (ms: number) => new Date(NOW - ms).toISOString(), H = 3600_000;
const file = (t: Record<string, unknown>, x: Partial<PlannerFile> = {}) => ({ days: {}, log: [],
  jobs: [{ id: 'j1', name: 'ticket', kind: 'recipe', recipe: { recipeId: 'r', question: 'SECRET-Q' }, provider: 'p', model: null, pattern: null, approved: true, after: null, neededBy: null, runs: [], createdAt: ago(H), ticket: 't1' }],
  tickets: { t1: { id: 't1', service: 's', deployment: 's', caller: 'c', product: 'cineforge', recipeId: 'r', title: 'R', system: 'SECRET-S', prompt: 'SECRET-Q', createdAt: ago(H), status: 'waiting', jobId: 'j1', ...t } }, ...x }) as unknown as PlannerFile;

test('waiting: the question stays in the ticket only, the job has no copy', () => {
  const p = file({}); sweepTickets(p, NOW);
  assert.deepEqual([p.tickets!.t1.prompt, p.jobs[0].recipe!.question], ['SECRET-Q', '']);
  assert.equal(sweepTickets(p, NOW), false, 'nothing to do the second time (no write every 30 s)');
});
test('answered: the question goes at once; the answer is held 24 h, then goes; day records keep no copy', () => {
  const p = file({ status: 'done', text: 'SECRET-A', finishedAt: ago(HOLD_MS - 1000) }, { days: { '1': { approved: [], approvedAt: null, snapshot: null, runs: { j1: { start: 0, slotEnd: 1, end: 1, result: 'SECRET-A' } } } } });
  sweepTickets(p, NOW);
  assert.equal(JSON.stringify(p).includes('SECRET-Q') || JSON.stringify(p).includes('SECRET-S'), false);
  assert.equal(JSON.stringify(p).split('SECRET-A').length - 1, 1);
  sweepTickets(p, NOW + 2000);
  assert.equal(JSON.stringify(p).includes('SECRET'), false);
});
test('a ticket nobody answered in 7 days fails and its text and job go; a job without its ticket goes too', () => {
  const p = file({ createdAt: ago(7 * 24 * H) }); sweepTickets(p, NOW);
  assert.deepEqual([p.tickets!.t1.status, p.jobs.length, JSON.stringify(p).includes('SECRET')], ['failed', 0, false]);
  const orphan = file({}); orphan.tickets = {}; sweepTickets(orphan, NOW);
  assert.equal(JSON.stringify(orphan).includes('SECRET'), false);
});
test('restart: a ticket being answered is queued again, not left stuck with its question', () => {
  const p = file({ status: 'running', startedAt: ago(H) }, { days: { '1': { approved: [], approvedAt: null, snapshot: null, runs: { j1: { start: 0, slotEnd: 1 } } } } });
  assert.equal(recoverTickets(p), true);
  assert.deepEqual([p.tickets!.t1.status, p.days['1'].runs], ['waiting', {}]);
});
test('a planner recipe job of your own keeps its question and result', () => {
  const p = file({}); delete p.jobs[0].ticket; p.tickets = {}; p.days = { '1': { approved: [], approvedAt: null, snapshot: null, runs: { j1: { start: 0, slotEnd: 1, end: 1, result: 'MINE' } } } };
  sweepTickets(p, NOW);
  assert.deepEqual([p.jobs[0].recipe!.question, p.days['1'].runs.j1.result], ['SECRET-Q', 'MINE']);
  p.jobs = []; sweepTickets(p, NOW);
  assert.equal(p.days['1'].runs.j1.result, 'MINE', 'kept even after you remove the job');
});
