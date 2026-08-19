import { describe, it, expect } from 'vitest';
import { computeContentHash } from '../src/domain/contentHash.js';

const base = {
  linkedinAccountId: 'acct-1',
  text: 'Hello world',
  firstComment: 'A first comment',
  mediaUrl: null,
  mediaType: 'NONE' as const,
  externalUrl: 'https://example.com',
};

describe('computeContentHash', () => {
  it('is deterministic for identical content', () => {
    expect(computeContentHash(base)).toBe(computeContentHash({ ...base }));
  });

  it('changes when the text changes', () => {
    const other = computeContentHash({ ...base, text: 'Goodbye world' });
    expect(other).not.toBe(computeContentHash(base));
  });

  it('changes when the linkedin account changes', () => {
    const other = computeContentHash({ ...base, linkedinAccountId: 'acct-2' });
    expect(other).not.toBe(computeContentHash(base));
  });

  it('changes when media is added', () => {
    const withMedia = computeContentHash({ ...base, mediaUrl: 'https://example.com/img.png', mediaType: 'IMAGE' });
    expect(withMedia).not.toBe(computeContentHash(base));
  });

  it('changes when the first comment changes', () => {
    const other = computeContentHash({ ...base, firstComment: 'A different comment' });
    expect(other).not.toBe(computeContentHash(base));
  });

  it('changes when the external link changes', () => {
    const other = computeContentHash({ ...base, externalUrl: 'https://example.com/other' });
    expect(other).not.toBe(computeContentHash(base));
  });

  it('is independent of key insertion order (canonical JSON)', () => {
    const a = computeContentHash({ text: 'X', linkedinAccountId: 'a', firstComment: null, mediaUrl: null, externalUrl: null });
    const b = computeContentHash({ linkedinAccountId: 'a', externalUrl: null, mediaUrl: null, firstComment: null, text: 'X' });
    expect(a).toBe(b);
  });

  it('produces a 64-character lowercase hex sha256 digest', () => {
    const hash = computeContentHash(base);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
  });
});
