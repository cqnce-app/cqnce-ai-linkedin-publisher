import type { GeneratePostInput, GeneratedPost, PostGenerator } from './postGenerator.js';

/**
 * Deterministic, offline post generator. This is what makes
 * `AI_MODE=mock` work with zero API keys — the whole demo, including the
 * meta-post, runs on this by default.
 */
export class MockPostGenerator implements PostGenerator {
  async generate(input: GeneratePostInput): Promise<GeneratedPost> {
    const hook = this.buildHook(input.brief);
    const text = [
      hook,
      '',
      input.brief.trim(),
      '',
      'This post was written by AI. Publishing it required a verified human decision.',
    ].join('\n');

    return {
      hook,
      text,
      firstComment:
        input.includeFirstComment === false ? null : 'Curious how this pattern applies beyond LinkedIn? Ask below. 👇',
      visualSuggestion:
        input.includeVisualSuggestion === false
          ? null
          : 'Simple diagram: AI proposes -> Frozen draft -> cQnce -> Human approval -> Publisher -> LinkedIn.',
    };
  }

  private buildHook(brief: string): string {
    const firstSentence = brief.split(/(?<=[.!?])\s/)[0]?.trim() ?? brief.trim();
    const trimmed = firstSentence.length > 90 ? `${firstSentence.slice(0, 87)}...` : firstSentence;
    return trimmed || 'An AI wrote this. A human still had to say yes.';
  }
}
