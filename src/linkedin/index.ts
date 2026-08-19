import { env } from '../config/env.js';
import type { LinkedInPublisher } from './linkedinPublisher.js';
import { MockLinkedInPublisher } from './mockLinkedinPublisher.js';
import { RealLinkedInPublisher } from './realLinkedinPublisher.js';

export * from './linkedinPublisher.js';
export { MockLinkedInPublisher } from './mockLinkedinPublisher.js';
export { RealLinkedInPublisher } from './realLinkedinPublisher.js';

export function createLinkedInPublisher(): LinkedInPublisher {
  return env.LINKEDIN_MODE === 'real' ? new RealLinkedInPublisher() : new MockLinkedInPublisher();
}
