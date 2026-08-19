import 'dotenv/config';
import { z } from 'zod';

const envSchema = z
  .object({
    PORT: z.coerce.number().int().positive().default(3000),
    BASE_URL: z.string().url().default('http://localhost:3000'),

    DATABASE_URL: z.string().default('./data/app.db'),

    AI_MODE: z.enum(['mock', 'openai']).default('mock'),
    OPENAI_API_KEY: z.string().optional(),
    OPENAI_MODEL: z.string().default('gpt-4o-mini'),

    CQNCE_MODE: z.enum(['mock', 'real']).default('mock'),
    CQNCE_BASE_URL: z.string().url().default('https://api.cqnce.app'),
    CQNCE_API_KEY: z.string().optional(),
    CQNCE_PROJECT_ID: z.string().optional(),
    CQNCE_WEBHOOK_SECRET: z.string().optional(),
    CQNCE_APPROVAL_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .positive()
      .default(15 * 60 * 1000),

    LINKEDIN_MODE: z.enum(['mock', 'real']).default('mock'),
    LINKEDIN_CLIENT_ID: z.string().optional(),
    LINKEDIN_CLIENT_SECRET: z.string().optional(),
    LINKEDIN_REDIRECT_URI: z.string().optional(),
    LINKEDIN_ACCOUNT_ID: z.string().default('demo-account'),
    LINKEDIN_API_VERSION: z.string().default('202405'),

    APP_SECRET: z.string().default('dev-secret-change-me-in-production'),

    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  })
  .superRefine((val, ctx) => {
    if (val.AI_MODE === 'openai' && !val.OPENAI_API_KEY) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'OPENAI_API_KEY is required when AI_MODE=openai',
        path: ['OPENAI_API_KEY'],
      });
    }
    if (val.CQNCE_MODE === 'real' && !val.CQNCE_API_KEY) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'CQNCE_API_KEY is required when CQNCE_MODE=real',
        path: ['CQNCE_API_KEY'],
      });
    }
    if (val.LINKEDIN_MODE === 'real') {
      for (const key of ['LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET', 'LINKEDIN_REDIRECT_URI'] as const) {
        if (!val[key]) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `${key} is required when LINKEDIN_MODE=real`,
            path: [key],
          });
        }
      }
    }
  });

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}

export const env = loadEnv();
