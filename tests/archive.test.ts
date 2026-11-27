import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { call, testServer } from './helpers.ts';
import { archiveSkip, offerDue } from '../shared/archive.ts';
import { lessonLine } from '../shared/memory.ts';
import { packFiles, unpackFiles } from '../server/services/archive.ts';

// Phase 7b (PJ-4, owner 25–26 Nov): runs untouched for 180 days are offered (at most weekly, with Confirm) for packing
// with maximum compression. ★ runs and runs behind a lesson are skipped; archived runs stay in history and in recipe
// stats, and open back to identical files.
const DAY = 86_400_000, NOW = Date.parse('2026-11-27T00:00:00.000Z');
const ans = (extra: Record<string, unknown> = {}) => ({ seat: 's1', role: 'AI', round: 1, key: 'local:ollama-macbook/stub-model', label: 'Stub', kind: 'local', state: 'done', prompt: 'P', text: 'An answer. '.repeat(200), by: 'model', ms: 10, machine: null, error: null, kept: false, ...extra });
const chat = (id: string, daysOld: number, extra: Record<string, unknown> = {}, a: Record<string, unknown> = {}, rating: number | null = null) => {
  const at = new Date(NOW - daysOld * DAY).toISOString();
  return { id, title: `Chat ${id}`, mode: 'single', slots: [{ role: 'AI', key: 'local:ollama-macbook/stub-model', label: 'Stub', kind: 'local' }], rounds: 1, judge: null, projectId: 'p1', movedAt: null, createdAt: at, updatedAt: at,
    entries: [{ q: `Question of ${id}?`, at, answers: [ans(a)], rating }], ...extra };
};

test('which runs are skipped; the offer is at most weekly', () => {
  const old = chat('a', 200), src = new Set(['c']);
  assert.equal(archiveSkip(old, src, 180, NOW), null);
  assert.equal(archiveSkip(chat('n', 10), src, 180, NOW), 'new');
  assert.equal(archiveSkip(chat('b', 200, {}, { kept: true }), src, 180, NOW), 'star');
  assert.equal(archiveSkip(chat('r', 200, {}, {}, 4), src, 180, NOW), 'star', 'rated ★4 or more');
  assert.equal(archiveSkip(chat('c', 200), src, 180, NOW), 'lesson');
  assert.equal(archiveSkip(chat('w', 200, {}, { state: 'paste' }), src, 180, NOW), 'busy');
  assert.equal(archiveSkip(chat('o', 200, { reopenedAt: new Date(NOW - DAY).toISOString() }), src, 180, NOW), 'new', 'opened again: the clock restarts');
  assert.equal(offerDue(null, NOW), true);
  assert.equal(offerDue(new Date(NOW - 3 * DAY).toISOString(), NOW), false);
  assert.equal(offerDue(new Date(NOW - 7 * DAY).toISOString(), NOW), true);
});

test('pack → unpack gives identical files (text and binary, with their times)', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-pack-')), src = path.join(d, 'a'), out = path.join(d, 'b');
  fs.mkdirSync(path.join(src, 'seats', 's1'), { recursive: true });
  fs.writeFileSync(path.join(src, 'run.json'), '{"x":1}\n');
  fs.writeFileSync(path.join(src, 'seats', 's1', 'q1.answer.md'), 'ünïcødé text\n'.repeat(500));
  fs.writeFileSync(path.join(src, 'blob.bin'), Buffer.from([0, 255, 128, 10, 0xc3]));
  fs.utimesSync(path.join(src, 'run.json'), new Date('2026-01-01'), new Date('2026-01-01'));
  const packed = packFiles(src, { chat: { id: 'z' } });
  const back = unpackFiles(packed);
  assert.deepEqual(back.meta, { chat: { id: 'z' } });
  back.write(out);
  for (const f of ['run.json', 'seats/s1/q1.answer.md', 'blob.bin']) {
    assert.ok(fs.readFileSync(path.join(src, f)).equals(fs.readFileSync(path.join(out, f))), f);
    assert.ok(Math.abs(fs.statSync(path.join(src, f)).mtimeMs - fs.statSync(path.join(out, f)).mtimeMs) < 1, `${f} time (to the millisecond)`);
  }
  assert.ok(packed.length < 1000, `packed small (${packed.length} B)`);
});

// ---- server (no AI involved)
const srv = testServer(3919);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-archive-'));
const runs = path.join(dir, 'runs'), arch = path.join(dir, 'archive'), mem = path.join(dir, 'memory'), trash = path.join(dir, 'trash');
const files = (d: string): Record<string, string> => Object.fromEntries((fs.readdirSync(d, { recursive: true }) as string[]).filter((f) => fs.statSync(path.join(d, f)).isFile()).map((f) => [f, fs.readFileSync(path.join(d, f), 'utf8')]));
before(async () => {
  const at = new Date(NOW - 300 * DAY).toISOString();
  const recipe = { id: 'rc1', title: 'Recipe one', label: 'v1', body: { stages: [] } };
  fs.writeFileSync(path.join(dir, 'workspace.json'), JSON.stringify({ undo: null,
    projects: [{ id: 'p1', name: 'Old work', goal: 'g', done: '', deadline: '', team: [], runType: 'single', machines: [], toolbelt: 'all', folder: '', rules: [], product: null, movedAt: null, createdAt: at, updatedAt: at }],
    chats: [chat('a', 300), chat('b', 300, {}, { kept: true }), chat('c', 300), chat('n', 1), chat('e', 300, { recipe }, {}, 3)] }));
  fs.mkdirSync(path.join(mem, 'models'), { recursive: true });
  fs.writeFileSync(path.join(mem, 'models', 'stub-model.md'), `${lessonLine({ id: 'l1', text: 'Stub is short.', about: { kind: 'model', key: 'stub-model', label: 'Stub' }, at, src: 'c/q01', fp: null, on: false })}\n`);
  await srv.start({ NEXUSHUB_RUNS_DIR: runs, NEXUSHUB_ARCHIVE_DIR: arch, NEXUSHUB_WORKSPACE_FILE: path.join(dir, 'workspace.json'), NEXUSHUB_MEMORY_DIR: mem, NEXUSHUB_TRASH_DIR: trash });
});
after(() => srv.stop());

test('offer → Confirm archives; history, stats and Open bring it back identical', async () => {
  const offer = (await call(srv.base, 'GET', '/api/v1/archive/offer')).body;
  assert.equal(offer.days, 180);
  assert.equal(offer.due, true);
  assert.deepEqual(offer.ready.map((r: any) => r.chatId).sort(), ['a', 'e']);
  assert.deepEqual(offer.skipped, { star: 1, lesson: 1, busy: 0 });

  const before = files(path.join(runs, 'a'));
  assert.ok(Object.keys(before).length > 3);
  const r = await call(srv.base, 'POST', '/api/v1/archive', { chatIds: ['a', 'b'] });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.archived.map((x: any) => x.chatId), ['a']);
  assert.match(r.body.refused[0].error, /★/, 'a ★ run is never archived, even when asked');
  assert.ok(r.body.archived[0].bytesAfter < r.body.archived[0].bytesBefore / 3, 'measured saving');
  assert.equal(fs.existsSync(path.join(runs, 'a')), false, 'run folder packed away');
  assert.ok(fs.existsSync(path.join(arch, 'Old_work', 'a.nxrun.br')));
  assert.equal((await call(srv.base, 'GET', '/api/v1/workspace/chats/a')).status, 404);
  assert.equal((await call(srv.base, 'GET', '/api/v1/archive/offer')).body.due, false, 'asked this week: no new offer');

  await call(srv.base, 'POST', '/api/v1/archive', { chatIds: ['e'] });
  const track = (await call(srv.base, 'GET', '/api/v1/workspace/recipes/rc1/track')).body.runs;
  assert.deepEqual(track.map((x: any) => [x.chatId, x.rating, x.version]), [['e', 3, 'v1']], 'archived runs still count in the recipe stats');

  const list = (await call(srv.base, 'GET', '/api/v1/archive')).body;
  assert.deepEqual(list.items.map((x: any) => x.chatId).sort(), ['a', 'e']);
  const a = list.items.find((x: any) => x.chatId === 'a');
  assert.equal(a.project, 'Old work');
  assert.equal(a.rows[0].q, 'Question of a?', 'the summary line outside the archive');
  assert.ok(list.bytesAfter < list.bytesBefore);

  const o = await call(srv.base, 'POST', '/api/v1/archive/a/open');
  assert.equal(o.status, 200);
  assert.equal((await call(srv.base, 'GET', '/api/v1/workspace/chats/a')).status, 200);
  assert.deepEqual(files(path.join(runs, 'a')), before, 'identical files');
  assert.equal(fs.existsSync(path.join(arch, 'Old_work', 'a.nxrun.br')), false);
  assert.ok(fs.readdirSync(trash).some((f) => f.startsWith('archive-a-')), 'the archive file goes to the Trash, never erased');
  assert.deepEqual((await call(srv.base, 'GET', '/api/v1/archive')).body.items.map((x: any) => x.chatId), ['e']);
  assert.equal((await call(srv.base, 'GET', '/api/v1/archive/offer')).body.ready.some((x: any) => x.chatId === 'a'), false, 'just opened: not offered again');
  assert.equal((await call(srv.base, 'POST', '/api/v1/archive/a/open')).status, 404);
});

test('Not now waits a week', async () => {
  const later = await call(srv.base, 'POST', '/api/v1/archive/offer/later');
  assert.equal(later.status, 200);
  assert.equal((await call(srv.base, 'GET', '/api/v1/archive/offer')).body.due, false);
});
