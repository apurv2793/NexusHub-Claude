// Project extras step 4 (owner-approved design 30 Nov, §8, X4): the project's open terminals, gathered for the 📁 pane.
// Each is a chat's own Qwen, Antigravity or Kimi terminal in NexusHub's run folders. Pure: server, pages, tests.
export interface TermRow { id: string; tool: string; name: string; who: string; chatId: string; chat: string; startedAt: string; waits: boolean; state: string }
export const TERM_NAMES: Record<string, string> = { qwen: 'Qwen Code', agy: 'Antigravity', kimi: 'Kimi Code' };
const KEY_TOOL: Record<string, string> = { 'cloud:alibaba': 'qwen', 'cloud:gemini': 'agy', 'cloud:kimi': 'kimi' };

type A = { key: string; label: string; role: string; state: string; prompt: string | null; sentAt?: string | null; seat?: string };
type T = { id: string; tool: string; seat: string | null; startedAt: string };
/** One terminal as the pane shows it. Where its turn stands is what NexusHub knows: it can't see whether Enter was pressed. */
export function termRow(t: T, chat: { id: string; title: string; entries: Array<{ answers: A[] }> }, running: boolean): TermRow {
  const name = TERM_NAMES[t.tool] ?? t.tool;
  // Newest question first, its rounds in order. A terminal without a seat (older turns) is one per tool.
  const mine = [...chat.entries].reverse().flatMap((e) => e.answers).filter((a) => KEY_TOOL[a.key] === t.tool && (t.seat ? a.seat === t.seat : !a.seat));
  // A turn typed before this terminal was opened went into one that has ended.
  const open = mine.filter((a) => a.state === 'paste' && a.prompt), typed = open.find((a) => a.sentAt && a.sentAt >= t.startedAt), turn = typed ?? open[0];
  const state = typed ? (running ? `${name} is running: if it isn't answering, ${t.tool === 'kimi' ? '⤓ Type it in again in the chat, then ' : ''}press Enter there` : 'typed: press Enter there')
    : turn ? 'its turn is ready: ⤓ Type it in, in the chat'
      : running ? `${name} is running, no turn waiting` : `no turn waiting, ${name} isn't running`;
  return { id: t.id, tool: t.tool, name, who: (turn ?? mine[0])?.role ?? '', chatId: chat.id, chat: chat.title, startedAt: t.startedAt, waits: !!turn, state };
}
/** Those waiting for the owner first, then the longest open. */
export const sortTerms = (xs: TermRow[]) => [...xs].sort((a, b) => Number(b.waits) - Number(a.waits) || a.startedAt.localeCompare(b.startedAt));
