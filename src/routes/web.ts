import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import staticPlugin from '@fastify/static';
import { z } from 'zod';
import { shortHash } from '../domain/contentHash.js';
import * as draftService from '../services/draftService.js';
import { getLatestAuthorization } from '../services/authorizationService.js';
import { getPublicationForDraft } from '../services/publishService.js';
import { listAuditEvents } from '../services/auditService.js';
import { authorizationService, mockCqnceGateway } from '../container.js';
import { renderHomePage } from '../web/homePage.js';
import { renderDraftPage } from '../web/draftPage.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export async function registerWebRoutes(app: FastifyInstance): Promise<void> {
  await app.register(staticPlugin, {
    root: join(__dirname, '..', '..', 'public'),
    prefix: '/public/',
  });

  app.get('/', async (_req, reply) => {
    const drafts = draftService.listDrafts().map((d) => ({ ...d, contentHashShort: shortHash(d.contentHash) }));
    reply.type('text/html').send(renderHomePage(drafts));
  });

  app.get('/drafts/:id', async (req, reply) => {
    const { id } = z.object({ id: z.string() }).parse(req.params);
    authorizationService.syncExpiry(id);
    const draft = draftService.getDraft(id);
    if (!draft) {
      reply.code(404).type('text/html').send('<h1>Draft not found</h1><a href="/">Back</a>');
      return;
    }
    const authorization = getLatestAuthorization(id);
    const publication = getPublicationForDraft(id);
    const auditTrail = listAuditEvents(id);
    const mockPending = !!mockCqnceGateway && authorization?.status === 'PENDING';

    reply.type('text/html').send(
      renderDraftPage({
        draft: { ...draft, contentHashShort: shortHash(draft.contentHash) },
        authorization,
        publication,
        auditTrail,
        mockPending,
      }),
    );
  });
}
