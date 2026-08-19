import { env } from '../config/env.js';
import type { PostGenerator } from './postGenerator.js';
import { MockPostGenerator } from './mockPostGenerator.js';
import { OpenAiPostGenerator } from './openaiPostGenerator.js';

export type { GeneratePostInput, GeneratedPost, PostGenerator } from './postGenerator.js';

export function createPostGenerator(): PostGenerator {
  if (env.AI_MODE === 'openai') {
    if (!env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY is required when AI_MODE=openai');
    return new OpenAiPostGenerator(env.OPENAI_API_KEY, env.OPENAI_MODEL);
  }
  return new MockPostGenerator();
}
