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
