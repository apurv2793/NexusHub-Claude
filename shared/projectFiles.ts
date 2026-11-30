// Project extras step 1 (owner-approved design 30 Nov, §3, 4, 8): a project's files. One copy of the rules for the
// screen, the server and the tests.
export const FILES_MAX = 20;
export const FILE_MAX_BYTES = 10_000_000;
export const ATTACH_MAX = 12_000;
export const LIST_MAX = 1500;
export const SUMMARY_MAX = 300;
export const STARTING = 'starting files';
export const ANSWERS = 'answers';

/** One file attached to a question: exactly the text the owner was shown (`part` = less than the whole file). */
export interface AttachedFile { path: string; text: string; part?: boolean }
export type SummaryState = 'none' | 'draft' | 'kept' | 'changed' | 'binned';
export interface FileRow { name: string; path: string; dir: boolean; bytes: number; locked: string | null; readable: boolean; summary?: { state: SummaryState; text: string; by: string; sha: string; read?: string } }

/** Names that mean keys or passwords. Hidden files never come into a project. */
export const keyName = (rel: string) => rel.split(/[\\/]/).some((s) => /^\.(ssh|aws|gnupg)$/i.test(s) || /^\.env/i.test(s) || /\.(pem|key|p12|pfx|ppk|kdbx|keychain(-db)?)$/i.test(s) || /^id_/i.test(s) || /^credentials/i.test(s));
/** Text that holds a key: a private key block, or a line that reads as a token or a password. What matched is never shown. */
const SECRETS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY/,
  /\b(sk|rk)[-_](?=[\w-]*\d)[\w-]{20,}/, /\b(ghp|gho|ghs|ghu)_\w{30,}/, /\bgithub_pat_\w{30,}/, /\bglpat-[\w-]{18,}/, /\bxox[abprs]-[\w-]{10,}/, /\b(AKIA|ASIA)[0-9A-Z]{16}\b/, /\bAIza[\w-]{30,}/, /\bhf_[A-Za-z]{30,}/, /\bnpm_\w{30,}/, /\bnx_live_[\w-]{20,}/, /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\./,
  /(api[_-]?key|access[_-]?key|secret|token)["']?\s*[:=]\s*["']?(?=[\w\-/+=]*\d)(?=[\w\-/+=]*[A-Za-z])[\w\-/+=]{16,}["']?\s*(,|;|$)/im,
  /passw(or)?d["']?\s*[:=]\s*["']?(?=\S*\d)(?=\S*[A-Za-z])[^\s"'(),;]{8,}["']?\s*(,|;|$)/im,
];
export const holdsKey = (text: string) => SECRETS.some((r) => r.test(text));

const WORD = /\.docx?$/i;
const TEXT = /\.(txt|md|markdown|csv|tsv|json|jsonl|ya?ml|html?|xml|[cm]?[jt]sx?|py|rb|go|rs|java|kt|swift|c|h|cc|cpp|hpp|cs|php|sql|sh|zsh|bash|css|scss|toml|ini|lua|r|gd|shader|vue|svelte|srt|vtt)$/i;
export const isWord = (name: string) => WORD.test(name);
export const readable = (name: string) => TEXT.test(name) || WORD.test(name);

const tidy = (s: string) => s.replace(/<<<|>>>/g, '').replace(/\s+/g, ' ').trim();
/** What every thread gets: the names, with the summaries the owner kept. Past the limit, names only; `short` says so. */
export function fileList(files: Array<{ name: string; summary?: string }>, max = LIST_MAX): { text: string; nameOnly: number; left: number } {
  if (!files.length) return { text: '', nameOnly: 0, left: 0 };
  const head = 'Files in this project (you can\'t open them; the owner attaches one when it is needed):\n<<<', tail = '>>>\n';
  const name = (f: { name: string }) => `- ${tidy(f.name)}`, more = (n: number) => (n ? `\n- and ${n} more` : '');
  const lines: string[] = [];
  let size = head.length + tail.length + 18, nameOnly = 0;
  for (const f of files) { const l = name(f); if (size + l.length + 1 > max) break; lines.push(l); size += l.length + 1; }
  const left = files.length - lines.length;
  files.slice(0, lines.length).forEach((f, i) => {
    const s = f.summary ? `: ${tidy(f.summary)}` : '';
    if (s && size + s.length > max) nameOnly++;
    else { lines[i] += s; size += s.length; }
  });
  return { text: `${head}${lines.join('\n')}${more(left)}${tail}`, nameOnly, left };
}
/** Attached files in a prompt: quoted as material, whole (a file can't close its own quote). */
export const attachBlock = (files: AttachedFile[] | undefined) => (files ?? []).map((f) => `\nAttached file "${tidy(f.path)}"${f.part ? ' (part of it)' : ''}:\n<<<${f.text.replace(/<<<|>>>/g, '')}>>>`).join('');
export const attachSize = (files: Array<{ text: string }>) => files.reduce((n, f) => n + f.text.length, 0);
/** A file name from a question, for an answer saved to the folder. */
export function answerNameOf(q: string): string {
  const s = q.normalize('NFC').replace(/[^\p{L}\p{N} _-]+/gu, ' ').replace(/\s+/g, ' ').trim();
  return `${(s.length <= 60 ? s : s.slice(0, 61).replace(/ \S*$/, '').slice(0, 60)) || 'answer'}.md`; // cut at a word
}
