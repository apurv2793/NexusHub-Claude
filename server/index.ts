import express, { type Request, type Response } from 'express';
import path from 'path';
import { config, ROOT_DIR } from './config.ts';
import { startPersistence } from './store.ts';
import { state } from './state.ts';
import { startProviderWatchdog } from './services/providerService.ts';
import { registerProviderRoutes } from './routes/providers.ts';
import { registerWorkflowRoutes } from './routes/workflows.ts';
import { registerPublishedApiRoutes } from './routes/publishedApis.ts';
import { registerBatchRoutes } from './routes/batches.ts';
import { registerTemplateRoutes } from './routes/templates.ts';
import { registerSystemRoutes } from './routes/system.ts';
import { registerTailscaleRoutes } from './routes/tailscale.ts';
import { registerAdvisorRoutes } from './routes/advisor.ts';
import { registerGatewayRoutes } from './routes/gateway.ts';
import { registerCatalogRoutes } from './routes/catalog.ts';

const app = express();

app.use(express.json({ limit: '1mb' }));

// CORS headers for external microservices using the API
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization, X-Api-Key');
  if (req.method === 'OPTIONS') {
    res.sendStatus(200);
    return;
  }
  next();
});

// Domain routes (modularized from the original server.ts monolith)
registerProviderRoutes(app);
registerWorkflowRoutes(app);
registerPublishedApiRoutes(app);
registerBatchRoutes(app);
registerTemplateRoutes(app);
registerSystemRoutes(app);
registerTailscaleRoutes(app);
registerAdvisorRoutes(app);
registerGatewayRoutes(app);
registerCatalogRoutes(app);

// Vite middleware (dev) or static build (prod)
async function setupServer() {
  // C8: activeExecutions counts in-memory slots — after a restart nothing is
  // executing, so reset persisted counters to zero instead of trusting them.
  for (const api of state.publishedApis) api.activeExecutions = 0;

  startPersistence();
  startProviderWatchdog(30000);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distPath));
    app.get('*', (req: Request, res: Response) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(config.port, '0.0.0.0', () => {
    console.log(`NexusHub v2 server running on http://0.0.0.0:${config.port}`);
    console.log(`SQLite state: ${config.dbPath}`);
  });
}

setupServer();
