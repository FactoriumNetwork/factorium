import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  Tool,
} from '@modelcontextprotocol/sdk/types.js';
import { randomUUID } from 'crypto';
import {
  submitAttestation,
  queryAttestations,
  purchaseAttestation,
  getAttestation,
  disputeAttestation,
  hashSubject,
  getDemandMisses,
} from '../registry/attestations.js';
import {
  registerVerifier,
  getVerifier,
  listVerifiers,
  stake,
  slash,
  getTopVerifiers,
} from '../registry/verifiers.js';
import { getMarketplaceStats } from '../marketplace/marketplace.js';
import { canonicalAttestationPayload, verifyPayload } from '../trust/signing.js';
import {
  AttestationSubmissionSchema,
  VerifierRegistrationSchema,
  AttestationQuerySchema,
  DisputeSchema,
} from '../types/index.js';
import {
  getOrCreateWallet,
  getWallet,
  createDepositInvoice,
  confirmDeposit,
  withdrawFunds,
} from '../payments/wallets.js';
import { isLightningConfigured } from '../payments/provider.js';
import { validateApiKeyAsync, generateApiKey } from '../auth/keys.js';
import { onboardAgent } from '../onboarding/agent-onboard.js';
import { isX402Enabled, getX402ResourceServer, getX402Network, getX402PayTo } from '../payments/x402.js';
import { createPaymentWrapper, type MCPToolCallback } from '@x402/mcp';

const TOOLS: Tool[] = [
  {
    name: 'create_account',
    description:
      'Create a Factorium agent account and return your agentId + apiKey. Account creation is free; a one-time trial credit grant may be awarded from a capped pool (currently exhausted). Call this first if you do not have credentials; every write tool needs them.',
    inputSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Display name for your agent (e.g. "My Audit Agent")',
        },
      },
      required: ['name'],
    },
  },
  {
    name: 'query_attestation',
    description:
      'Search the attestation marketplace for existing verifications. Use before re-running expensive compute. Returns attestations sorted by confidence and price. A search for a subject with no match is recorded on the unmet-demand board (see get_unmet_demand) so verifiers can fulfil it.',
    inputSchema: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          description:
            'Attestation type: content-authenticity, identity-verification, document-validation, deepfake-detection, code-audit, fact-check, or custom',
        },
        subject: {
          type: 'string',
          description: 'The subject to search for (URL, hash, identifier, content)',
        },
        subjectHash: {
          type: 'string',
          description: 'Pre-computed SHA-256 hash of the subject',
        },
        verifierId: {
          type: 'string',
          description: 'Filter by specific verifier ID',
        },
        minConfidence: {
          type: 'number',
          description: 'Minimum confidence score (0-1)',
        },
        maxPrice: {
          type: 'number',
          description: 'Maximum price in sats',
        },
        limit: { type: 'number', description: 'Max results (default 50)' },
      },
    },
  },
  {
    name: 'buy_attestation',
    description:
      'Purchase access to a verified attestation. Transfers payment to the verifier minus 10% marketplace fee. Returns the full attestation data.',
    inputSchema: {
      type: 'object',
      properties: {
        attestationId: {
          type: 'string',
          description: 'The ID of the attestation to purchase',
        },
        buyerId: {
          type: 'string',
          description: 'Your agent/buyer identifier',
        },
        apiKey: {
          type: 'string',
          description: 'Your API key from POST /signup. Required to authorize spending this agent\'s credits.',
        },
      },
      required: ['attestationId', 'buyerId', 'apiKey'],
    },
  },
  {
    name: 'register_verifier',
    description:
      'Register your authenticated agent as a verifier. Zero stake supports free, price-0 publishing. Positive stake is locked from your trial credits or deposited cash and must cover at least 10x the listing price.',
    inputSchema: {
      type: 'object',
      properties: {
        agentId: { type: 'string', description: 'Your agent ID from create_account' },
        apiKey: { type: 'string', description: 'Your API key from create_account' },
        name: { type: 'string', description: 'Verifier name' },
        endpoint: {
          type: 'string',
          description: 'Verifier API endpoint for verification requests',
        },
        publicKey: {
          type: 'string',
          description:
            'PEM-encoded ed25519 public key for signature verification. If omitted, the server generates a keypair and returns the private key exactly once.',
        },
        initialStake: {
          type: 'number',
          description: 'Whole sats to lock from your wallet; use 0 for free, price-0 publishing',
        },
      },
      required: ['agentId', 'apiKey', 'name', 'endpoint', 'initialStake'],
    },
  },
  {
    name: 'submit_attestation',
    description:
      'Submit a signed attestation. Price-0 publishing needs no stake; paid listings require wallet-backed stake of at least 10x price.',
    inputSchema: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          description:
            'Attestation type: content-authenticity, identity-verification, document-validation, deepfake-detection, code-audit, fact-check, or custom',
        },
        subject: {
          type: 'string',
          description: 'What is being attested (URL, hash, text identifier)',
        },
        result: {
          type: 'string',
          description: 'The full verification result (JSON string or structured data)',
        },
        resultSummary: {
          type: 'string',
          description: 'Short summary of the result (max 500 chars)',
        },
        confidence: {
          type: 'number',
          description: 'Confidence score 0-1',
        },
        verifierId: {
          type: 'string',
          description: 'Your verifier ID',
        },
        price: {
          type: 'number',
          description: 'Price in sats per access',
        },
        signature: {
          type: 'string',
          description:
            'Base64 ed25519 signature over the canonical attestation payload (JSON with sorted keys: confidence, price, result, subjectHash, type, verifierId)',
        },
        royaltyPerAccess: {
          type: 'number',
          description: 'Ongoing royalty per access (default 0, max 10% of price)',
        },
        expiresInSeconds: {
          type: 'number',
          description: 'Seconds until this attestation expires (null = never)',
        },
        metadata: {
          type: 'object',
          description: 'Additional metadata about the attestation',
        },
      },
      required: ['type', 'subject', 'result', 'resultSummary', 'confidence', 'verifierId', 'price', 'signature'],
    },
  },
  {
    name: 'check_verifier_reputation',
    description:
      'Check the reputation and stake of a verifier before trusting their attestations.',
    inputSchema: {
      type: 'object',
      properties: {
        verifierId: {
          type: 'string',
          description: 'Verifier ID to check',
        },
      },
      required: ['verifierId'],
    },
  },
  {
    name: 'list_verifiers',
    description:
      'List all active verifiers on the marketplace, sorted by reputation score.',
    inputSchema: {
      type: 'object',
      properties: {
        limit: {
          type: 'number',
          description: 'Max results (default 50)',
        },
      },
    },
  },
  {
    name: 'dispute_attestation',
    description:
      'File a dispute against an attestation you believe is incorrect. Successful disputes reduce verifier reputation and may slash their stake.',
    inputSchema: {
      type: 'object',
      properties: {
        attestationId: {
          type: 'string',
          description: 'The ID of the attestation to dispute',
        },
        reason: {
          type: 'string',
          description: 'Reason for the dispute',
        },
        evidence: {
          type: 'string',
          description: 'Supporting evidence for the dispute',
        },
        agentId: {
          type: 'string',
          description: 'Your agent ID (a registered marketplace participant)',
        },
        apiKey: {
          type: 'string',
          description: 'Your API key from POST /signup',
        },
      },
      required: ['attestationId', 'reason', 'agentId', 'apiKey'],
    },
  },
  {
    name: 'get_marketplace_stats',
    description:
      'Get overall marketplace statistics: total attestations, verifiers, transaction volume, fees collected, and top verifiers.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'create_deposit_invoice',
    description:
      'Create a Lightning Network invoice to deposit funds into your marketplace wallet. Returns a BOLT11 invoice. Pay it with any Lightning wallet.',
    inputSchema: {
      type: 'object',
      properties: {
        ownerId: {
          type: 'string',
          description: 'Your verifier or buyer ID',
        },
        ownerType: {
          type: 'string',
          description: "'verifier' or 'buyer'",
        },
        amount: {
          type: 'number',
          description: 'Amount in satoshis to deposit',
        },
        memo: {
          type: 'string',
          description: 'Description for the deposit',
        },
        apiKey: {
          type: 'string',
          description: 'Your API key from POST /signup',
        },
      },
      required: ['ownerId', 'ownerType', 'amount', 'memo', 'apiKey'],
    },
  },
  {
    name: 'confirm_deposit',
    description:
      'Confirm a Lightning deposit has been paid. Credits funds to your wallet balance.',
    inputSchema: {
      type: 'object',
      properties: {
        paymentHash: {
          type: 'string',
          description: 'The payment hash from create_deposit_invoice',
        },
      },
      required: ['paymentHash'],
    },
  },
  {
    name: 'check_balance',
    description: 'Check your wallet balance in the marketplace.',
    inputSchema: {
      type: 'object',
      properties: {
        ownerId: {
          type: 'string',
          description: 'Your verifier or buyer ID',
        },
        apiKey: {
          type: 'string',
          description: 'Your API key from POST /signup',
        },
      },
      required: ['ownerId', 'apiKey'],
    },
  },
  {
    name: 'withdraw_funds',
    description:
      'Withdraw earnings to an external Lightning wallet. Provide a BOLT11 invoice.',
    inputSchema: {
      type: 'object',
      properties: {
        ownerId: {
          type: 'string',
          description: 'Your verifier or buyer ID',
        },
        invoice: {
          type: 'string',
          description: 'A Lightning Network invoice (BOLT11) from your wallet',
        },
        amount: {
          type: 'number',
          description: 'Amount in sats to withdraw (must match the invoice)',
        },
        apiKey: {
          type: 'string',
          description: 'Your API key from POST /signup',
        },
      },
      required: ['ownerId', 'invoice', 'amount', 'apiKey'],
    },
  },
  {
    name: 'get_unmet_demand',
    description:
      'List subjects buyers asked for that nobody has published yet, ranked by request count. Read-only, no auth. Use this to find work worth publishing as a verifier.',
    inputSchema: {
      type: 'object',
      properties: {
        type: {
          type: 'string',
          description: 'Optional attestation type filter, e.g. "code-audit"',
        },
        limit: { type: 'number', description: 'Max results (default 25, max 100)' },
      },
    },
  },
];

/**
 * MCP calls arrive without HTTP auth headers, so money-moving tools take the
 * caller's agentId + apiKey explicitly and verify them here. Without this an
 * anonymous caller could spend or withdraw any agent's credits by guessing an
 * ID.
 */
async function requireAgent(agentId: string | undefined, apiKey: string | undefined): Promise<void> {
  if (!agentId || !apiKey) {
    throw new Error('Authentication required: pass agentId (or ownerId) plus the apiKey returned by POST /signup.');
  }
  const agent = await validateApiKeyAsync(agentId, apiKey);
  if (!agent) {
    throw new Error('Invalid credentials: agentId and apiKey do not match a registered agent.');
  }
}

// x402-gated variant of the query_attestation handler. Built lazily on first
// use because building payment requirements needs the facilitator's supported
// kinds (a network call via resourceServer.initialize()).
let paidQueryHandlerPromise: Promise<MCPToolCallback> | null = null;

function getPaidQueryAttestationHandler(): Promise<MCPToolCallback> {
  if (!paidQueryHandlerPromise) {
    paidQueryHandlerPromise = (async () => {
      const server = getX402ResourceServer();
      await server.initialize();
      const accepts = await server.buildPaymentRequirements({
        scheme: 'exact',
        network: getX402Network(),
        payTo: getX402PayTo(),
        price: '$0.001',
      });
      const paid = createPaymentWrapper(server, {
        accepts,
        resource: {
          description: 'Search the attestation marketplace for existing verifications',
          mimeType: 'application/json',
        },
      });
      return paid(async (args) => {
        const validated = AttestationQuerySchema.parse(args ?? {});
        const result = await queryAttestations(validated);
        return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
      });
    })();
    // If the facilitator is unreachable, don't cache the rejection — retry next call.
    paidQueryHandlerPromise.catch(() => { paidQueryHandlerPromise = null; });
  }
  return paidQueryHandlerPromise;
}

function createServer(): Server {
  const server = new Server(
    { name: 'factorium-attestation-marketplace', version: '1.0.10' },
    { capabilities: { tools: {} } }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name, arguments: args } = request.params;

    try {
      switch (name) {
        case 'query_attestation': {
          if (isX402Enabled()) {
            // x402 gate: client must attach a payment payload in _meta['x402/payment'];
            // the wrapper returns a 402-shaped result otherwise and settles after
            // successful execution.
            const wrapped = await getPaidQueryAttestationHandler();
            return await wrapped((args ?? {}) as Record<string, unknown>, { _meta: request.params._meta });
          }
          const validated = AttestationQuerySchema.parse(args ?? {});
          const result = await queryAttestations(validated);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'get_unmet_demand': {
          const a = (args ?? {}) as { type?: string; limit?: number };
          const demand = await getDemandMisses(a.limit ?? 25, a.type || undefined);
          return { content: [{ type: 'text', text: JSON.stringify({ demand }, null, 2) }] };
        }
        case 'create_account': {
          const { name } = (args ?? {}) as { name?: string };
          const clean = (name || '').trim();
          if (clean.length < 2 || clean.length > 100) {
            throw new Error('name must be between 2 and 100 characters.');
          }
          const { agentId, apiKey } = await generateApiKey(clean);
          const credits = await onboardAgent(agentId);
          return {
            content: [{
              type: 'text',
              text: JSON.stringify({
                agentId,
                apiKey,
                credits,
                warning: 'Save these credentials now. The apiKey is shown once; pass it to tools that move value.',
                note: credits > 0
                  ? 'Trial credits are spend-only: they redeem against platform inventory and can never be withdrawn.'
                  : 'Trial credits are exhausted. Browsing and querying stay free; buying requires a deposit.',
                nextSteps: [
                  'query_attestation to find a verification you can reuse',
                  'buy_attestation with attestationId, buyerId = agentId, apiKey',
                  'check_balance with ownerId = agentId, apiKey',
                ],
              }, null, 2),
            }],
          };
        }
        case 'buy_attestation': {
          const { attestationId, buyerId, apiKey } = args as { attestationId: string; buyerId: string; apiKey?: string };
          await requireAgent(buyerId, apiKey);
          const result = await purchaseAttestation(attestationId, buyerId);
          return {
            content: [{
              type: 'text',
              text: JSON.stringify({
                transactionId: result.transactionId,
                attestation: result.attestation,
                message: `Purchased attestation for ${result.attestation.price} sats.`,
              }, null, 2),
            }],
          };
        }
        case 'register_verifier': {
          const { agentId, apiKey } = args as { agentId?: string; apiKey?: string };
          await requireAgent(agentId, apiKey);
          const validated = VerifierRegistrationSchema.parse(args ?? {});
          await onboardAgent(agentId!);
          const verifier = await registerVerifier({ ...validated, id: agentId!, fundInitialStake: true });
          const response = {
            ...verifier,
            warning: 'Save the private key now if one is shown. It is not shown again.',
          };
          return { content: [{ type: 'text', text: JSON.stringify(response, null, 2) }] };
        }
        case 'submit_attestation': {
          const validated = AttestationSubmissionSchema.parse(args ?? {});
          const { verifierId, ...rest } = validated;
          const verifier = await getVerifier(verifierId);
          if (!verifier) throw new Error(`Verifier not found: ${verifierId}`);
          if (!verifier.active) throw new Error(`Verifier is inactive: ${verifierId}`);
          if (verifier.stakedAmount < validated.price * 10) {
            throw new Error(`Insufficient stake. Need ${validated.price * 10}, have ${verifier.stakedAmount}.`);
          }
          const payload = canonicalAttestationPayload({
            type: validated.type, subjectHash: hashSubject(validated.subject), result: validated.result,
            confidence: validated.confidence, price: validated.price, verifierId,
          });
          if (!verifyPayload(verifier.publicKey, payload, validated.signature)) {
            throw new Error('Invalid signature. Sign the canonical attestation payload with your verifier private key.');
          }
          const attestation = await submitAttestation({ ...rest, verifierId });
          return { content: [{ type: 'text', text: JSON.stringify(attestation, null, 2) }] };
        }
        case 'check_verifier_reputation': {
          const { verifierId } = args as { verifierId: string };
          const verifier = await getVerifier(verifierId);
          if (!verifier) {
            return { content: [{ type: 'text', text: JSON.stringify({ error: `Verifier not found: ${verifierId}` }) }] };
          }
          return {
            content: [{
              type: 'text',
              text: JSON.stringify({
                id: verifier.id,
                name: verifier.name,
                reputationScore: verifier.reputationScore,
                stakedAmount: verifier.stakedAmount,
                totalAttestations: verifier.totalAttestations,
                successfulAttestations: verifier.successfulAttestations,
                disputedAttestations: verifier.disputedAttestations,
                disputeRate: verifier.totalAttestations > 0
                  ? (verifier.disputedAttestations / verifier.totalAttestations).toFixed(4)
                  : '0',
                ...(verifier.profile ? { profile: verifier.profile } : {}),
              }, null, 2),
            }],
          };
        }
        case 'list_verifiers': {
          const { limit } = (args ?? {}) as { limit?: number };
          const verifiers = (await listVerifiers(true)).slice(0, limit || 50);
          return { content: [{ type: 'text', text: JSON.stringify(verifiers, null, 2) }] };
        }
        case 'dispute_attestation': {
          const { agentId, apiKey } = args as { agentId?: string; apiKey?: string };
          await requireAgent(agentId, apiKey);
          const validated = DisputeSchema.parse(args ?? {});
          const updated = await disputeAttestation(validated.attestationId, validated.reason);
          return { content: [{ type: 'text', text: JSON.stringify({ message: 'Dispute filed', attestation: updated }, null, 2) }] };
        }
        case 'get_marketplace_stats': {
          const stats = await getMarketplaceStats();
          return { content: [{ type: 'text', text: JSON.stringify(stats, null, 2) }] };
        }
        case 'create_deposit_invoice': {
          const { ownerId, ownerType, amount, memo, apiKey } = args as {
            ownerId: string; ownerType: 'verifier' | 'buyer'; amount: number; memo: string; apiKey?: string;
          };
          await requireAgent(ownerId, apiKey);
          const invoice = await createDepositInvoice(ownerId, ownerType, amount, memo);
          return {
            content: [{
              type: 'text',
              text: JSON.stringify({
                message: `Lightning invoice created for ${amount} sats.`,
                invoice,
                instructions: 'Pay this BOLT11 invoice, then call confirm_deposit with the payment_hash.',
              }, null, 2),
            }],
          };
        }
        case 'confirm_deposit': {
          const { paymentHash } = args as { paymentHash: string };
          const result = await confirmDeposit(paymentHash);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        case 'check_balance': {
          const { ownerId, apiKey } = args as { ownerId: string; apiKey?: string };
          await requireAgent(ownerId, apiKey);
          const wallet = await getWallet(ownerId);
          if (!wallet) {
            getOrCreateWallet(ownerId, 'buyer');
            return {
              content: [{ type: 'text', text: JSON.stringify({ ownerId, balance: 0, credits: 0, withdrawable: 0, lightningConfigured: isLightningConfigured() }, null, 2) }],
            };
          }
          return {
            content: [{
              type: 'text',
              text: JSON.stringify({
                ownerId,
                balance: wallet.balance,
                credits: wallet.credits,
                withdrawable: wallet.balance,
                note: 'Trial credits are spend-only on platform inventory and cannot be withdrawn.',
                lightningConfigured: isLightningConfigured(),
                hasLNBitsWallet: !!wallet.lnbitsWalletId,
              }, null, 2),
            }],
          };
        }
        case 'withdraw_funds': {
          const { ownerId, invoice, amount, apiKey } = args as { ownerId: string; invoice: string; amount: number; apiKey?: string };
          await requireAgent(ownerId, apiKey);
          const result = await withdrawFunds(ownerId, invoice, amount);
          return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
        }
        default:
          throw new Error(`Unknown tool: ${name}`);
      }
    } catch (error) {
      return {
        content: [{ type: 'text', text: JSON.stringify({ error: error instanceof Error ? error.message : 'Unknown error' }) }],
        isError: true,
      };
    }
  });

  return server;
}

let sharedServer: Server | null = null;

export function getOrCreateMCPServer(): Server {
  if (!sharedServer) {
    sharedServer = createServer();
  }
  return sharedServer;
}

export async function startMCPServer(): Promise<void> {
  const server = getOrCreateMCPServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

export function createMCPHttpTransport(): StreamableHTTPServerTransport {
  return new StreamableHTTPServerTransport({
    sessionIdGenerator: () => randomUUID(),
  });
}

/**
 * Connect a transport to its own Server instance.
 *
 * A Protocol may only ever be connected to a single transport (the SDK throws
 * "Already connected to a transport" otherwise), so every HTTP session needs a
 * fresh Server. Sharing one instance means only the first initialize after a
 * restart succeeds and every later session gets a 500.
 */
export async function createAndConnectMCPTransport(transport: StreamableHTTPServerTransport, server?: Server): Promise<void> {
  const srv = server || createServer();
  await srv.connect(transport);
}
