import type { FastifyReply } from 'fastify';
import { ZodError } from 'zod';
import { NotFoundError, ValidationError, ConflictError } from '../domain/errors.js';
import { InvalidTransitionError } from '../domain/stateMachine.js';

export function sendError(reply: FastifyReply, err: unknown): void {
  if (err instanceof ZodError) {
    reply.code(400).send({ error: 'validation_error', details: err.issues });
    return;
  }
  if (err instanceof NotFoundError) {
    reply.code(404).send({ error: 'not_found', message: err.message });
    return;
  }
  if (err instanceof ValidationError || err instanceof InvalidTransitionError) {
    reply.code(400).send({ error: 'invalid_request', message: err.message });
    return;
  }
  if (err instanceof ConflictError) {
    reply.code(409).send({ error: 'conflict', message: err.message });
    return;
  }
  const message = err instanceof Error ? err.message : String(err);
  reply.code(500).send({ error: 'internal_error', message });
}
