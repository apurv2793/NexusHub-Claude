import express, { type NextFunction, type Request, type Response } from 'express';
import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { config, ROOT_DIR } from './config.ts';
import { configureHttpClient } from './net.ts';
import { flushDirtyCollections, getPersistenceHealth, startPersistence } from './store.ts';
import { state } from './state.ts';
import { uid } from './util.ts';
import { isLoopbackHost, keyPrefix, registerAuthRoutes, requireAdmin, sha256 } from './auth.ts';
import { startProviderWatchdog } from './services/providerService.ts';
import { phoneAlertStatus } from './services/phoneAlert.ts';
import { brainLabel } from './services/brain.ts';
import { refereeHealth } from './services/layaReferee.ts';
import { registerProviderRoutes } from './routes/providers.ts';
import { registerWorkflowRoutes } from './routes/workflows.ts';
import { registerPublishedApiRoutes } from './routes/publishedApis.ts';
import { registerBatchRoutes } from './routes/batches.ts';
import { registerTemplateRoutes } from './routes/templates.ts';
import { registerRecipeRoutes } from './routes/recipes.ts';
import { registerSystemRoutes } from './routes/system.ts';
import { registerPocTestRoutes } from './routes/pocTests.ts';
import { registerModelsTryRoutes } from './routes/modelsTry.ts';
import { registerMachineRoutes } from './routes/machines.ts';
import { registerSettingsRoutes } from './routes/settings.ts';
import { registerHelperRoutes } from './routes/helper.ts';
import { registerToolbeltRoutes, startToolbeltChecks } from './routes/toolbelt.ts';
import { startScout } from './services/scout.ts';
import { registerPlannerRoutes } from './routes/planner.ts';
import { registerRequestRoutes } from './routes/requests.ts';
import { startPlanner } from './services/planner.ts';
import { registerModelLifecycleRoutes } from './routes/modelLifecycle.ts';
import { registerProductRoutes } from './routes/products.ts';
import { registerProjectFileRoutes } from './routes/projectFiles.ts';
import { registerProjectPlanRoutes } from './routes/projectPlan.ts';
import { registerWorkspaceRoutes } from './routes/workspace.ts';
import { registerChatTemplateRoutes } from './routes/chatTemplates.ts';
import { registerDefaultsRoutes } from './routes/defaults.ts';
import { registerMemoryRoutes } from './routes/memory.ts';
import { startMemory } from './services/memory.ts';
import { registerArchiveRoutes } from './routes/archive.ts';
import { registerCliRoutes } from './routes/cli.ts';
import { registerDockRoutes } from './routes/dock.ts';
import { dockTurnsOut } from './services/dock.ts';
import { registerBlocksRoutes } from './routes/blocks.ts';
import { registerTailscaleRoutes } from './routes/tailscale.ts';
import { registerAdvisorRoutes } from './routes/advisor.ts';
import { registerGatewayRoutes } from './routes/gateway.ts';
import { registerCatalogRoutes } from './routes/catalog.ts';
import { registerModelPlatformRoutes } from './routes/modelPlatform.ts';
import { draining, registerServiceRoutes, serviceCallsInFlight, startDrain } from './routes/services.ts';
import { LOCAL_CHAT_BODY_LIMIT, registerLocalChatRoutes } from './routes/localChat.ts';
import { debatesInFlight } from './engine/orchestrator.ts';
import { resumeAfterRestart } from './engine/requests.ts';
import { examsInFlight } from './exams/runner.ts';
import { ownerTurns, runningTurns } from './services/runner.ts';
import { sessionsInUse } from './services/productSession.ts';
import { registerSessionRoutes } from './routes/sessions.ts';
import { registerTeachRoutes } from './routes/teach.ts';
import { registerNewProductRoutes } from './routes/newProduct.ts';
import { liveMetrics, prometheusText } from './services/liveMetrics.ts';
import { startContentWorker } from './services/content.ts';
import { registerExamRoutes } from './routes/exams.ts';
import { registerTrainingRoutes } from './routes/training.ts';
import { currentNeeds, registerTodayRoutes } from './routes/today.ts';
import { settingValue } from './routes/settings.ts';
import { startNeedsAlerts } from './services/needsAlert.ts';
import { studioRedirect } from '../shared/paths.ts';
import { registerDeskRoutes } from './routes/desk.ts';

// S1: the management API is unauthenticated without a token, so it may only
// be exposed beyond this machine when one is configured.
if (!isLoopbackHost(config.host) && !config.adminToken) {
  console.error(
    `Refusing to start: HOST=${config.host} exposes the management API to the network, ` +
      'but NEXUSHUB_ADMIN_TOKEN is not set. Set a token (openssl rand -hex 32) or use HOST=127.0.0.1.',
  );
  process.exit(1);
}

// C7: a stray rejected promise (fire-and-forget batch/dispatch) must be logged,
// not allowed to terminate the process.
process.on('unhandledRejection', (err) => {
  console.error('[unhandledRejection]', err);
  // N5: keep running, but get state onto disk now rather than at the next tick.
  try {
    flushDirtyCollections();
  } catch (e) {
    console.error('[unhandledRejection] flush failed:', e);
  }
});

// Long model answers (up to the 10-minute service limits) must not hit Node's hidden 5-minute cut-off.
configureHttpClient();

const app = express();

// The Qwen Code doorway carries a coding agent's whole history (docs/QWEN-CODE.md); every other route keeps 1 MB.
app.use('/v1/chat/completions', express.json({ limit: LOCAL_CHAT_BODY_LIMIT }));
app.use(express.json({ limit: '1mb' }));
// Express 5 leaves req.body undefined when a request has no JSON body (4 gave {}); keep {} so handlers that
// destructure it answer 400 with a reason, not 500.
app.use((req: Request, _res: Response, next: NextFunction) => {
  req.body ??= {};
  next();
});

// CORS is for the PUBLISHED surface only (/v1/*: external callers with an API
// key). The management API (/api/*) is same-origin — no cross-site access.
app.use('/v1', (req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization, X-Api-Key');
  if (req.method === 'OPTIONS') {
    res.sendStatus(200);
    return;
  }
  next();
});

// Public: liveness + persistence health (no secrets). Registered before the
// admin gate so scripts and monitors can reach it without a token.
/** The code this process runs (scripts/deploy.sh compares it with main); null outside a git checkout. */
const RUNNING_COMMIT = (() => {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT_DIR, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null;
  } catch {
    return null;
  }
})();

/** The version in package.json (3.0.0 = the multi-model runs build, 28 Nov 2026). */
const VERSION: string = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'package.json'), 'utf8')).version; } catch { return 'unknown'; } })();

app.get('/api/v1/system/health', (_req: Request, res: Response) => {
  const persistence = getPersistenceHealth();
  res.status(persistence.lastPersistError ? 503 : 200).json({
    status: persistence.lastPersistError ? 'degraded' : 'ok',
    version: VERSION,
    commit: RUNNING_COMMIT,
    busy: { serviceCalls: serviceCallsInFlight(), debates: debatesInFlight(), exams: examsInFlight(), chatTurns: runningTurns(), ownerTurns: ownerTurns(), dockTurns: dockTurnsOut(), productSessions: sessionsInUse() },
    draining: draining(),
    persistence,
    localOnly: config.localOnly,
    env: config.sit ? 'sit' : 'prod',
    brain: brainLabel(),
    referee: refereeHealth(),
    phoneAlert: phoneAlertStatus,
  });
});
registerAuthRoutes(app);

app.use('/api', requireAdmin);

// Domain routes (modularized from the original server.ts monolith)
registerProviderRoutes(app);
registerWorkflowRoutes(app);
registerPublishedApiRoutes(app);
registerBatchRoutes(app);
registerTemplateRoutes(app);
registerRecipeRoutes(app);
registerSystemRoutes(app);
registerPocTestRoutes(app);
registerModelsTryRoutes(app);
registerMachineRoutes(app);
registerSettingsRoutes(app);
registerHelperRoutes(app);
registerToolbeltRoutes(app);
startToolbeltChecks();
startScout();
registerPlannerRoutes(app);
registerRequestRoutes(app);
registerSessionRoutes(app);
registerTeachRoutes(app);
registerNewProductRoutes(app);
startPlanner();
registerModelLifecycleRoutes(app);
registerProductRoutes(app);
registerChatTemplateRoutes(app);
registerWorkspaceRoutes(app);
registerProjectFileRoutes(app);
registerProjectPlanRoutes(app);
registerDefaultsRoutes(app);
registerMemoryRoutes(app);
registerArchiveRoutes(app);
startMemory();
registerCliRoutes(app);
registerDockRoutes(app);
registerBlocksRoutes(app);
registerTailscaleRoutes(app);
registerAdvisorRoutes(app);
registerGatewayRoutes(app);
registerCatalogRoutes(app);
registerModelPlatformRoutes(app);
registerServiceRoutes(app);
registerLocalChatRoutes(app);
startContentWorker();
// NH-4: scripts/deploy.sh drains before restarting (admin; body { seconds }, default 120, max 600).
app.post('/api/v1/system/drain', (req: Request, res: Response) => {
  const seconds = Number(req.body?.seconds ?? 120);
  if (!Number.isFinite(seconds) || seconds <= 0) { res.status(400).json({ error: 'seconds must be a positive number' }); return; }
  res.json({ drainingUntil: new Date(startDrain(seconds)).toISOString(), inFlight: serviceCallsInFlight() });
});
registerExamRoutes(app);
registerTrainingRoutes(app);
registerTodayRoutes(app); // Today page (W7)
startNeedsAlerts(currentNeeds, () => settingValue('notifications.stopping') === 'on'); // phase 10: a stopped run may reach the phone
registerDeskRoutes(app);
// Live dashboard (owner 25 Oct): Studio "Live" screen + Prometheus text for any monitoring tool. Admin (loopback ok).
const busyNow = () => ({ serviceCalls: serviceCallsInFlight(), debates: debatesInFlight(), exams: examsInFlight(), chatTurns: runningTurns(), ownerTurns: ownerTurns(), draining: draining() });
app.get('/api/v1/metrics/live', (_req: Request, res: Response) => { res.json(liveMetrics(busyNow())); });
app.get('/api/v1/metrics', (_req: Request, res: Response) => {
  res.type('text/plain; version=0.0.4').send(prometheusText(liveMetrics(busyNow())));
});

// Unknown API paths are JSON 404s — never the SPA page (which made a missing
// route look like a 200 to scripts).
app.use(['/api', '/v1'], (_req: Request, res: Response) => {
  res.status(404).json({ error: 'Not found' });
});

// Last-resort error handler: malformed JSON bodies and thrown route errors
// return a JSON error instead of an HTML stack trace.
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) {
    next(err);
    return;
  }
  const status = typeof err?.status === 'number' && err.status >= 400 && err.status < 600 ? err.status : 500;
  if (status >= 500) console.error('[http]', err);
  const message = status >= 500 ? 'Internal server error' : err.message || 'Bad request';
  // OpenAI clients (Qwen Code) read {error:{message,type}}; e.g. a body over the 10 MB limit.
  if (req.originalUrl.split('?')[0] === '/v1/chat/completions') return void res.status(status).json({ error: { message, type: status >= 500 ? 'api_error' : 'invalid_request_error', code: null } });
  res.status(status).json({ error: message });
});

/** Gateway keys published in the public repo's old seed data — never valid. */
const PUBLIC_SEED_KEYS = new Set(['nx_live_948f2c31e78041a9bc49', 'nx_live_83b10ea98d752c00fa81']);

/**
 * S3 migration: keys are stored as SHA-256 hashes, never plaintext. Existing
 * plaintext keys are hashed in place (they keep working); the two keys that
 * shipped in public seed data are revoked — rotate to get a fresh one.
 */
function migrateApiKeys(): void {
  for (const api of state.publishedApis) {
    const legacy = (api as any).apiKey as string | undefined;
    if (legacy === undefined) continue;
    if (legacy && !PUBLIC_SEED_KEYS.has(legacy)) {
      api.apiKeyHash = sha256(legacy);
      api.apiKeyPrefix = keyPrefix(legacy);
    } else if (legacy) {
      console.warn(`[auth] revoked publicly-known seed key on API "${api.slug}" — rotate its key to re-enable callers`);
    }
    delete (api as any).apiKey;
  }
}

// Vite middleware (dev) or static build (prod)
async function setupServer() {
  // C8: activeExecutions counts in-memory slots — after a restart nothing is
  // executing, so reset persisted counters to zero instead of trusting them.
  for (const api of state.publishedApis) api.activeExecutions = 0;
  // R1: a debate that was mid-run when the server stopped (restart, reboot) resumes where it stopped
  // (N2: agents who already spoke in the current round are skipped).
  // ponytail: once only — cut off a second time it is marked failed, so a debate that crashes the server can't loop it.
  for (const w of state.workflows) {
    if (w.status !== 'running') continue;
    const at = new Date().toISOString();
    if (w.resumedAfterRestart) {
      w.status = 'failed';
      w.logs.push({ id: uid('log'), timestamp: at, level: 'error', source: 'Orchestrator', message: 'Workflow halted: the server restarted twice while it was running. Start it again to rerun.' });
    } else {
      w.resumedAfterRestart = true;
      w.logs.push({ id: uid('log'), timestamp: at, level: 'warn', source: 'Orchestrator', message: `The server restarted during round ${w.currentRound}; resuming where it stopped.` });
    }
  }
  migrateApiKeys();

  startPersistence();
  resumeAfterRestart();
  startProviderWatchdog(30000);

  // Prototype slot (docs/UI-MERGE-PLAN.md): a front end dropped into web/prototypes/<name>/ is served at
  // /proto/<name>/ on the same origin, so it talks to the real /api/v1 with the same sign-in.
  const protoPath = path.resolve(ROOT_DIR, 'web', 'prototypes');
  app.get('/proto', (_req: Request, res: Response) => {
    const names = fs.existsSync(protoPath)
      ? fs.readdirSync(protoPath, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('_')).map((e) => e.name)
      : [];
    res.type('html').send(`<!doctype html><meta charset="utf-8"><title>Prototypes</title><h1>Prototypes</h1><ul>${names.map((n) => `<li><a href="/proto/${encodeURIComponent(n)}/">${n.replace(/[<>&"]/g, '')}</a></li>`).join('') || '<li>None yet — add a folder to web/prototypes/</li>'}</ul>`);
  });
  app.use('/proto', express.static(protoPath));

  // W7 (15 Nov 2026): Studio moved from /studio to /, so old links and bookmarks redirect to the same page there.
  app.get(['/studio', '/studio/{*rest}'], (req: Request, res: Response) => {
    res.redirect(302, studioRedirect(req.originalUrl));
  });

  // The built app (npm run build → web/dist): Studio at /, the old Control Room at /legacy.
  // The old prototype UI (root src/) is archived in archive/legacy-prototype/.
  const distPath = path.resolve(ROOT_DIR, 'web', 'dist');
  app.use(express.static(distPath));
  app.get('/{*splat}', (_req: Request, res: Response) => { // Express 5: wildcards are named
    res.sendFile('index.html', { root: distPath }); // root: a dot-folder above the app (.claude/worktrees) is not a "dotfile" 404
  });

  app.listen(config.port, config.host, () => {
    console.log(`NexusHub v2 server running on http://${config.host}:${config.port}`);
    console.log(`SQLite state: ${config.dbPath}`);
    console.log(`Management API auth: ${config.adminToken ? 'admin token required' : 'open (loopback only)'}`);
  });
}

setupServer();
