import { z } from 'zod';

const nullableString = () => z.string().max(10_000).nullable().optional();

export const generateDraftSchema = z.object({
  brief: z.string().min(1).max(4000),
  title: nullableString(),
  tone: z.string().max(200).optional(),
  externalUrl: z.string().url().nullable().optional(),
  mediaUrl: z.string().url().nullable().optional(),
  linkedinAccountId: z.string().max(200).optional(),
  includeFirstComment: z.boolean().optional(),
  includeVisualSuggestion: z.boolean().optional(),
});

export const createDraftSchema = z.object({
  title: nullableString(),
  text: z.string().min(1).max(8000),
  firstComment: nullableString(),
  externalUrl: z.string().url().nullable().optional(),
  mediaUrl: z.string().url().nullable().optional(),
  linkedinAccountId: z.string().max(200).optional(),
});

export const updateDraftSchema = z.object({
  title: nullableString(),
  text: z.string().min(1).max(8000).optional(),
  firstComment: nullableString(),
  externalUrl: z.string().url().nullable().optional(),
  mediaUrl: z.string().url().nullable().optional(),
  linkedinAccountId: z.string().max(200).optional(),
});

export const mockDecisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  approvedBy: z.string().min(1).max(200).default('demo-reviewer@cqnce.app'),
  reason: z.string().max(1000).optional(),
});
