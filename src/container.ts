import { createPostGenerator } from './ai/index.js';
import { createCqnceGateway, MockCqnceGateway } from './cqnce/index.js';
import { createLinkedInPublisher } from './linkedin/index.js';
import { CqnceAuthorizationService } from './services/authorizationService.js';

/**
 * Small hand-rolled DI container: every adapter is constructed once, here,
 * based on env.*_MODE, and everything else imports the already-built
 * singletons instead of deciding mock-vs-real itself.
 */
export const postGenerator = createPostGenerator();
export const cqnceGateway = createCqnceGateway();
export const linkedinPublisher = createLinkedInPublisher();
export const authorizationService = new CqnceAuthorizationService(cqnceGateway);

/** Only set when CQNCE_MODE=mock — powers the demo-only "simulate decision" UI/route. */
export const mockCqnceGateway = cqnceGateway instanceof MockCqnceGateway ? cqnceGateway : undefined;
