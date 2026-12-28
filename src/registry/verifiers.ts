import { v4 as uuid } from 'uuid';
import { createPublicKey } from 'crypto';
import { getDatabase } from './database.js';
import { generateVerifierKeypair } from '../trust/signing.js';
import { getVerifierProfile } from './verifier-profiles.js';
import type { Verifier, StakingEvent } from '../types/index.js';

interface VerifierRow {
  id: string;
  name: string;
  endpoint: string;
  public_key: string;
  staked_amount: number;
  reputation_score: number;
  total_attestations: number;
  successful_attestations: number;
  disputed_attestations: number;
  registered_at: string;
  active: number;
}

export interface StakeFunding {
  credits: number;
  cash: number;
}

function rowToVerifier(row: VerifierRow): Verifier {
  const profile = getVerifierProfile(row.id);
  return {
    id: row.id,
    name: row.name,
    endpoint: row.endpoint,
    publicKey: row.public_key,
    stakedAmount: row.staked_amount,
    reputationScore: row.reputation_score,
    totalAttestations: row.total_attestations,
    successfulAttestations: row.successful_attestations,
    disputedAttestations: row.disputed_attestations,
    registeredAt: row.registered_at,
    active: row.active === 1,
    ...(profile ? { profile } : {}),
  };
}

function assertStakeAmount(amount: number, allowZero = false): void {
  if (!Number.isSafeInteger(amount) || amount < 0 || (!allowZero && amount === 0)) {
    throw new Error(`Stake must be a ${allowZero ? 'non-negative' : 'positive'} whole number of sats.`);
  }
}

/** Spend promotional credits first so a verifier keeps any real cash liquid. */
export function planStakeFunding(credits: number, cash: number, amount: number): StakeFunding {
  const creditAmount = Math.min(Math.max(0, credits), amount);
  const cashAmount = amount - creditAmount;
  if (cash < cashAmount) {
    throw new Error(`Insufficient wallet balance. Need ${amount} sats of stake; have ${credits} trial credits and ${cash} cash.`);
  }
  return { credits: creditAmount, cash: cashAmount };
}

/** Release or slash real cash first; any remainder comes from locked credits. */
export function planStakeRelease(stakedCredits: number, stakedCash: number, amount: number): StakeFunding {
  const cash = Math.min(Math.max(0, stakedCash), amount);
  const credits = amount - cash;
  if (stakedCredits < credits) {
    throw new Error(`Stake accounting mismatch: requested ${amount}, backed by ${stakedCash} cash and ${stakedCredits} credits.`);
  }
  return { credits, cash };
}

function validatePublicKey(publicKey: string): void {
  try {
    const key = createPublicKey(publicKey);
    if (key.asymmetricKeyType !== 'ed25519') {
      throw new Error('only ed25519 keys are supported');
    }
  } catch (err) {
    throw new Error(`Invalid publicKey: must be a PEM-encoded ed25519 public key. ${err instanceof Error ? err.message : String(err)}`);
  }
}

export async function registerVerifier(params: {
  name: string;
  endpoint: string;
  publicKey?: string;
  initialStake: number;
  id?: string;
  platformOwned?: boolean;
  /** Public API/MCP registration must fund stake. Internal demo seeds may opt out. */
  fundInitialStake?: boolean;
}): Promise<Verifier & { privateKeyPem?: string }> {
  assertStakeAmount(params.initialStake, true);
  const db = getDatabase();
  const id = params.id || uuid();
  const now = new Date().toISOString();
  const fundInitialStake = params.fundInitialStake !== false;

  let publicKey = params.publicKey;
  let privateKeyPem: string | undefined;

  if (publicKey) {
    validatePublicKey(publicKey);
  } else {
    const keypair = generateVerifierKeypair();
    publicKey = keypair.publicKeyPem;
    privateKeyPem = keypair.privateKeyPem;
  }

  if (fundInitialStake && params.initialStake > 0) {
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const walletResult = await client.query(
        'SELECT balance, credits FROM payment_wallets WHERE owner_id = $1 FOR UPDATE',
        [id]
      );
      const wallet = walletResult.rows[0];
      if (!wallet) throw new Error(`Wallet not found for verifier ${id}. Create an account before registering.`);
      const funding = planStakeFunding(Number(wallet.credits) || 0, Number(wallet.balance) || 0, params.initialStake);
      await client.query(
        'UPDATE payment_wallets SET credits = credits - $1, balance = balance - $2 WHERE owner_id = $3',
        [funding.credits, funding.cash, id]
      );
      await client.query(
        `INSERT INTO verifiers
          (id, name, endpoint, public_key, staked_amount, staked_credits, staked_cash, registered_at, platform_owned)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [id, params.name, params.endpoint, publicKey, params.initialStake, funding.credits, funding.cash, now, params.platformOwned === true]
      );
      await client.query(
        'INSERT INTO staking_events (id, verifier_id, amount, action, reason) VALUES ($1, $2, $3, $4, $5)',
        [uuid(), id, params.initialStake, 'stake', `Initial wallet-backed stake (${funding.cash} cash, ${funding.credits} trial credits)`]
      );
      await client.query('COMMIT');
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch { /* ignore rollback failure */ }
      throw err;
    } finally {
      client.release();
    }
  } else {
    await db.query(
      `INSERT INTO verifiers
        (id, name, endpoint, public_key, staked_amount, staked_credits, staked_cash, registered_at, platform_owned)
       VALUES ($1, $2, $3, $4, $5, 0, 0, $6, $7)`,
      [id, params.name, params.endpoint, publicKey, params.initialStake, now, params.platformOwned === true]
    );
    await db.query(
      'INSERT INTO staking_events (id, verifier_id, amount, action, reason) VALUES ($1, $2, $3, $4, $5)',
      [uuid(), id, params.initialStake, 'stake', fundInitialStake
        ? 'Free publishing registration; no stake funded'
        : 'Internal demo/platform stake; not a public wallet registration']
    );
  }

  const verifier = (await getVerifier(id))!;
  return privateKeyPem ? { ...verifier, privateKeyPem } : verifier;
}

export async function getVerifier(id: string): Promise<Verifier | null> {
  const db = getDatabase();
  const result = await db.query('SELECT * FROM verifiers WHERE id = $1', [id]);
  const row = result.rows[0] as VerifierRow | undefined;
  return row ? rowToVerifier(row) : null;
}

export async function listVerifiers(activeOnly = true): Promise<Verifier[]> {
  const db = getDatabase();
  const query = activeOnly
    ? 'SELECT * FROM verifiers WHERE active = 1 ORDER BY reputation_score DESC'
    : 'SELECT * FROM verifiers ORDER BY reputation_score DESC';
  const result = await db.query(query);
  return result.rows.map(r => rowToVerifier(r as VerifierRow));
}

export async function stake(verifierId: string, amount: number): Promise<Verifier> {
  assertStakeAmount(amount);
  const db = getDatabase();
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const verifierResult = await client.query('SELECT active FROM verifiers WHERE id = $1 FOR UPDATE', [verifierId]);
    const verifier = verifierResult.rows[0];
    if (!verifier) throw new Error(`Verifier not found: ${verifierId}`);
    if (verifier.active !== 1) throw new Error(`Verifier is inactive: ${verifierId}`);

    const walletResult = await client.query(
      'SELECT balance, credits FROM payment_wallets WHERE owner_id = $1 FOR UPDATE',
      [verifierId]
    );
    const wallet = walletResult.rows[0];
    if (!wallet) throw new Error(`Wallet not found: ${verifierId}`);
    const funding = planStakeFunding(Number(wallet.credits) || 0, Number(wallet.balance) || 0, amount);

    await client.query(
      'UPDATE payment_wallets SET credits = credits - $1, balance = balance - $2 WHERE owner_id = $3',
      [funding.credits, funding.cash, verifierId]
    );
    await client.query(
      `UPDATE verifiers
          SET staked_amount = staked_amount + $1,
              staked_credits = staked_credits + $2,
              staked_cash = staked_cash + $3
        WHERE id = $4`,
      [amount, funding.credits, funding.cash, verifierId]
    );
    await client.query(
      'INSERT INTO staking_events (id, verifier_id, amount, action, reason) VALUES ($1, $2, $3, $4, $5)',
      [uuid(), verifierId, amount, 'stake', `Additional wallet-backed stake (${funding.cash} cash, ${funding.credits} trial credits)`]
    );
    await client.query('COMMIT');
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore rollback failure */ }
    throw err;
  } finally {
    client.release();
  }
  return (await getVerifier(verifierId))!;
}

export async function unstake(verifierId: string, amount: number): Promise<Verifier> {
  assertStakeAmount(amount);
  const db = getDatabase();
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const verifierResult = await client.query(
      'SELECT staked_amount, staked_credits, staked_cash FROM verifiers WHERE id = $1 FOR UPDATE',
      [verifierId]
    );
    const verifier = verifierResult.rows[0];
    if (!verifier) throw new Error(`Verifier not found: ${verifierId}`);
    if (Number(verifier.staked_amount) < amount) {
      throw new Error(`Insufficient stake. Current: ${verifier.staked_amount}, requested: ${amount}`);
    }
    const release = planStakeRelease(Number(verifier.staked_credits) || 0, Number(verifier.staked_cash) || 0, amount);

    const walletResult = await client.query('SELECT owner_id FROM payment_wallets WHERE owner_id = $1 FOR UPDATE', [verifierId]);
    if (!walletResult.rows[0]) throw new Error(`Wallet not found: ${verifierId}`);
    await client.query(
      'UPDATE payment_wallets SET credits = credits + $1, balance = balance + $2 WHERE owner_id = $3',
      [release.credits, release.cash, verifierId]
    );
    await client.query(
      `UPDATE verifiers
          SET staked_amount = staked_amount - $1,
              staked_credits = staked_credits - $2,
              staked_cash = staked_cash - $3
        WHERE id = $4`,
      [amount, release.credits, release.cash, verifierId]
    );
    await client.query(
      'INSERT INTO staking_events (id, verifier_id, amount, action, reason) VALUES ($1, $2, $3, $4, $5)',
      [uuid(), verifierId, amount, 'unstake', `Unstake returned to wallet (${release.cash} cash, ${release.credits} trial credits)`]
    );
    await client.query('COMMIT');
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore rollback failure */ }
    throw err;
  } finally {
    client.release();
  }
  return (await getVerifier(verifierId))!;
}

export async function slash(verifierId: string, amount: number, reason: string): Promise<Verifier> {
  assertStakeAmount(amount);
  const db = getDatabase();
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const verifierResult = await client.query(
      'SELECT staked_amount, staked_credits, staked_cash FROM verifiers WHERE id = $1 FOR UPDATE',
      [verifierId]
    );
    const verifier = verifierResult.rows[0];
    if (!verifier) throw new Error(`Verifier not found: ${verifierId}`);
    const slashAmount = Math.min(amount, Number(verifier.staked_amount));
    const slashed = planStakeRelease(Number(verifier.staked_credits) || 0, Number(verifier.staked_cash) || 0, slashAmount);
    await client.query(
      `UPDATE verifiers
          SET staked_amount = staked_amount - $1,
              staked_credits = staked_credits - $2,
              staked_cash = staked_cash - $3,
              reputation_score = GREATEST(0, reputation_score - 10.0),
              active = CASE WHEN staked_amount - $1 <= 0 THEN 0 ELSE active END
        WHERE id = $4`,
      [slashAmount, slashed.credits, slashed.cash, verifierId]
    );
    await client.query(
      'INSERT INTO staking_events (id, verifier_id, amount, action, reason) VALUES ($1, $2, $3, $4, $5)',
      [uuid(), verifierId, slashAmount, 'slash', `${reason} (${slashed.cash} cash burned, ${slashed.credits} trial credits burned)`]
    );
    await client.query('COMMIT');
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore rollback failure */ }
    throw err;
  } finally {
    client.release();
  }
  return (await getVerifier(verifierId))!;
}

export async function updateReputation(verifierId: string, delta: number): Promise<Verifier> {
  const db = getDatabase();
  await db.query(
    'UPDATE verifiers SET reputation_score = GREATEST(0, LEAST(1000, reputation_score + $1)) WHERE id = $2',
    [delta, verifierId]
  );
  return (await getVerifier(verifierId))!;
}

export async function deactivateVerifier(verifierId: string): Promise<Verifier> {
  const db = getDatabase();
  await db.query('UPDATE verifiers SET active = 0 WHERE id = $1', [verifierId]);
  return (await getVerifier(verifierId))!;
}

export async function activateVerifier(verifierId: string): Promise<Verifier> {
  const db = getDatabase();
  await db.query('UPDATE verifiers SET active = 1 WHERE id = $1', [verifierId]);
  return (await getVerifier(verifierId))!;
}

export async function getStakingHistory(verifierId: string): Promise<StakingEvent[]> {
  const db = getDatabase();
  const result = await db.query(
    'SELECT * FROM staking_events WHERE verifier_id = $1 ORDER BY timestamp DESC',
    [verifierId]
  );
  return result.rows.map(r => ({
    id: r.id,
    verifierId: r.verifier_id,
    amount: r.amount,
    action: r.action as 'stake' | 'unstake' | 'slash',
    reason: r.reason,
    timestamp: r.timestamp,
  }));
}

export async function getTopVerifiers(limit = 10): Promise<Verifier[]> {
  const db = getDatabase();
  const result = await db.query(
    'SELECT * FROM verifiers WHERE active = 1 ORDER BY reputation_score DESC LIMIT $1',
    [limit]
  );
  return result.rows.map(r => rowToVerifier(r as VerifierRow));
}
