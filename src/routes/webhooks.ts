import type { FastifyInstance } from 'fastify';
import { authorizationService, linkedinPublisher } from '../container.js';
import { publishDraft } from '../services/publishService.js';

/**
 * cQnce webhook receiver. Every safety property lives in
 * CqnceAuthorizationService.handleWebhook: HMAC signature verification,
 * replay protection (dedup on requestId + raw body hash), idempotent
 * re-delivery handling, and re-verifying the content hash before treating
 * anything as APPROVED. This route only decides the HTTP response and,
 * on a genuine first-time APPROVED, triggers the publish step — it never
 * touches LinkedIn or the DB itself.
 */
export async function registerWebhookRoutes(app: FastifyInstance): Promise<void> {
  app.post('/webhooks/cqnce', async (req, reply) => {
    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
    const signature = req.headers['x-cqnce-signature'];
    const signatureHeader = Array.isArray(signature) ? signature[0] : signature;

    const result = await authorizationService.handleWebhook(rawBody, signatureHeader);

    if (!result.ok) {
      req.log.warn({ reason: result.reason }, 'cqnce webhook rejected');
      const status = result.reason === 'invalid_signature' ? 401 : 400;
      reply.code(status).send({ error: result.reason });
      return;
    }

    if (result.approved && result.draftId) {
      try {
        await publishDraft(result.draftId, 'cqnce-webhook', linkedinPublisher);
      } catch (err) {
        req.log.error({ err, draftId: result.draftId }, 'auto-publish after approval failed');
      }
    }

    reply.code(200).send({ ok: true, reason: result.reason });
  });
}
