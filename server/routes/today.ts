import type { Express, Request, Response } from '../http.ts';
import { config } from '../config.ts';
import { state } from '../state.ts';
import { activeWindow, modelRegistry, resolveDeployment } from '../modelRegistry.ts';
import { examCases, loadExams } from '../exams/runner.ts';
import { readTimings } from '../services/liveMetrics.ts';
import { activeCalls } from '../services/activeWork.ts';
import { redactProvider } from '../services/providerService.ts';
import { needsYou, recentResults, workNow, type TodayInput } from '../services/today.ts';
import { machineState } from '../../shared/machines.ts';
import { loadedOn } from './modelPlatform.ts';
import { offer as archiveOffer } from './archive.ts';
import { workspaceChats, workspaceProjects } from './workspace.ts';
import { allLessons, readDrafts, stateOf } from '../services/memory.ts';
import { offerDue } from '../../shared/archive.ts';
import { chatNeeds, sortNeeds, type Area, type Need } from '../../shared/needs.ts';
import { toolbeltInbox } from './toolbelt.ts';
import { scoutChatWaiting } from '../services/scout.ts';
import { productSettings } from '../services/productSettings.ts';
import { waitingFor } from '../services/recipeExec.ts';
import { plannerMoved, plannerWaiting } from './planner.ts';
import { openRequests, sweepSometimes } from '../services/productRequests.ts';
import { PRODUCT_LIST } from '../../shared/products.ts';

// Today page (docs/UI-AUDIT-2026-11.md, redesign item 2). Admin, read-only apart from "seen":
//   GET  /api/v1/today            machines now (loaded models + running work), needs you, recent results
//   POST /api/v1/today/reviewed   {kind: 'debate'|'exam', id} — the owner has seen a failed run; it leaves "Needs you"

function input(now: number): TodayInput {
  const reg = modelRegistry();
  return {
    now,
    workflows: state.workflows,
    examRuns: state.examRuns,
    providers: state.providers.map(redactProvider),
    services: reg.services ?? {},
    serviceKeys: state.serviceKeys,
    models: reg.models,
    exams: loadExams().map((e) => ({ useCase: e.useCase, title: e.title, kind: e.kind, cases: examCases(e).length })),
    timings: readTimings(new Date(now - 86_400_000).toISOString()),
    activeCalls: activeCalls(),
    seatProvider: (a) => {
      if (!a.deployment) return a.providerId ?? null;
      try {
        return resolveDeployment(a.deployment, state.providers).provider;
      } catch {
        return null;
      }
    },
  };
}

// Phase 10 (HM-3, FG-1): the one feed. The older items keep their own shape (Home's actions use it) and gain whether
// they stop a run and their area; the workspace, lessons and archive add plain items. Stopping first, oldest first.
const OLD: Record<string, [boolean, Area]> = { debate_question: [true, 'chats'], failed_debate: [false, 'chats'], exam_stopped: [false, 'models'], candidate_ready: [false, 'models'], provider_off: [false, 'models'], missing_key: [false, 'models'] };
function otherNeeds(): Need[] {
  const out: Need[] = [];
  const drafts = readDrafts().filter((d) => d.state === 'waiting');
  if (drafts.length) out.push({ key: 'lesson_drafts', stops: false, area: 'settings', at: drafts.map((d) => d.at).sort()[0], title: `${drafts.length} lesson draft${drafts.length === 1 ? '' : 's'} wait for Keep or Bin`, why: 'Settings → Memory → Drafts', link: '/settings' });
  const check = allLessons().filter((l) => stateOf(l).check);
  if (check.length) out.push({ key: 'lesson_check', stops: false, area: 'models', at: null, title: `${check.length} lesson${check.length === 1 ? '' : 's'} to check again`, why: 'its model changed (or 60 days passed for a cloud one): out of prompts until you re-approve', link: '/settings' });
  const o = archiveOffer();
  if (o.ready.length && offerDue(o.lastAskedAt)) out.push({ key: 'archive_offer', stops: false, area: 'projects', at: null, title: `${o.ready.length} old run${o.ready.length === 1 ? '' : 's'} can be archived`, why: `not used for ${o.days} days · Settings → Trash & backups`, link: '/settings' });
  // Product extras step 3: the planner says when tomorrow's plan has new jobs waiting for your OK, and when today's moved.
  const pw = plannerWaiting(), pm = plannerMoved();
  if (pw) out.push({ key: 'plan_waits', stops: false, area: 'settings', at: null, title: `Tomorrow's plan: ${pw} new job${pw === 1 ? '' : 's'} wait${pw === 1 ? 's' : ''} for your OK`, why: 'Approved patterns run by themselves; new or changed jobs wait · Machines › Planner', link: '/machines/planner' });
  if (pm) out.push({ key: 'plan_moved', stops: false, area: 'settings', at: null, title: `${pm} planned job${pm === 1 ? '' : 's'} moved later today`, why: 'A job ran long, so the ones after it shifted · Machines › Planner', link: '/machines/planner' });
  // Product extras step 8: new requests, one line per product (a request put off with Later is not counted).
  sweepSometimes();
  for (const p of PRODUCT_LIST) {
    const rs = openRequests(p.id), from = (s: string) => rs.filter((r) => r.source === s).length;
    if (rs.length) out.push({ key: `requests:${p.id}`, stops: false, area: 'projects', at: rs.map((r) => r.at).sort()[0], title: `${p.name}: ${rs.length} request${rs.length === 1 ? '' : 's'} wait${rs.length === 1 ? 's' : ''} for your answer`,
      why: [[from('sent'), `sent by ${p.name}`], [from('noticed'), 'noticed by NexusHub'], [from('written'), 'written here']].filter(([n]) => n).map(([n, w]) => `${n} ${w}`).join(' · '), link: `/products/${p.id}` });
  }
  // Owner, 30 Nov: a newer version or lesson of an answering recipe waits for its exam and your OK; the approved one answers.
  for (const p of PRODUCT_LIST) for (const [key, a] of Object.entries(productSettings(p.id).answers ?? {})) {
    const w = waitingFor(a, key);
    if (w) out.push({ key: `recipe_update:${p.id}:${key}`, stops: false, area: 'projects', at: null, title: `${p.name}: ${a.title} has ${[w.version ? 'a new version' : '', w.lessons ? `${w.lessons} new lesson${w.lessons === 1 ? '' : 's'}` : ''].filter(Boolean).join(' and ')} to examine`,
      why: 'the approved one keeps answering until you examine and approve it · Use cases served', link: `/products/${p.id}` });
  }
  const sc = scoutChatWaiting();
  if (sc) out.push({ key: 'scout_chat', stops: false, area: 'settings', at: sc.at, title: 'This week\'s scouting chat is ready', why: 'Claude (and any AI you ticked) can look further than the local scout · nothing is sent before your press', link: `/chats/c/${sc.id}` });
  const tb = toolbeltInbox();
  if (tb.n) out.push({ key: 'toolbelt_inbox', stops: false, area: 'settings', at: tb.oldest, title: `${tb.n} add-on${tb.n === 1 ? '' : 's'} wait${tb.n === 1 ? 's' : ''} in the Toolbelt Inbox`, why: 'Approve, Decline or Later · nothing runs before you approve', link: '/toolbelt/inbox' });
  return out;
}
/** The feed as of now (the phone-alert loop reads it too). */
export const currentNeeds = () => allNeeds(input(Date.now()));
export function allNeeds(inp: TodayInput) {
  const old = needsYou(inp).map((n) => ({ ...n, stops: OLD[n.kind][0], area: OLD[n.kind][1], link: '/' }));
  const feed = [...chatNeeds(workspaceChats(), workspaceProjects()), ...otherNeeds()].map((n) => ({ ...n, kind: 'feed' as const }));
  return sortNeeds([...old, ...feed]);
}

export function registerTodayRoutes(app: Express) {
  // FG-1: the frame's badge and counter (the same items Home lists; the count is Home's "Stopping a run").
  app.get('/api/v1/needs', (_req: Request, res: Response) => {
    const items = allNeeds(input(Date.now()));
    res.json({ items, stopping: items.filter((x) => x.stops).length });
  });

  app.get('/api/v1/today', async (_req: Request, res: Response) => {
    const now = Date.now();
    const inp = input(now);
    const hosts = modelRegistry().hosts ?? {};
    const work = workNow(inp, Object.keys(hosts));
    const machines = await Promise.all(
      Object.entries(hosts).map(async ([providerId, facts]) => {
        const p = state.providers.find((x) => x.id === providerId);
        const st = p ? machineState(p, config.localOnly).state : 'not_checked';
        // Only machines already known to be online are asked (never poke an offline or unchecked host).
        const loaded = p?.status === 'online' && p.enabled !== false ? await loadedOn(p.baseUrl, p.type) : null;
        return {
          providerId, label: facts.label, memoryGb: facts.memoryGb ?? null, state: st,
          loaded: loaded?.map((m) => ({ ...m, label: inp.models[m.model]?.label ?? null })) ?? null,
          windowNow: activeWindow(facts),
          work: work.byMachine[providerId] ?? [],
        };
      }),
    );
    res.json({ generatedAt: new Date(now).toISOString(), localOnly: config.localOnly, machines, elsewhere: work.elsewhere, needsYou: allNeeds(inp), recent: recentResults(inp) });
  });

  app.post('/api/v1/today/reviewed', (req: Request, res: Response) => {
    const { kind, id } = req.body ?? {};
    const item = kind === 'debate' ? state.workflows.find((w) => w.id === id) : kind === 'exam' ? state.examRuns.find((r) => r.id === id) : undefined;
    if (kind !== 'debate' && kind !== 'exam') return void res.status(400).json({ error: 'kind must be "debate" or "exam"' });
    if (!item) return void res.status(404).json({ error: `No such ${kind}` });
    item.reviewedAt = new Date().toISOString();
    res.json({ id, reviewedAt: item.reviewedAt });
  });
}
