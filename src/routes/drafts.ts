import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { shortHash } from '../domain/contentHash.js';
import * as draftService from '../services/draftService.js';
import { getLatestAuthorization, assertApprovable } from '../services/authorizationService.js';
import { getPublicationForDraft, publishDraft } from '../services/publishService.js';
import { listAuditEvents } from '../services/auditService.js';
import { authorizationService, linkedinPublisher, postGenerator } from '../container.js';
import { generateDraftSchema, createDraftSchema, updateDraftSchema } from './schemas.js';
import { sendError } from './errors.js';
import { requireCsrf } from '../plugins/security.js';

const DEMO_ACTOR = 'demo-user';

function draftDetail(id: string) {
  authorizationService.syncExpiry(id);
  const draft = draftService.getDraftOrThrow(id);
  const authorization = getLatestAuthorization(id);
  const publication = getPublicationForDraft(id);
  const auditTrail = listAuditEvents(id);
  return {
    draft: { ...draft, contentHashShort: shortHash(draft.contentHash) },
    authorization,
    publication,
    auditTrail,
  };
}

export async function registerDraftRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/drafts', async (_req, reply) => {
    reply.send({ drafts: draftService.listDrafts().map((d) => ({ ...d, contentHashShort: shortHash(d.contentHash) })) });
  });

  app.post('/api/drafts/generate', async (req, reply) => {
    if (!requireCsrf(req, reply)) return;
    try {
      const input = generateDraftSchema.parse(req.body);
      const generated = await postGenerator.generate({
        brief: input.brief,
        tone: input.tone,
        includeFirstComment: input.includeFirstComment,
        includeVisualSuggestion: input.includeVisualSuggestion,
      });
      const draft = draftService.createDraft(
        {
          title: input.title ?? null,
          text: generated.text,
          firstComment: generated.firstComment,
          externalUrl: input.externalUrl ?? null,
          mediaUrl: input.mediaUrl ?? null,
          linkedinAccountId: input.linkedinAccountId,
        },
        'ai-generator',
      );
      reply.code(201).send({ draft, visualSuggestion: generated.visualSuggestion, hook: generated.hook });
    } catch (err) {
      sendError(reply, err);
    }
  });

  app.post('/api/drafts', async (req, reply) => {
    if (!requireCsrf(req, reply)) return;
    try {
      const input = createDraftSchema.parse(req.body);
      const draft = draftService.createDraft(input, DEMO_ACTOR);
      reply.code(201).send({ draft });
    } catch (err) {
      sendError(reply, err);
    }
  });

  app.get('/api/drafts/:id', async (req, reply) => {
    try {
      const { id } = z.object({ id: z.string() }).parse(req.params);
      reply.send(draftDetail(id));
    } catch (err) {
      sendError(reply, err);
    }
  });

  app.put('/api/drafts/:id', async (req, reply) => {
    if (!requireCsrf(req, reply)) return;
    try {
      const { id } = z.object({ id: z.string() }).parse(req.params);
      const input = updateDraftSchema.parse(req.body);
      const draft = draftService.updateDraft(id, input, DEMO_ACTOR);
      reply.send({ draft });
    } catch (err) {
      sendError(reply, err);
    }
  });

  app.post('/api/drafts/:id/reopen', async (req, reply) => {
    if (!requireCsrf(req, reply)) return;
    try {
      const { id } = z.object({ id: z.string() }).parse(req.params);
      const draft = draftService.reopenForEditing(id, DEMO_ACTOR);
      reply.send({ draft });
    } catch (err) {
      sendError(reply, err);
    }
  });

  app.post('/api/drafts/:id/request-approval', async (req, reply) => {
    if (!requireCsrf(req, reply)) return;
    try {
      const { id } = z.object({ id: z.string() }).parse(req.params);
      assertApprovable(id);
      const authorization = await authorizationService.requestApproval(id, DEMO_ACTOR);
      reply.code(201).send({ authorization, draft: draftService.getDraftOrThrow(id) });
    } catch (err) {
      sendError(reply, err);
    }
  });

  app.post('/api/drafts/:id/publish', async (req, reply) => {
    if (!requireCsrf(req, reply)) return;
    try {
      const { id } = z.object({ id: z.string() }).parse(req.params);
      const publication = await publishDraft(id, DEMO_ACTOR, linkedinPublisher);
      reply.send({ publication, draft: draftService.getDraftOrThrow(id) });
    } catch (err) {
      sendError(reply, err);
    }
  });
}
