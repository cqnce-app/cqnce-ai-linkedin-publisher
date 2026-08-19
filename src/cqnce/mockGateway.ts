import { randomUUID, createHmac } from 'node:crypto';
import type { CqnceGateway, CqnceRequestStatus, CqnceStatusResult, CqnceSubmitInput, CqnceSubmitResult } from './gateway.js';

interface StoredRequest {
  requestId: string;
  payload: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  callbackUrl?: string;
  status: CqnceRequestStatus;
  approvedBy?: string;
  approvedAt?: string;
  decision?: Record<string, unknown>;
}

/**
 * In-process stand-in for the cQnce backend. Nothing here talks to the
 * network except the outgoing webhook call, which is delivered to THIS
 * app's own `/webhooks/cqnce` endpoint with a real HMAC signature — so the
 * exact same verification, replay-protection and idempotency code runs in
 * mock mode as in production. This is what makes `CQNCE_MODE=mock` a
 * faithful demo rather than a stub.
 *
 * `simulateDecision` stands in for "a human approved/rejected on the cQnce
 * mobile app" and is only reachable from the demo UI / mock-only API route.
 */
export class MockCqnceGateway implements CqnceGateway {
  private readonly requests = new Map<string, StoredRequest>();

  constructor(private readonly webhookSecret: string) {}

  async submitRequest(input: CqnceSubmitInput): Promise<CqnceSubmitResult> {
    const requestId = `mock_req_${randomUUID()}`;
    this.requests.set(requestId, {
      requestId,
      payload: input.payload,
      metadata: input.metadata,
      callbackUrl: input.callbackUrl,
      status: 'PENDING',
    });
    return { requestId, status: 'PENDING' };
  }

  async getRequestStatus(requestId: string): Promise<CqnceStatusResult> {
    const req = this.requireRequest(requestId);
    return {
      requestId,
      status: req.status,
      approvedBy: req.approvedBy,
      approvedAt: req.approvedAt,
      decision: req.decision,
    };
  }

  async cancelRequest(requestId: string): Promise<void> {
    const req = this.requireRequest(requestId);
    if (req.status === 'PENDING') req.status = 'CANCELLED';
  }

  listPending(): StoredRequest[] {
    return [...this.requests.values()].filter((r) => r.status === 'PENDING');
  }

  /**
   * Demo-only entry point standing in for a human decision made on the
   * cQnce mobile app (biometric approval / rejection). Flips the request's
   * status and delivers a signed webhook to this app's own callback URL,
   * exactly as the real cQnce backend would.
   */
  async simulateDecision(
    requestId: string,
    decision: 'APPROVED' | 'REJECTED',
    approvedBy: string,
    reason?: string,
  ): Promise<void> {
    const req = this.requireRequest(requestId);
    if (req.status !== 'PENDING') {
      throw new Error(`Request ${requestId} is not pending (status=${req.status})`);
    }
    req.status = decision;
    req.approvedBy = approvedBy;
    req.approvedAt = new Date().toISOString();
    req.decision = {
      approvedBy,
      approvedAt: req.approvedAt,
      method: 'mock-biometric',
      ...(decision === 'REJECTED' ? { reason: reason ?? 'Rejected by reviewer in mock mode' } : {}),
    };

    if (req.callbackUrl) {
      await this.deliverWebhook(req, decision);
    }
  }

  private async deliverWebhook(req: StoredRequest, decision: 'APPROVED' | 'REJECTED'): Promise<void> {
    const body = JSON.stringify({
      event: decision === 'APPROVED' ? 'request.approved' : 'request.rejected',
      requestId: req.requestId,
      status: decision,
      decision: req.decision,
      timestamp: new Date().toISOString(),
    });
    const signature = `sha256=${createHmac('sha256', this.webhookSecret).update(body).digest('hex')}`;

    try {
      await fetch(req.callbackUrl!, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-cQnce-Signature': signature },
        body,
      });
    } catch (err) {
      console.error(`[mock-cqnce] failed to deliver webhook for ${req.requestId}:`, err);
    }
  }

  private requireRequest(requestId: string): StoredRequest {
    const req = this.requests.get(requestId);
    if (!req) throw new Error(`Unknown mock cQnce request: ${requestId}`);
    return req;
  }
}
