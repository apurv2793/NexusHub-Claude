import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { holdsKey } from '../../shared/projectFiles.ts';
import { rootOf } from './projectFiles.ts';

// Chat redesign phase 2 (owner, 5 Dec, spec §4.1 item 5): what a turn may see besides the question. code = CodeGraph
// (the relevant code and how it connects), map = graphify (a plain explanation of a part of the project). Read-only:
// nothing in the project folder is written except CodeGraph's own index. Lines that look like keys never reach in.md.
const run = promisify(execFile);
const CAP = 24_000, TIMEOUT = 20_000;
export class KnowledgeError extends Error { constructor(msg: string, public status = 400) { super(msg); } }
export type Sees = { project: string; code?: string; map?: string };
export type Extra = { title: string; text: string };
const bin = (name: 'CODEGRAPH' | 'GRAPHIFY', dflt: string) => process.env[`NEXUSHUB_${name}_BIN`] || dflt;

/** A query is plain words: no leading dash (it would read as an option), no control characters. */
export function checkQuery(q: unknown, what: string): string {
  if (typeof q !== 'string' || !q.trim() || q.length > 300 || /^\s*-/.test(q) || /[\x00-\x1f\x7f]/.test(q)) throw new KnowledgeError(`The ${what} question is 1–300 characters of plain words (not starting with a dash).`);
  return q.trim();
}
/** Colour codes off, key-like lines removed, capped. */
export function clean(out: string): string {
  const lines = out.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').split('\n').map((l) => (holdsKey(l) ? '[line removed: it looked like a key]' : l));
  const t = lines.join('\n').trim();
  return t.length > CAP ? `${t.slice(0, CAP)}\n\n[cut at ${CAP.toLocaleString('en')} characters]` : t;
}

export async function knowledgeFor(project: { folder: string } | undefined, sees: Sees): Promise<Extra[]> {
  if (!project) throw new KnowledgeError('No such project.', 404);
  const r = rootOf(project);
  if (typeof r === 'string') throw new KnowledgeError(r);
  const extras: Extra[] = [];
  if (sees.code !== undefined) {
    const q = checkQuery(sees.code, 'code');
    if (!fs.existsSync(path.join(r.root, '.codegraph'))) extras.push({ title: 'Code (CodeGraph)', text: "This project's code is not indexed yet, so no code is shown (run codegraph init in its folder)." });
    else {
      await run(bin('CODEGRAPH', 'codegraph'), ['sync', r.root], { timeout: TIMEOUT }).catch(() => undefined); // stale index still answers
      try {
        const { stdout } = await run(bin('CODEGRAPH', 'codegraph'), ['explore', '-p', r.root, '--max-files', '6', q], { timeout: TIMEOUT, maxBuffer: 8_000_000 });
        extras.push({ title: `Code (CodeGraph) for: ${q}`, text: clean(stdout) });
      } catch (e) { throw new KnowledgeError(`CodeGraph did not answer: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`, 502); }
    }
  }
  if (sees.map !== undefined) {
    const q = checkQuery(sees.map, 'project map');
    const graph = path.join(r.root, 'graphify-out', 'graph.json');
    if (!fs.existsSync(graph)) extras.push({ title: 'Project map (graphify)', text: 'This project has no map yet, so none is shown (run /graphify in its folder).' });
    else {
      const built = fs.statSync(graph).mtime.toISOString().slice(0, 10);
      try {
        const { stdout } = await run(bin('GRAPHIFY', 'graphify'), ['explain', q, '--graph', graph], { timeout: TIMEOUT, maxBuffer: 8_000_000 });
        extras.push({ title: `Project map (graphify, built ${built}) for: ${q}`, text: clean(stdout) });
      } catch (e) { throw new KnowledgeError(`graphify did not answer: ${e instanceof Error ? e.message.split('\n')[0] : String(e)}`, 502); }
    }
  }
  return extras;
}
