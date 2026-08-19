import { env } from '../config/env.js';
import type { CqnceGateway } from './gateway.js';
import { RealCqnceGateway } from './realGateway.js';
import { MockCqnceGateway } from './mockGateway.js';

export * from './gateway.js';
export { MockCqnceGateway } from './mockGateway.js';
export { CallbackVerifier } from '@cqnce/sdk';

export function createCqnceGateway(): CqnceGateway {
  if (env.CQNCE_MODE === 'real') {
    if (!env.CQNCE_API_KEY) throw new Error('CQNCE_API_KEY is required when CQNCE_MODE=real');
    return new RealCqnceGateway(env.CQNCE_BASE_URL, env.CQNCE_API_KEY);
  }
  const secret = env.CQNCE_WEBHOOK_SECRET || env.APP_SECRET;
  return new MockCqnceGateway(secret);
}
