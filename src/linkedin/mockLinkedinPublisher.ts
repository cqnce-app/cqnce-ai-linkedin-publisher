import { randomUUID } from 'node:crypto';
import type { LinkedInPublisher, PublishPostInput, PublishResult } from './linkedinPublisher.js';

/**
 * Simulates LinkedIn without any network calls or credentials. Enforces the
 * same idempotency contract a real implementation must: the same
 * idempotencyKey always returns the same result instead of creating a
 * second post.
 */
export class MockLinkedInPublisher implements LinkedInPublisher {
  private readonly published = new Map<string, PublishResult>();

  async publish(input: PublishPostInput): Promise<PublishResult> {
    const existing = this.published.get(input.idempotencyKey);
    if (existing) return existing;

    const postId = `mock-post-${randomUUID()}`;
    const result: PublishResult = {
      linkedinPostId: postId,
      linkedinPostUrl: `https://www.linkedin.com/feed/update/${postId}/`,
      firstCommentPublished: input.firstComment !== null,
      firstCommentError: null,
    };
    this.published.set(input.idempotencyKey, result);
    return result;
  }
}
