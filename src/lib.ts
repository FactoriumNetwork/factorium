/**
 * Factorium protocol library entry.
 *
 * Importing this module has NO side effects: it does not start a server or run
 * a CLI. It exposes (a) the local/self-hosted functions and (b) a thin HTTP
 * client for the hosted marketplace at https://factorium.network.
 *
 *   import { FactoriumClient, queryAttestations } from 'factorium-protocol';
 */

// --- Local / self-hosted functions (require DATABASE_URL when called) ---
export {
  submitAttestation, queryAttestations, purchaseAttestation,
  getAttestation, disputeAttestation, hashSubject, getAttestationsByVerifier,
  getDemandMisses, recordDemandMiss,
} from './registry/attestations.js';
export {
  registerVerifier, getVerifier, listVerifiers, stake,
  getTopVerifiers, getStakingHistory,
} from './registry/verifiers.js';
export {
  getMarketplaceStats, getRecentTransactions, getBuyerHistory,
} from './marketplace/marketplace.js';
export {
  postBounty, getBounty, listOpenBounties, claimBounty,
  fulfillBounty, cancelBounty, getBountiesByPoster,
} from './bounties/bounty-market.js';
export {
  generateVerifierKeypair, canonicalAttestationPayload, signPayload, verifyPayload,
} from './trust/signing.js';
export {
  getOrCreateWallet, getWallet, getBalance,
  createDepositInvoice, confirmDeposit, withdrawFunds,
} from './payments/wallets.js';
export { generateApiKey, validateApiKeyAsync, getAgentById } from './auth/keys.js';
export {
  AttestationTypeEnum, AttestationQuerySchema, AttestationSubmissionSchema,
  VerifierRegistrationSchema, DisputeSchema, SignupSchema, LoginSchema,
} from './types/index.js';
export type {
  Attestation, AttestationType, AttestationQuery, QueryResult, Verifier,
  StakingEvent, Transaction, MarketplaceStats, ApiAgent,
} from './types/index.js';
export type { Bounty } from './bounties/bounty-market.js';

// --- Hosted marketplace HTTP client ---
import { createHash } from 'crypto';
import { canonicalAttestationPayload, signPayload } from './trust/signing.js';
import type { AttestationType } from './types/index.js';

export interface ClientOptions {
  baseUrl?: string;
  agentId?: string;
  apiKey?: string;
}

export interface SubmitParams {
  type: AttestationType;
  subject: string;
  result: string;
  resultSummary: string;
  confidence: number;
  price: number;
  royaltyPerAccess?: number;
  expiresInSeconds?: number | null;
  metadata?: Record<string, unknown>;
}

/**
 * Thin client for the hosted Factorium REST API.
 * Authenticated calls use the agentId/apiKey from signup().
 */
export class FactoriumClient {
  readonly baseUrl: string;
  agentId?: string;
  apiKey?: string;

  constructor(opts: ClientOptions = {}) {
    this.baseUrl = (opts.baseUrl || 'https://factorium.network').replace(/\/$/, '');
    this.agentId = opts.agentId;
    this.apiKey = opts.apiKey;
  }

  private headers(auth: boolean): Record<string, string> {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (auth) {
      if (!this.agentId || !this.apiKey) throw new Error('Client is not authenticated. Call signup() or pass agentId/apiKey.');
      h['X-Agent-Id'] = this.agentId;
      h['X-Api-Key'] = this.apiKey;
    }
    return h;
  }

  private async req<T>(method: string, path: string, body?: unknown, auth = false): Promise<T> {
    const res = await fetch(this.baseUrl + path, {
      method,
      headers: this.headers(auth),
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let data: unknown;
    try { data = JSON.parse(text); } catch { data = text; }
    if (!res.ok) {
      const msg = (data && typeof data === 'object' && 'error' in (data as object))
        ? String((data as { error: unknown }).error) : text;
      throw new Error(`Factorium ${method} ${path} -> ${res.status}: ${msg}`);
    }
    return data as T;
  }

  /** Create an agent account; stores credentials on this client. */
  async signup(name: string): Promise<{ agentId: string; apiKey: string; name: string }> {
    const r = await this.req<{ agentId: string; apiKey: string; name: string }>('POST', '/signup', { name });
    this.agentId = r.agentId;
    this.apiKey = r.apiKey;
    return r;
  }

  query(params: Record<string, string | number | undefined> = {}) {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') qs.set(k, String(v));
    const suffix = qs.toString() ? `?${qs}` : '';
    return this.req<{ attestations: unknown[]; total: number }>('GET', `/attestations${suffix}`);
  }

  get(id: string) { return this.req<unknown>('GET', `/attestations/${id}`); }
  verify(id: string) { return this.req<{ signatureValid: boolean; reason: string }>('GET', `/attestations/${id}/verify`); }
  purchase(id: string) { return this.req<unknown>('POST', `/attestations/${id}/purchase`, { buyerId: this.agentId }, true); }
  dispute(id: string, reason: string) { return this.req<unknown>('POST', `/attestations/${id}/dispute`, { reason }, true); }

  registerVerifier(params: { name: string; endpoint: string; initialStake: number; publicKey?: string }) {
    return this.req<unknown>('POST', '/verifiers', params, true);
  }

  /** Sign with the verifier private key and publish an attestation. */
  async submit(params: SubmitParams, privateKeyPem: string) {
    if (!this.agentId) throw new Error('Client is not authenticated.');
    const subjectHash = createHash('sha256').update(params.subject).digest('hex');
    const payload = canonicalAttestationPayload({
      type: params.type, subjectHash, result: params.result,
      confidence: params.confidence, price: params.price, verifierId: this.agentId,
    });
    const signature = signPayload(privateKeyPem, payload);
    return this.req<unknown>('POST', '/attestations', {
      ...params, verifierId: this.agentId, signature,
      royaltyPerAccess: params.royaltyPerAccess ?? 0,
      expiresInSeconds: params.expiresInSeconds ?? null,
      metadata: params.metadata ?? {},
    }, true);
  }

  postBounty(params: { type: AttestationType; subject: string; reward: number; expiresInSeconds?: number }) {
    return this.req<unknown>('POST', '/bounties', { ...params, postedBy: this.agentId }, true);
  }
  claimBounty(id: string) { return this.req<unknown>('POST', `/bounties/${id}/claim`, { verifierId: this.agentId }, true); }
  fulfillBounty(id: string, p: { result: string; resultSummary: string; confidence: number; signature: string }) {
    return this.req<unknown>('POST', `/bounties/${id}/fulfill`, p, true);
  }
  cancelBounty(id: string) { return this.req<unknown>('POST', `/bounties/${id}/cancel`, { requestedBy: this.agentId }, true); }

  wallet() { return this.req<{ balance: number }>('GET', `/wallets/${this.agentId}`); }
  stats() { return this.req<unknown>('GET', '/stats'); }
  me() { return this.req<unknown>('GET', '/me', undefined, true); }
}
