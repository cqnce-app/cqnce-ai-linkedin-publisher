import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { mockCqnceGateway } from '../container.js';
import { mockDecisionSchema } from './schemas.js';
import { sendError } from './errors.js';
import { requireCsrf } from '../plugins/security.js';

/**
 * Demo-only routes standing in for "approve on the cQnce mobile app".
 * Only registered when CQNCE_MODE=mock. In CQNCE_MODE=real these do not
 * exist — decisions can only come from the real cQnce app, over the real
 * webhook, signature-verified like everything else.
 */
export async function registerMockRoutes(app: FastifyInstance): Promise<void> {
  const gateway = mockCqnceGateway;
  if (!gateway) return;

  app.get('/api/mock/cqnce/pending', async (_req, reply) => {
    reply.send({ pending: gateway.listPending() });
  });

  app.post('/api/mock/cqnce/:requestId/decide', async (req, reply) => {
    if (!requireCsrf(req, reply)) return;
    try {
      const { requestId } = z.object({ requestId: z.string() }).parse(req.params);
      const input = mockDecisionSchema.parse(req.body);
      await gateway.simulateDecision(requestId, input.decision, input.approvedBy, input.reason);
      reply.send({ ok: true });
    } catch (err) {
      sendError(reply, err);
    }
  });
}
