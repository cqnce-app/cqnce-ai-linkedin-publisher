export interface PublishPostInput {
  linkedinAccountId: string;
  text: string;
  firstComment: string | null;
  externalUrl: string | null;
  mediaUrl: string | null;
  /** Caller-supplied idempotency key. A real publisher must not create two
   *  posts for the same key even if called twice. */
  idempotencyKey: string;
}

export interface PublishResult {
  linkedinPostId: string;
  linkedinPostUrl: string | null;
  firstCommentPublished: boolean;
  firstCommentError: string | null;
}

/**
 * The only thing in this codebase allowed to call the outside world with
 * "publish" intent. Nothing upstream of this interface (AI generator,
 * draft service, UI) is permitted to call LinkedIn directly — every path
 * to LinkedIn goes through here, and every call here requires an already
 *-verified, APPROVED authorization (enforced by publishService, not by
 * this interface itself — see src/services/publishService.ts).
 */
export interface LinkedInPublisher {
  publish(input: PublishPostInput): Promise<PublishResult>;
}
