export interface GeneratePostInput {
  brief: string;
  tone?: string;
  includeFirstComment?: boolean;
  includeVisualSuggestion?: boolean;
}

export interface GeneratedPost {
  hook: string;
  text: string;
  firstComment: string | null;
  visualSuggestion: string | null;
}

/**
 * Abstraction over "something that turns a brief into a LinkedIn post".
 * Nothing downstream of this interface should know or care which AI vendor
 * produced the content — and nothing that implements it is ever allowed to
 * publish. Generation and publication are deliberately different objects.
 */
export interface PostGenerator {
  generate(input: GeneratePostInput): Promise<GeneratedPost>;
}
