import type { Express, Request, Response } from '../http.ts';
import { state } from '../state.ts';
import {
  applySuggestion,
  runDesignAdvisory,
  runPublishReview,
  runRefinement,
  runTemplateRefinement,
  runTestGeneration,
} from '../services/advisorService.ts';

// -------------------------------------------------------------
// Kimi Advisory Brain Endpoints
// Design / refinement / test-generation / publish-review sessions
// are produced by Kimi against live fleet context. Suggestions are
// human-gated: nothing mutates workflows/templates/apis until the
// owner accepts a suggestion explicitly.
// -------------------------------------------------------------
export function registerAdvisorRoutes(app: Express) {
  // List advisor sessions (most recent first)
  app.get('/api/v1/advisor/sessions', (_req: Request, res: Response) => {
    const sessions = [...state.advisorSessions].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
    res.json({ sessions });
  });

  // Get one session
  app.get('/api/v1/advisor/sessions/:id', (req: Request, res: Response) => {
    const session = state.advisorSessions.find((s) => s.id === req.params.id);
    if (!session) {
      res.status(404).json({ error: 'Advisor session not found' });
      return;
    }
    res.json({ session });
  });

  // Design advisory: goal -> workflow draft suggestion
  app.post('/api/v1/advisor/design', async (req: Request, res: Response) => {
    const goal = req.body?.goal;
    if (!goal || typeof goal !== 'string') {
      res.status(400).json({ error: 'goal (string) is required' });
      return;
    }
    const session = await runDesignAdvisory(goal);
    res.status(session.status === 'failed' ? 502 : 200).json({ session });
  });

  // Refinement advisory: existing workflow -> improvement suggestions
  app.post('/api/v1/advisor/refine', async (req: Request, res: Response) => {
    const workflowId = req.body?.workflowId;
    if (!workflowId || typeof workflowId !== 'string') {
      res.status(400).json({ error: 'workflowId (string) is required' });
      return;
    }
    if (!state.workflows.some((w) => w.id === workflowId)) {
      res.status(404).json({ error: 'Workflow not found' });
      return;
    }
    const session = await runRefinement(workflowId);
    res.status(session.status === 'failed' ? 502 : 200).json({ session });
  });

  // Template evolution advisory: template stats -> next-version suggestion
  app.post('/api/v1/advisor/refine-template', async (req: Request, res: Response) => {
    const templateId = req.body?.templateId;
    if (!templateId || typeof templateId !== 'string') {
      res.status(400).json({ error: 'templateId (string) is required' });
      return;
    }
    if (!state.templates.some((t) => t.id === templateId)) {
      res.status(404).json({ error: 'Template not found' });
      return;
    }
    const session = await runTemplateRefinement(templateId);
    res.status(session.status === 'failed' ? 502 : 200).json({ session });
  });

  // Test generation: subject workflow/api -> generated test cases
  app.post('/api/v1/advisor/testgen', async (req: Request, res: Response) => {
    const subjectId = req.body?.subjectId;
    const count = Number(req.body?.count) || 3;
    if (!subjectId || typeof subjectId !== 'string') {
      res.status(400).json({ error: 'subjectId (string) is required' });
      return;
    }
    const known =
      state.workflows.some((w) => w.id === subjectId) ||
      state.publishedApis.some((a) => a.id === subjectId);
    if (!known) {
      res.status(404).json({ error: 'Subject (workflow or published API) not found' });
      return;
    }
    const session = await runTestGeneration(subjectId, count);
    res.status(session.status === 'failed' ? 502 : 200).json({ session });
  });

  // Publish review: published API -> readiness notes + OpenAPI snippet
  app.post('/api/v1/advisor/publish-review', async (req: Request, res: Response) => {
    const apiId = req.body?.apiId;
    if (!apiId || typeof apiId !== 'string') {
      res.status(400).json({ error: 'apiId (string) is required' });
      return;
    }
    if (!state.publishedApis.some((a) => a.id === apiId)) {
      res.status(404).json({ error: 'Published API not found' });
      return;
    }
    const session = await runPublishReview(apiId);
    res.status(session.status === 'failed' ? 502 : 200).json({ session });
  });

  // Accept a suggestion: apply its action to real state (human-gated)
  app.post(
    '/api/v1/advisor/sessions/:id/suggestions/:sid/accept',
    (req: Request, res: Response) => {
      const session = state.advisorSessions.find((s) => s.id === req.params.id);
      if (!session) {
        res.status(404).json({ error: 'Advisor session not found' });
        return;
      }
      const suggestion = session.suggestions.find((s) => s.id === req.params.sid);
      if (!suggestion) {
        res.status(404).json({ error: 'Suggestion not found' });
        return;
      }
      if (suggestion.status !== 'pending') {
        res.status(409).json({ error: `Suggestion already ${suggestion.status}` });
        return;
      }
      try {
        const result = applySuggestion(session, suggestion);
        suggestion.status = 'accepted';
        res.json({ session, result });
      } catch (err) {
        res.status(422).json({
          error: err instanceof Error ? err.message : 'Failed to apply suggestion',
        });
      }
    },
  );

  // Reject a suggestion
  app.post(
    '/api/v1/advisor/sessions/:id/suggestions/:sid/reject',
    (req: Request, res: Response) => {
      const session = state.advisorSessions.find((s) => s.id === req.params.id);
      if (!session) {
        res.status(404).json({ error: 'Advisor session not found' });
        return;
      }
      const suggestion = session.suggestions.find((s) => s.id === req.params.sid);
      if (!suggestion) {
        res.status(404).json({ error: 'Suggestion not found' });
        return;
      }
      if (suggestion.status !== 'pending') {
        res.status(409).json({ error: `Suggestion already ${suggestion.status}` });
        return;
      }
      suggestion.status = 'rejected';
      res.json({ session });
    },
  );
}
