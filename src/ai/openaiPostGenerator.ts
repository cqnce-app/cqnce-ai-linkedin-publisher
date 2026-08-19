import type { GeneratePostInput, GeneratedPost, PostGenerator } from './postGenerator.js';

interface OpenAiChatResponse {
  choices?: Array<{ message?: { content?: string } }>;
}

/**
 * Thin OpenAI Chat Completions client. Used only when AI_MODE=openai.
 * The model is instructed to return structured JSON; we validate it
 * defensively since this text is still just a *proposal* — it is never
 * trusted to publish itself.
 */
export class OpenAiPostGenerator implements PostGenerator {
  constructor(
    private readonly apiKey: string,
    private readonly model: string,
  ) {}

  async generate(input: GeneratePostInput): Promise<GeneratedPost> {
    const system = [
      'You draft LinkedIn posts for a human to review and approve.',
      'You never publish anything yourself — you only propose content.',
      'Reply with ONLY a JSON object: { "hook": string, "text": string, "firstComment": string|null, "visualSuggestion": string|null }.',
      'text must include the hook as its opening line.',
    ].join(' ');

    const user = [
      `Brief: ${input.brief}`,
      input.tone ? `Tone: ${input.tone}` : null,
      input.includeFirstComment === false ? 'Do not include a first comment (set it to null).' : null,
      input.includeVisualSuggestion === false ? 'Do not include a visual suggestion (set it to null).' : null,
    ]
      .filter(Boolean)
      .join('\n');

    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: this.model,
        temperature: 0.7,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`OpenAI request failed: HTTP ${res.status}: ${errText}`);
    }

    const body = (await res.json()) as OpenAiChatResponse;
    const raw = body.choices?.[0]?.message?.content;
    if (!raw) throw new Error('OpenAI response did not include content');

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error('OpenAI response was not valid JSON');
    }

    return this.validate(parsed);
  }

  private validate(value: unknown): GeneratedPost {
    if (typeof value !== 'object' || value === null) {
      throw new Error('OpenAI response was not a JSON object');
    }
    const v = value as Record<string, unknown>;
    if (typeof v['text'] !== 'string' || v['text'].trim() === '') {
      throw new Error('OpenAI response missing non-empty "text"');
    }
    return {
      hook: typeof v['hook'] === 'string' ? v['hook'] : v['text'].split('\n')[0]!,
      text: v['text'],
      firstComment: typeof v['firstComment'] === 'string' ? v['firstComment'] : null,
      visualSuggestion: typeof v['visualSuggestion'] === 'string' ? v['visualSuggestion'] : null,
    };
  }
}
