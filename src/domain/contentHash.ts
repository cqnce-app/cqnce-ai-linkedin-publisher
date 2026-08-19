import { createHash } from 'node:crypto';
import type { ActionContent, MediaType } from './types.js';

/**
 * Deterministic JSON canonicalization: object keys sorted recursively,
 * arrays preserved in order. Matches the informal "canonicalJson" used
 * throughout the cQnce integration examples.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeysDeep(value));
}

function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortKeysDeep);
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const sorted: Record<string, unknown> = {};
    for (const [k, v] of entries) sorted[k] = sortKeysDeep(v);
    return sorted;
  }
  return value;
}

export interface ContentHashInput {
  linkedinAccountId: string;
  text: string;
  firstComment?: string | null;
  mediaUrl?: string | null;
  mediaType?: MediaType;
  externalUrl?: string | null;
}

/**
 * Computes the exact-action-binding hash: SHA-256 of the canonical JSON of
 * every field that will actually be sent to LinkedIn. Anything not included
 * here is, by definition, not part of the authorized action.
 */
export function computeContentHash(input: ContentHashInput): string {
  const action: ActionContent = {
    action: 'linkedin.publish',
    linkedinAccount: input.linkedinAccountId,
    text: input.text,
    firstComment: input.firstComment ?? null,
    media: { type: input.mediaType ?? 'NONE', url: input.mediaUrl ?? null },
    externalUrl: input.externalUrl ?? null,
  };
  return createHash('sha256').update(canonicalJson(action)).digest('hex');
}

export function shortHash(hash: string, length = 12): string {
  return hash.slice(0, length);
}
