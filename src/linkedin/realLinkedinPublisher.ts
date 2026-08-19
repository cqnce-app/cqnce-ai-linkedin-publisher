import { env } from '../config/env.js';
import { getToken } from './tokenStore.js';
import type { LinkedInPublisher, PublishPostInput, PublishResult } from './linkedinPublisher.js';

const API_BASE = 'https://api.linkedin.com';

/**
 * Publishes via the official LinkedIn Posts API (`/rest/posts`), the
 * current unified endpoint for creating shares on a member's personal
 * profile or an organization page. Uses only documented, versioned REST
 * endpoints — no scraping, no undocumented/private APIs.
 *
 * Requirements verified against LinkedIn's public API documentation before
 * implementing (see README "LinkedIn API surface used" and "Limitations"
 * for the full list and citations):
 *   - LinkedIn Developer app with the "Share on LinkedIn" product
 *     (grants `w_member_social`) and "Sign In with LinkedIn using OpenID
 *     Connect" (grants `openid profile`, used to resolve the author URN).
 *   - Every request needs `LinkedIn-Version: <YYYYMM>` and
 *     `X-Restli-Protocol-Version: 2.0.0` headers.
 *   - The created post's URN comes back in the `x-restli-id` response
 *     header, not the body.
 *   - Company-page posting needs `w_organization_social` and the
 *     authenticated member to be an admin of that page (Marketing
 *     Developer Platform access may additionally be required depending on
 *     the use case) — not exercised by this demo's default config.
 *   - First-comment publishing uses the Social Actions Comments API
 *     (`/rest/socialActions/{shareUrn}/comments`), which LinkedIn gates
 *     behind additional product access. This implementation attempts it
 *     and degrades gracefully (records the error, does not fail the whole
 *     publish) if the scope isn't granted — see PublishResult.firstCommentError.
 */
export class RealLinkedInPublisher implements LinkedInPublisher {
  async publish(input: PublishPostInput): Promise<PublishResult> {
    const token = getToken(input.linkedinAccountId);
    if (!token) {
      throw new Error(
        `No LinkedIn OAuth token stored for account "${input.linkedinAccountId}". Connect it via GET /auth/linkedin first.`,
      );
    }
    if (!token.personUrn) {
      throw new Error('Stored LinkedIn token is missing the member URN (userinfo lookup never completed).');
    }
    if (new Date(token.expiresAt).getTime() <= Date.now()) {
      throw new Error(
        'LinkedIn access token has expired. LinkedIn only issues refresh tokens under the ' +
          '"Programmatic Refresh Tokens" product; without it, reconnect via GET /auth/linkedin.',
      );
    }

    const author = token.personUrn;
    const headers = this.baseHeaders(token.accessToken);

    let mediaUrn: string | null = null;
    if (input.mediaUrl) {
      mediaUrn = await this.uploadImage(author, input.mediaUrl, headers);
    }

    const body: Record<string, unknown> = {
      author,
      commentary: input.text,
      visibility: 'PUBLIC',
      distribution: {
        feedDistribution: 'MAIN_FEED',
        targetEntities: [],
        thirdPartyDistributionChannels: [],
      },
      lifecycleState: 'PUBLISHED',
      isReshareDisabledByAuthor: false,
    };

    if (mediaUrn) {
      body['content'] = { media: { id: mediaUrn } };
    } else if (input.externalUrl) {
      body['content'] = { article: { source: input.externalUrl } };
    }

    const res = await fetch(`${API_BASE}/rest/posts`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      throw new Error(`LinkedIn post creation failed: HTTP ${res.status}: ${await res.text()}`);
    }

    const postUrn = res.headers.get('x-restli-id');
    if (!postUrn) {
      throw new Error('LinkedIn post creation returned no x-restli-id header; cannot confirm the post URN.');
    }

    const result: PublishResult = {
      linkedinPostId: postUrn,
      linkedinPostUrl: `https://www.linkedin.com/feed/update/${encodeURIComponent(postUrn)}/`,
      firstCommentPublished: false,
      firstCommentError: null,
    };

    if (input.firstComment) {
      try {
        await this.publishFirstComment(postUrn, author, input.firstComment, headers);
        result.firstCommentPublished = true;
      } catch (err) {
        result.firstCommentError = err instanceof Error ? err.message : String(err);
      }
    }

    return result;
  }

  private baseHeaders(accessToken: string): Record<string, string> {
    return {
      Authorization: `Bearer ${accessToken}`,
      'LinkedIn-Version': env.LINKEDIN_API_VERSION,
      'X-Restli-Protocol-Version': '2.0.0',
    };
  }

  private async uploadImage(author: string, mediaUrl: string, headers: Record<string, string>): Promise<string> {
    const initRes = await fetch(`${API_BASE}/rest/images?action=initializeUpload`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ initializeUploadRequest: { owner: author } }),
    });
    if (!initRes.ok) {
      throw new Error(`LinkedIn image upload init failed: HTTP ${initRes.status}: ${await initRes.text()}`);
    }
    const initBody = (await initRes.json()) as { value: { uploadUrl: string; image: string } };

    const imageRes = await fetch(mediaUrl);
    if (!imageRes.ok) {
      throw new Error(`Could not fetch media from ${mediaUrl}: HTTP ${imageRes.status}`);
    }
    const imageBytes = await imageRes.arrayBuffer();

    const uploadRes = await fetch(initBody.value.uploadUrl, {
      method: 'PUT',
      headers: { Authorization: headers['Authorization']! },
      body: Buffer.from(imageBytes),
    });
    if (!uploadRes.ok) {
      throw new Error(`LinkedIn image binary upload failed: HTTP ${uploadRes.status}`);
    }

    return initBody.value.image;
  }

  private async publishFirstComment(
    postUrn: string,
    author: string,
    text: string,
    headers: Record<string, string>,
  ): Promise<void> {
    const encoded = encodeURIComponent(postUrn);
    const res = await fetch(`${API_BASE}/rest/socialActions/${encoded}/comments`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify({ actor: author, message: { text } }),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}: ${await res.text()}`);
    }
  }
}
