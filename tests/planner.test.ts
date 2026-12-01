import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clock, dayStart, hm, mayStart, planDay, sizeOf, uaeDay, validPattern, type PlanJob } from '../shared/planner.ts';

// Product extras step 3 (design §3): the execution planner's rules. Times are UAE.
const DAY = uaeDay(Date.parse('2026-11-30T06:00:00Z')); // Mon 30 Nov (UAE)
const run = (min: number, ok = true) => ({ at: '2026-11-29T00:00:00Z', ms: min * 60_000, ok });
const job = (id: string, x: Partial<PlanJob> = {}): PlanJob => ({ id, name: id, kind: 'exam', provider: 'ollama-419c', model: 'qwen3.8:27b', pattern: null, approved: false, after: null, neededBy: null, runs: [], createdAt: '2026-11-29T00:00:00Z', ...x });
const QUIET = (p: string): Array<[number, number]> => (p === 'ollama-419c' ? [[hm(DAY, '04:30'), hm(DAY, '07:45')], [hm(DAY, '18:10'), hm(DAY, '18:45')]] : []);
const before = dayStart(DAY) - 3600_000; // planning the evening before

test('sizes: learning for 3 good runs (30 min), then slowest +25%, or +50% when times vary', () => {
  assert.deepEqual(sizeOf({ runs: [run(10), run(12)] }).learning, true);
  assert.match(sizeOf({ runs: [run(10), run(50, false)] }).from, /2 of 3 runs left/);
  const s = sizeOf({ runs: [run(40), run(42), run(44)] });
  assert.equal(s.learning, false);
  assert.equal(s.ms, Math.round(44 * 60_000 * 1.25));
  assert.match(s.from, /3 runs · slowest 44 min \+25%/);
  assert.equal(sizeOf({ runs: [run(20), run(25), run(40)] }).ms, 40 * 60_000 * 1.5, 'slowest > 1.5× fastest: +50%');
});

test('a daily pattern sits at its time; quiet hours push it later', () => {
  const a = job('exam', { pattern: { every: 'day', at: '00:30' }, approved: true, runs: [run(40), run(40), run(40)] });
  const b = job('morning', { pattern: { every: 'day', at: '05:00' }, approved: true, runs: [run(20), run(20), run(20)] });
  const { slots } = planDay([a, b], DAY, QUIET, before);
  assert.equal(clock(slots[0].start), '00:30');
  assert.equal(slots[0].status, 'pattern');
  assert.equal(clock(slots[1].start), '07:45', 'not inside quiet hours 04:30–07:45');
});

test('weekly patterns only on their day; once-jobs until they ran', () => {
  const sun = job('sun', { pattern: { every: 'week', at: '19:00', weekday: 0 } });
  const mon = job('mon', { pattern: { every: 'week', at: '19:00', weekday: 1 } });
  const once = job('once'), ran = job('ran', { runs: [run(5)] });
  const ids = planDay([sun, mon, once, ran], DAY, QUIET, before).slots.map((s) => s.jobId);
  assert.deepEqual(ids.sort(), ['mon', 'once']);
});

test('chains run after their job; same model jobs sit together; new jobs and learning are marked', () => {
  const train = job('train', { pattern: { every: 'day', at: '19:00' }, approved: true, runs: [run(60), run(60), run(60)], model: 'laya' });
  const exam = job('exam', { pattern: { every: 'day', at: '19:00' }, after: 'train', runs: [run(30), run(30), run(30)], model: 'laya' });
  const { slots } = planDay([exam, train], DAY, QUIET, before);
  const t = slots.find((s) => s.jobId === 'train')!, e = slots.find((s) => s.jobId === 'exam')!;
  assert.equal(e.start, t.end, 'straight after, same model loaded');
  assert.equal(e.status, 'new', 'not approved yet');
  const learn = planDay([job('fresh')], DAY, QUIET, before).slots[0];
  assert.equal(learn.status, 'learning');
  assert.equal(learn.end - learn.start, 30 * 60_000);
});

test('needed-by is flagged when missed; a chain whose job is not planned waits', () => {
  const big = job('big', { pattern: { every: 'day', at: '08:00' }, runs: [run(120), run(120), run(120)], neededBy: '09:00' });
  assert.match(planDay([big], DAY, QUIET, before).slots[0].note ?? '', /misses its needed-by 09:00/);
  const orphan = job('orphan', { after: 'missing' });
  assert.match(planDay([orphan], DAY, QUIET, before).unplaced[0].why, /waits for/);
});

test('overrun: a running job that went long pushes the rest later (fixed slots stay)', () => {
  const a = job('a', { pattern: { every: 'day', at: '08:00' }, approved: true, runs: [run(60), run(60), run(60)] });
  const b = job('b', { pattern: { every: 'day', at: '09:30' }, approved: true, runs: [run(30), run(30), run(30)] });
  const running = { jobId: 'a', provider: 'ollama-419c', start: hm(DAY, '08:00'), end: hm(DAY, '10:00'), status: 'pattern' as const, note: null };
  const { slots } = planDay([a, b], DAY, QUIET, hm(DAY, '09:40'), [running]);
  assert.equal(clock(slots.find((s) => s.jobId === 'b')!.start), '10:00');
});

test('what may start: approved patterns by themselves; new ones after your OK; chains after a good run', () => {
  const s = { jobId: 'j', provider: 'p', start: 0, end: 1, status: 'pattern' as const, note: null };
  assert.equal(mayStart(s, job('j', { pattern: { every: 'day', at: '00:00' }, approved: true }), [], () => true, 5).ok, true);
  assert.match(mayStart({ ...s, status: 'new' }, job('j', { pattern: { every: 'day', at: '00:00' } }), [], () => true, 5).why ?? '', /your OK/);
  assert.equal(mayStart({ ...s, status: 'new' }, job('j'), ['j'], () => true, 5).ok, true);
  assert.match(mayStart(s, job('j', { pattern: { every: 'day', at: '00:00' }, approved: true, after: 'x' }), [], () => false, 5).why ?? '', /job before it/);
  assert.equal(validPattern({ every: 'week', at: '19:00', weekday: 7 }), false);
  assert.equal(validPattern({ every: 'day', at: '9:00' }), false);
});
