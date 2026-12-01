// New chat's saved templates (28 Nov): a name plus the launcher setup, so one click fills New chat again.
// Pure: the server checks with it, the launcher shapes what it sends with the same type.
export const TEMPLATE_MODES = ['single', 'duel', 'debate', 'all', 'recipe'] as const;
export type TemplateSeat = { key: string; model?: string; role?: string };
export type TemplateSetup = {
  mode: (typeof TEMPLATE_MODES)[number];
  seats: TemplateSeat[];
  judge: string; judgeModel?: string; rounds: number;
  review: 'each' | 'auto'; autoSend: boolean; // autoSend = Claude prompts go by themselves (else wait for your review)
  judging?: 'standard' | 'thorough'; view?: 'sentences' | 'track'; recipeId?: string;
};
export type ChatTemplate = { id: string; name: string; savedAt: string; setup: TemplateSetup };

const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : undefined);

/** A clean { name, setup }, or the words saying what is wrong. */
export function cleanTemplate(b: unknown): { name: string; setup: TemplateSetup } | string {
  const o = (b ?? {}) as Record<string, unknown>, s = (o.setup ?? {}) as Record<string, unknown>;
  const name = str(o.name, 60);
  if (!name) return 'Give the template a name (up to 60 letters).';
  if (!TEMPLATE_MODES.includes(s.mode as TemplateSetup['mode'])) return `The run type is one of ${TEMPLATE_MODES.join(', ')}.`;
  const seats = Array.isArray(s.seats) ? s.seats : [];
  if (!seats.length || seats.length > 12) return 'A template needs 1 to 12 seats.';
  const clean: TemplateSeat[] = [];
  for (const x of seats as Array<Record<string, unknown>>) {
    const key = str(x?.key, 120);
    if (!key) return 'Each seat needs an AI.';
    const model = str(x.model, 120), role = str(x.role, 30);
    clean.push({ key, ...(model ? { model } : {}), ...(role ? { role } : {}) });
  }
  const rounds = s.rounds === undefined ? 3 : Number(s.rounds);
  if (!Number.isInteger(rounds) || rounds < 1 || rounds > 10) return 'Rounds is a whole number from 1 to 10.';
  const judge = str(s.judge, 120) ?? 'you', judgeModel = str(s.judgeModel, 120), recipeId = str(s.recipeId, 120);
  return {
    name,
    setup: {
      mode: s.mode as TemplateSetup['mode'], seats: clean, judge, ...(judgeModel ? { judgeModel } : {}), rounds,
      review: s.review === 'auto' ? 'auto' : 'each', autoSend: s.autoSend === true,
      ...(s.judging === 'standard' || s.judging === 'thorough' ? { judging: s.judging } : {}),
      ...(s.view === 'sentences' || s.view === 'track' ? { view: s.view } : {}),
      ...(recipeId ? { recipeId } : {}),
    },
  };
}
