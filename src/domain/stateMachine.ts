import type { DraftStatus } from './types.js';

/**
 * Explicit allow-list of valid Draft transitions. Anything not listed here
 * is illegal, no matter which service or route tries to perform it.
 *
 *   DRAFT -> READY_FOR_APPROVAL -> APPROVAL_PENDING -> APPROVED -> PUBLISHING -> PUBLISHED
 *                                        |                              |
 *                                        +-> REJECTED                   +-> PUBLISH_FAILED
 *                                        +-> EXPIRED
 *
 * Editing content is only allowed from DRAFT and READY_FOR_APPROVAL. Any
 * edit made while APPROVAL_PENDING or later must go through
 * `reopenForEditing`, which forces the draft back to DRAFT and invalidates
 * any outstanding authorization — there is no in-place edit path past that
 * point.
 */
const TRANSITIONS: Record<DraftStatus, DraftStatus[]> = {
  DRAFT: ['READY_FOR_APPROVAL'],
  READY_FOR_APPROVAL: ['DRAFT', 'APPROVAL_PENDING'],
  APPROVAL_PENDING: ['APPROVED', 'REJECTED', 'EXPIRED', 'DRAFT'],
  APPROVED: ['PUBLISHING', 'DRAFT'],
  REJECTED: ['DRAFT'],
  EXPIRED: ['DRAFT'],
  PUBLISHING: ['PUBLISHED', 'PUBLISH_FAILED'],
  PUBLISHED: [],
  PUBLISH_FAILED: ['DRAFT'],
};

export class InvalidTransitionError extends Error {
  constructor(from: DraftStatus, to: DraftStatus) {
    super(`Invalid draft transition: ${from} -> ${to}`);
    this.name = 'InvalidTransitionError';
  }
}

export function canTransition(from: DraftStatus, to: DraftStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertTransition(from: DraftStatus, to: DraftStatus): void {
  if (!canTransition(from, to)) {
    throw new InvalidTransitionError(from, to);
  }
}

/** Editing text/media/links is only ever allowed in these statuses. */
export const EDITABLE_STATUSES: readonly DraftStatus[] = ['DRAFT', 'READY_FOR_APPROVAL'];

export function isEditable(status: DraftStatus): boolean {
  return EDITABLE_STATUSES.includes(status);
}

/** Publishing may only be attempted from APPROVED (via the PUBLISHING transition). */
export function canPublish(status: DraftStatus): boolean {
  return status === 'APPROVED';
}
