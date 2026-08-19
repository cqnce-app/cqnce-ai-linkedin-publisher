/**
 * Everything this app needs from cQnce, reduced to a small interface so the
 * rest of the codebase never talks to HTTP or an SDK directly. Backed by
 * either the real cQnce API (via the official @cqnce/sdk) or an in-process
 * mock — see realGateway.ts and mockGateway.ts.
 *
 * This mirrors the real cQnce API 1:1 (POST /v1/requests, GET
 * /v1/requests/:id/status, POST /v1/requests/:id/cancel) as documented in
 * the official TypeScript SDK (@cqnce/sdk) and MCP server
 * (@cqnce/mcp-server) source — see README "cQnce API surface used" for the
 * exact endpoints, auth headers and gaps found during integration.
 */
export type CqnceRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED' | 'CANCELLED';

export interface CqnceSubmitInput {
  /** Structured, human-readable description of the exact action to authorize. */
  payload: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  callbackUrl?: string;
}

export interface CqnceSubmitResult {
  requestId: string;
  status: CqnceRequestStatus;
}

export interface CqnceStatusResult {
  requestId: string;
  status: CqnceRequestStatus;
  approvedBy?: string;
  approvedAt?: string;
  decision?: Record<string, unknown>;
  signedDecision?: string;
}

export interface CqnceGateway {
  submitRequest(input: CqnceSubmitInput): Promise<CqnceSubmitResult>;
  getRequestStatus(requestId: string): Promise<CqnceStatusResult>;
  cancelRequest(requestId: string): Promise<void>;
}
