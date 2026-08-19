import Fastify from 'fastify';
import { env } from './config/env.js';
import { initSchema } from './db/client.js';
import { registerSecurity } from './plugins/security.js';
import { registerDraftRoutes } from './routes/drafts.js';
import { registerWebhookRoutes } from './routes/webhooks.js';
import { registerMockRoutes } from './routes/mock.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerWebRoutes } from './routes/web.js';

initSchema();

const app = Fastify({
  logger: {
    level: env.NODE_ENV === 'test' ? 'silent' : 'info',
    redact: [
      'req.headers.authorization',
      'req.headers.cookie',
      '*.accessToken',
      '*.access_token',
      '*.apiKey',
      '*.signedDecision',
    ],
  },
});

// Capture the raw request body alongside the parsed JSON so webhook HMAC
// verification can hash the exact bytes cQnce signed, not a re-serialized copy.
app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (req, body, done) => {
  const buffer = body as Buffer;
  req.rawBody = buffer;
  if (buffer.length === 0) {
    done(null, {});
    return;
  }
  try {
    done(null, JSON.parse(buffer.toString('utf8')));
  } catch (err) {
    done(err as Error, undefined);
  }
});

await registerSecurity(app);
await registerWebRoutes(app);
await registerDraftRoutes(app);
await registerWebhookRoutes(app);
await registerMockRoutes(app);
await registerAuthRoutes(app);

app.get('/health', async () => ({
  status: 'ok',
  aiMode: env.AI_MODE,
  cqnceMode: env.CQNCE_MODE,
  linkedinMode: env.LINKEDIN_MODE,
}));

try {
  await app.listen({ port: env.PORT, host: '0.0.0.0' });
  app.log.info(`cqnce-ai-linkedin-publisher listening on ${env.BASE_URL}`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
