import { v4 as uuid } from 'uuid';
import { createHash } from 'crypto';
import { getDatabase } from './database.js';
import type { Attestation, AttestationQuery, QueryResult, AttestationType, Transaction } from '../types/index.js';

interface AttRow {
  id: string; type: string; subject: string; subject_hash: string; result: string;
  result_summary: string; confidence: number; verifier_id: string; verifier_signature: string;
  price: number; royalty_per_access: number; created_at: string; expires_at: string | null;
  refreshed_at: string | null;
  access_count: number; disputed: number; dispute_reason: string | null; metadata: string;
}

function rowToAttestation(row: AttRow): Attestation {
  let metadata = {};
  try { metadata = JSON.parse(row.metadata || '{}'); } catch {}
  return {
    id: row.id, type: row.type as AttestationType, subject: row.subject,
    subjectHash: row.subject_hash, result: row.result, resultSummary: row.result_summary,
    confidence: row.confidence, verifierId: row.verifier_id, verifierSignature: row.verifier_signature,
    price: row.price, royaltyPerAccess: row.royalty_per_access, createdAt: row.created_at,
    expiresAt: row.expires_at, refreshedAt: row.refreshed_at ?? null,
    accessCount: row.access_count, disputed: row.disputed === 1,
    disputeReason: row.dispute_reason, metadata,
  };
}

export function hashSubject(subject: string): string {
  return createHash('sha256').update(subject).digest('hex');
}

export async function submitAttestation(params: {
  type: AttestationType; subject: string; result: string; resultSummary: string;
  confidence: number; verifierId: string; signature: string; price: number; royaltyPerAccess: number;
  expiresInSeconds: number | null; metadata: Record<string, unknown>;
}): Promise<Attestation> {
  const db = getDatabase();
  const id = uuid();
  const now = new Date().toISOString();
  const subjectHash = hashSubject(params.subject);
  const expiresAt = params.expiresInSeconds
    ? new Date(Date.now() + params.expiresInSeconds * 1000).toISOString()
    : null;

  try {
    await db.query(
      `INSERT INTO attestations (id, type, subject, subject_hash, result, result_summary, confidence,
        verifier_id, verifier_signature, price, royalty_per_access, created_at, expires_at, metadata)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [id, params.type, params.subject, subjectHash, params.result, params.resultSummary,
       params.confidence, params.verifierId, params.signature, params.price, params.royaltyPerAccess,
       now, expiresAt, JSON.stringify(params.metadata)]
    );
  } catch (err) {
    if ((err as { code?: string }).code === '23505') {
      // Same verifier re-publishing the same subject. A weekly audit job does
      // exactly this, and advisory data changes over time, so replace the
      // stored result/signature/expiry in place rather than rejecting the run.
      // Disputed attestations are left untouched: a dispute must be resolved,
      // not silently overwritten by a fresh publish.
      const updated = await db.query(
        `UPDATE attestations
            SET result = $3, result_summary = $4, confidence = $5, verifier_signature = $6,
                price = $7, royalty_per_access = $8, expires_at = $9, metadata = $10,
                refreshed_at = NOW()
          WHERE subject_hash = $1 AND verifier_id = $2 AND disputed = 0
          RETURNING id`,
        [subjectHash, params.verifierId, params.result, params.resultSummary, params.confidence,
         params.signature, params.price, params.royaltyPerAccess, expiresAt, JSON.stringify(params.metadata)]
      );
      if (updated.rowCount) return (await getAttestation(updated.rows[0].id))!;
      throw new Error(`Attestation already exists for this subject and verifier (${params.verifierId}) and is under dispute. Resolve the dispute before republishing.`);
    }
    throw err;
  }

  await db.query(
    'UPDATE verifiers SET total_attestations = total_attestations + 1, successful_attestations = successful_attestations + 1 WHERE id = $1',
    [params.verifierId]
  );

  return (await getAttestation(id))!;
}

export async function getAttestation(id: string): Promise<Attestation | null> {
  const db = getDatabase();
  const result = await db.query('SELECT * FROM attestations WHERE id = $1', [id]);
  return result.rows[0] ? rowToAttestation(result.rows[0] as AttRow) : null;
}

export async function queryAttestations(query: AttestationQuery): Promise<QueryResult> {
  const db = getDatabase();
  const conditions: string[] = ['a.disputed = 0', "(a.expires_at IS NULL OR a.expires_at > NOW())", 'v.active = 1'];
  const params: unknown[] = [];
  let paramIdx = 1;

  if (query.type) { conditions.push(`type = $${paramIdx++}`); params.push(query.type); }
  if (query.subjectHash) { conditions.push(`subject_hash = $${paramIdx++}`); params.push(query.subjectHash); }
  if (query.subject) {
    conditions.push(`subject ILIKE $${paramIdx++}`);
    params.push(`%${query.subject}%`);
  }
  if (query.verifierId) { conditions.push(`verifier_id = $${paramIdx++}`); params.push(query.verifierId); }
  if (query.minConfidence !== undefined) { conditions.push(`confidence >= $${paramIdx++}`); params.push(query.minConfidence); }
  if (query.maxPrice !== undefined) { conditions.push(`price <= $${paramIdx++}`); params.push(query.maxPrice); }

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  // orderBy is a complete ORDER BY clause (column + direction). Do not append
  // a second direction — that produces invalid SQL like "ORDER BY x DESC DESC".
  const orderBy = query.sortBy === 'confidence'
    ? `a.confidence ${query.sortOrder === 'asc' ? 'ASC' : 'DESC'}`
    : query.sortBy === 'price'
      ? `a.price ${query.sortOrder === 'desc' ? 'DESC' : 'ASC'}`
      : query.sortBy === 'reputation'
        ? `v.reputation_score ${query.sortOrder === 'asc' ? 'ASC' : 'DESC'}`
        : `a.created_at ${query.sortOrder === 'asc' ? 'ASC' : 'DESC'}`;
  const limit = query.limit || 50;
  const offset = query.offset || 0;

  const countResult = await db.query(`SELECT COUNT(*) as count FROM attestations a JOIN verifiers v ON a.verifier_id = v.id ${where}`, params);
  const total = parseInt(countResult.rows[0].count, 10);

  const dataResult = await db.query(
    `SELECT a.* FROM attestations a LEFT JOIN verifiers v ON a.verifier_id = v.id ${where} ORDER BY ${orderBy} LIMIT $${paramIdx++} OFFSET $${paramIdx++}`,
    [...params, limit, offset]
  );

  const attestations = dataResult.rows.map(r => rowToAttestation(r as AttRow));
  const prices = attestations.map(a => a.price).filter(p => p > 0);

  // A query for a specific subject that found nothing is unmet demand. Record
  // it for the public demand board, but never let bookkeeping break a query.
  if (total === 0 && (query.subject || query.subjectHash)) {
    try {
      await recordDemandMiss(query);
    } catch (err) {
      console.error('[demand] failed to record miss:', err);
    }
  }

  return {
    attestations,
    total,
    queryCost: attestations.length * 0.1,
    cheapestPrice: prices.length ? Math.min(...prices) : null,
    averagePrice: prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : null,
  };
}

export async function purchaseAttestation(
  attestationId: string,
  buyerId: string
): Promise<{ transactionId: string; attestation: Attestation }> {
  const db = getDatabase();
  const attestation = await getAttestation(attestationId);
  if (!attestation) throw new Error(`Attestation not found: ${attestationId}`);
  const price = attestation.price;
  const fee = Math.round(price * 0.1 * 100) / 100;
  const payout = price - fee;
  const txnId = uuid();

  // One connection for the whole transaction: a pool would hand out different
  // clients per statement, which silently breaks BEGIN/COMMIT.
  const client = await db.connect();

  try {
    await client.query('BEGIN');

    // Trial credits may only be redeemed against inventory the platform owns.
    // This is what stops a promo credit from ever becoming a debt to a
    // third-party verifier.
    const verifierRow = await client.query('SELECT platform_owned FROM verifiers WHERE id = $1', [attestation.verifierId]);
    const platformOwned = verifierRow.rows[0]?.platform_owned === true;

    const walletRes = await client.query(
      'SELECT balance, credits FROM payment_wallets WHERE owner_id = $1 FOR UPDATE',
      [buyerId]
    );
    const wallet = walletRes.rows[0];
    if (!wallet) throw new Error(`Wallet not found: ${buyerId}`);

    const credits = Number(wallet.credits) || 0;
    const cash = Number(wallet.balance) || 0;
    const useCredits = platformOwned ? Math.min(credits, price) : 0;
    const useCash = price - useCredits;

    if (cash < useCash) {
      throw new Error(
        platformOwned
          ? `Insufficient balance. Need ${useCash} sats in cash (trial credits covered ${useCredits} of ${price}).`
          : `Insufficient cash balance. Need ${price} sats. Trial credits only work on platform inventory; ` +
            `deposit funds to buy from independent verifiers.`
      );
    }

    await client.query(
      'UPDATE payment_wallets SET credits = credits - $1, balance = balance - $2 WHERE owner_id = $3',
      [useCredits, useCash, buyerId]
    );

    // Payouts follow the money: the cash share lands as withdrawable cash, the
    // credit share stays as non-withdrawable credits.
    const cashShare = price > 0 ? useCash / price : 1;
    const payoutCash = Math.round(payout * cashShare * 100) / 100;
    const payoutCredit = Math.round((payout - payoutCash) * 100) / 100;
    const feeCash = Math.round(fee * cashShare * 100) / 100;
    const feeCredit = Math.round((fee - feeCash) * 100) / 100;

    for (const [ownerId, ownerType, cashAmt, creditAmt] of [
      [attestation.verifierId, 'verifier', payoutCash, payoutCredit],
      ['marketplace', 'marketplace', feeCash, feeCredit],
    ] as Array<[string, string, number, number]>) {
      await client.query(
        `INSERT INTO payment_wallets (id, owner_id, owner_type, balance, credits, created_at)
         VALUES ($1, $2, $3, 0, 0, NOW())
         ON CONFLICT (owner_id) DO NOTHING`,
        [uuid(), ownerId, ownerType]
      );
      await client.query(
        'UPDATE payment_wallets SET balance = balance + $1, credits = credits + $2 WHERE owner_id = $3',
        [cashAmt, creditAmt, ownerId]
      );
    }

    await client.query(
      `INSERT INTO transactions (id, attestation_id, buyer_id, verifier_id, amount, marketplace_fee, verifier_payout, credit_amount)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [txnId, attestationId, buyerId, attestation.verifierId, price, fee, payout, useCredits]
    );

    await client.query('UPDATE attestations SET access_count = access_count + 1 WHERE id = $1', [attestationId]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  return { transactionId: txnId, attestation: (await getAttestation(attestationId))! };
}

export async function disputeAttestation(attestationId: string, reason: string): Promise<Attestation> {
  const db = getDatabase();
  const attestation = await getAttestation(attestationId);
  if (!attestation) throw new Error(`Attestation not found: ${attestationId}`);
  if (attestation.disputed) throw new Error(`Attestation is already disputed: ${attestationId}`);

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    // Only the first dispute can transition the row. Concurrent retries no
    // longer stack reputation penalties or inflate the dispute counter.
    const updated = await client.query(
      'UPDATE attestations SET disputed = 1, dispute_reason = $1 WHERE id = $2 AND disputed = 0 RETURNING verifier_id',
      [reason, attestationId]
    );
    if ((updated.rowCount ?? 0) === 0) throw new Error(`Attestation is already disputed: ${attestationId}`);

    await client.query(
      `UPDATE verifiers
          SET disputed_attestations = disputed_attestations + 1,
              reputation_score = GREATEST(0, LEAST(1000, reputation_score - 5))
        WHERE id = $1`,
      [updated.rows[0].verifier_id]
    );
    await client.query('COMMIT');
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore rollback failure */ }
    throw err;
  } finally {
    client.release();
  }

  return (await getAttestation(attestationId))!;
}

export async function getAttestationsByVerifier(verifierId: string): Promise<Attestation[]> {
  const db = getDatabase();
  const result = await db.query(
    'SELECT * FROM attestations WHERE verifier_id = $1 ORDER BY created_at DESC',
    [verifierId]
  );
  return result.rows.map(r => rowToAttestation(r as AttRow));
}

// --- Unmet demand -----------------------------------------------------------
// Every query that found nothing is a proven order with no supplier. Recording
// those misses (never throwing on failure) produces the demand board a new
// verifier can fulfil without anyone pitching them.

export interface DemandMiss {
  type: string;
  subject: string | null;
  subjectHash: string;
  requestedCount: number;
  firstSeen: string;
  lastSeen: string;
}

export async function recordDemandMiss(query: AttestationQuery): Promise<void> {
  const subjectHash = query.subjectHash || (query.subject ? hashSubject(query.subject) : null);
  if (!subjectHash) return;
  const type = query.type || 'any';
  const subject = query.subject ? query.subject.slice(0, 500) : null;
  const db = getDatabase();
  await db.query(
    `INSERT INTO demand_misses (type, subject_hash, subject, requested_count)
     VALUES ($1, $2, $3, 1)
     ON CONFLICT (type, subject_hash) DO UPDATE
       SET requested_count = demand_misses.requested_count + 1,
           subject = COALESCE(EXCLUDED.subject, demand_misses.subject),
           last_seen = NOW()`,
    [type, subjectHash, subject]
  );
}

export async function getDemandMisses(limit = 25, type?: string): Promise<DemandMiss[]> {
  const db = getDatabase();
  const capped = Math.min(Math.max(limit, 1), 100);
  // A miss stops being unmet demand once any verifier publishes that subject.
  const unmet = `NOT EXISTS (SELECT 1 FROM attestations a WHERE a.subject_hash = demand_misses.subject_hash AND a.disputed = 0 AND (a.expires_at IS NULL OR a.expires_at > NOW()))`;
  const result = type
    ? await db.query(
        `SELECT * FROM demand_misses WHERE type = $1 AND ${unmet} ORDER BY requested_count DESC, last_seen DESC LIMIT $2`,
        [type, capped]
      )
    : await db.query(
        `SELECT * FROM demand_misses WHERE ${unmet} ORDER BY requested_count DESC, last_seen DESC LIMIT $1`,
        [capped]
      );
  return result.rows.map((r: any) => ({
    type: r.type,
    subject: r.subject,
    subjectHash: r.subject_hash,
    requestedCount: r.requested_count,
    firstSeen: r.first_seen,
    lastSeen: r.last_seen,
  }));
}
