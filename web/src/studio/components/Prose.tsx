import type { ReactNode } from 'react';

// Minimal, safe markdown for model output: headings, bold/italic/code,
// bullet & numbered lists, rules, paragraphs. Renders React elements only
// (no HTML injection).
// ponytail: tables and nested lists render as plain text — swap in
// react-markdown if models start leaning on them.

function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*\s][^*]*\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let k = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith('**') || t.startsWith('__')) out.push(<strong key={k++}>{t.slice(2, -2)}</strong>);
    else if (t.startsWith('`')) out.push(<code key={k++} className="rounded bg-muted px-1 font-mono text-[0.9em]">{t.slice(1, -1)}</code>);
    else out.push(<em key={k++}>{t.slice(1, -1)}</em>);
    last = m.index + t.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function Prose({ text, className = '' }: { text: string; className?: string }) {
  const lines = text.replace(/\r/g, '').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  let k = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) { i++; continue; }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) { blocks.push(<hr key={k++} className="my-3 border-border" />); i++; continue; }
    const h = trimmed.match(/^#{1,6}\s+(.*)$/);
    if (h) { blocks.push(<h4 key={k++} className="mt-3 font-semibold">{inline(h[1].replace(/\*\*/g, ''))}</h4>); i++; continue; }
    if (/^([-*•])\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*•])\s+/.test(lines[i])) items.push(lines[i++].trim().replace(/^([-*•])\s+/, ''));
      blocks.push(<ul key={k++} className="list-disc space-y-1 pl-5">{items.map((it, n) => <li key={n}>{inline(it)}</li>)}</ul>);
      continue;
    }
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) items.push(lines[i++].trim().replace(/^\d+[.)]\s+/, ''));
      blocks.push(<ol key={k++} className="list-decimal space-y-1 pl-5">{items.map((it, n) => <li key={n}>{inline(it)}</li>)}</ol>);
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|[-*•]\s|\d+[.)]\s|-{3,}$)/.test(lines[i].trim())) para.push(lines[i++].trim());
    blocks.push(<p key={k++}>{para.flatMap((p, n) => (n ? [<br key={`b${n}`} />, ...inline(p)] : inline(p)))}</p>);
  }
  return <div className={`space-y-2 leading-relaxed ${className}`}>{blocks}</div>;
}

/** Separate an agent's QUESTIONS_FOR_OPERATOR block from the body of its turn. */
export function splitQuestions(content: string): { body: string; questions: string[] } {
  const m = content.match(/\**\s*QUESTIONS_FOR_OPERATOR\s*:?\s*\**:?/i);
  if (!m || m.index === undefined) return { body: content, questions: [] };
  const questions = content
    .slice(m.index + m[0].length)
    .split('\n')
    .map((l) => l.replace(/^\s*[-*•]\s*/, '').trim())
    .filter((l) => l.length > 8);
  return { body: content.slice(0, m.index).trim(), questions };
}
