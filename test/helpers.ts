import { createHmac } from 'node:crypto';
import { env } from '../src/config/env.js';

export function signWebhookBody(body: string): string {
  const secret = env.CQNCE_WEBHOOK_SECRET || env.APP_SECRET;
  return `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
}

export function buildWebhookBody(input: {
  event: string;
  requestId: string;
  status: string;
  decision?: Record<string, unknown>;
}): string {
  return JSON.stringify({ ...input, timestamp: new Date().toISOString() });
}
