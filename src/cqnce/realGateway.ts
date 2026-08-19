import { CqnceClient } from '@cqnce/sdk';
import type { CqnceGateway, CqnceRequestStatus, CqnceStatusResult, CqnceSubmitInput, CqnceSubmitResult } from './gateway.js';

/**
 * Wraps the official @cqnce/sdk client. We deliberately use the published
 * SDK rather than hand-rolling fetch calls, per the integration rule:
 * "if an official SDK exists, use it instead of reimplementing the API."
 */
export class RealCqnceGateway implements CqnceGateway {
  private readonly client: CqnceClient;

  constructor(baseUrl: string, apiKey: string) {
    this.client = new CqnceClient({ baseUrl, projectApiKey: apiKey });
  }

  async submitRequest(input: CqnceSubmitInput): Promise<CqnceSubmitResult> {
    const result = await this.client.submitRequest({
      payload: input.payload,
      metadata: input.metadata,
      callbackUrl: input.callbackUrl,
    });
    return {
      requestId: String(result['requestId']),
      status: (result['status'] as CqnceRequestStatus) ?? 'PENDING',
    };
  }

  async getRequestStatus(requestId: string): Promise<CqnceStatusResult> {
    const result = await this.client.getRequestStatus(requestId);
    return {
      requestId,
      status: (result['status'] as CqnceRequestStatus) ?? 'PENDING',
      approvedBy: typeof result['approvedBy'] === 'string' ? result['approvedBy'] : undefined,
      approvedAt: typeof result['approvedAt'] === 'string' ? result['approvedAt'] : undefined,
      decision: (result['decision'] as Record<string, unknown>) ?? undefined,
      signedDecision: typeof result['signedDecision'] === 'string' ? result['signedDecision'] : undefined,
    };
  }

  async cancelRequest(requestId: string): Promise<void> {
    await this.client.cancelRequest(requestId);
  }
}
