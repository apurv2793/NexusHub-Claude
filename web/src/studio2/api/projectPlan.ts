import { req } from '@/lib/api';
import type { Passed, PlanCard } from '../../../../shared/projectPlan.ts';
import type { Chat, Project, Slot } from './workspace';

// Project extras step 2: a project's planned threads (server/routes/projectPlan.ts).
export interface CardBody { name: string; goal: string; mode: PlanCard['mode']; team: Slot[]; needs: string[]; from?: PlanCard['from'] }
export interface Passing { items: Passed[]; empty: string[]; gone: string[] }
const P = (id: string, rest = '') => `/api/v1/workspace/projects/${id}/plan${rest}`;
const body = (method: string, b: unknown): RequestInit => ({ method, body: JSON.stringify(b) });
type R = Promise<{ project: Project }>;
export const plan = {
  add: (id: string, b: CardBody): R => req(P(id), body('POST', b)),
  edit: (id: string, card: string, b: Partial<CardBody>): R => req(P(id, `/${card}`), body('PATCH', b)),
  order: (id: string, ids: string[]): R => req(P(id, '/order'), body('PUT', { ids })),
  finished: (id: string, card: string, on: boolean): R => req(P(id, `/${card}/finished`), body('POST', { on })),
  drop: (id: string, card: string, confirm: string[]): R => req(P(id, `/${card}/drop`), body('POST', { confirm })),
  /** Step 3: thread 0, the merge of its proposals, and Add to project. */
  session: (id: string, b: { team: Slot[]; left: string[]; modes: string[] }) => req<{ chat: Chat }>(P(id, '/session'), body('POST', b)),
  merge: (chat: string, local: Slot | null) => req<{ chat: Chat }>(`/api/v1/workspace/chats/${chat}/merge`, body('POST', { local })),
  addAll: (id: string, b: { chatId: string; cards: Array<Partial<CardBody> & { change?: string }> }) => req<{ project: Project; chat: Chat }>(P(id, '/add'), body('POST', b)),
  passing: (id: string, card: string) => req<Passing>(P(id, `/${card}/passing`)),
};
