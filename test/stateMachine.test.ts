import { describe, it, expect } from 'vitest';
import { canTransition, assertTransition, isEditable, InvalidTransitionError } from '../src/domain/stateMachine.js';

describe('draft state machine', () => {
  it('allows the documented happy path', () => {
    expect(canTransition('DRAFT', 'READY_FOR_APPROVAL')).toBe(true);
    expect(canTransition('READY_FOR_APPROVAL', 'APPROVAL_PENDING')).toBe(true);
    expect(canTransition('APPROVAL_PENDING', 'APPROVED')).toBe(true);
    expect(canTransition('APPROVED', 'PUBLISHING')).toBe(true);
    expect(canTransition('PUBLISHING', 'PUBLISHED')).toBe(true);
  });

  it('allows APPROVAL_PENDING to resolve to REJECTED or EXPIRED', () => {
    expect(canTransition('APPROVAL_PENDING', 'REJECTED')).toBe(true);
    expect(canTransition('APPROVAL_PENDING', 'EXPIRED')).toBe(true);
  });

  it('cannot publish directly from DRAFT', () => {
    expect(canTransition('DRAFT', 'PUBLISHING')).toBe(false);
    expect(() => assertTransition('DRAFT', 'PUBLISHING')).toThrow(InvalidTransitionError);
  });

  it('cannot publish directly from APPROVAL_PENDING', () => {
    expect(canTransition('APPROVAL_PENDING', 'PUBLISHING')).toBe(false);
  });

  it('a PUBLISHED draft has no further transitions', () => {
    expect(canTransition('PUBLISHED', 'DRAFT')).toBe(false);
    expect(canTransition('PUBLISHED', 'PUBLISHING')).toBe(false);
  });

  it('REJECTED/EXPIRED/PUBLISH_FAILED can only go back to DRAFT, not straight to APPROVED', () => {
    expect(canTransition('REJECTED', 'DRAFT')).toBe(true);
    expect(canTransition('REJECTED', 'APPROVED')).toBe(false);
    expect(canTransition('EXPIRED', 'DRAFT')).toBe(true);
    expect(canTransition('EXPIRED', 'APPROVED')).toBe(false);
    expect(canTransition('PUBLISH_FAILED', 'DRAFT')).toBe(true);
    expect(canTransition('PUBLISH_FAILED', 'PUBLISHING')).toBe(false);
  });

  it('editing is only allowed in DRAFT and READY_FOR_APPROVAL', () => {
    expect(isEditable('DRAFT')).toBe(true);
    expect(isEditable('READY_FOR_APPROVAL')).toBe(true);
    expect(isEditable('APPROVAL_PENDING')).toBe(false);
    expect(isEditable('APPROVED')).toBe(false);
    expect(isEditable('PUBLISHED')).toBe(false);
  });
});
