import { getDatabase } from '../registry/database.js';
import { getOrCreateWallet } from '../payments/wallets.js';

/**
 * Trial credits are a capped marketing giveaway, not money.
 *
 * They are spend-only: they can be redeemed against platform-owned inventory
 * (the reference and demo verifiers) and can never be withdrawn. A fixed
 * number of agents can receive them, so the total giveaway is bounded no
 * matter how much traffic the site suddenly gets.
 *
 * `trial_pool_slot` separates wallets granted from this pool from older
 * wallets marked `free_credits_awarded` by the 2026-12-09 split migration.
 * Those older balances stay spendable, but they no longer consume the 25-slot
 * allowance. Platform/verifier wallets and dormant test accounts were most of
 * the old count, leaving too few slots for actual new agents.
 */
export const TRIAL_CREDITS_PER_AGENT = 1000;
export const MAX_TRIAL_AGENTS = 25;
const TRIAL_POOL_LOCK_KEY = 81451237;

/**
 * Award the one-time signup credit.
 *
 * The award is persisted on the wallet row (free_credits_awarded) and the
 * amount is decided inside the same atomic UPDATE, so an agent can never be
 * credited twice. Returns the number of credits actually granted (0 when the
 * giveaway is exhausted or the wallet already had its chance).
 */
export async function onboardAgent(agentId: string): Promise<number> {
  // Ensure the wallet exists before the conditional credit.
  const before = await getOrCreateWallet(agentId, 'buyer');

  const db = getDatabase();
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    // Serialize grants so two concurrent signups cannot both take the last slot.
    await client.query('SELECT pg_advisory_xact_lock($1)', [TRIAL_POOL_LOCK_KEY]);
    const result = await client.query(
      `UPDATE payment_wallets w
          SET free_credits_awarded = TRUE,
              trial_pool_slot = TRUE,
              credits = w.credits + $2
        WHERE w.owner_id = $1
          AND w.free_credits_awarded = FALSE
          AND (SELECT COUNT(*) FROM payment_wallets x WHERE x.trial_pool_slot = TRUE) < $3
        RETURNING w.credits AS credits`,
      [agentId, TRIAL_CREDITS_PER_AGENT, MAX_TRIAL_AGENTS]
    );
    await client.query('COMMIT');
    if ((result.rowCount ?? 0) === 0) return 0;
    return Number(result.rows[0].credits) - Number(before.credits ?? 0);
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore rollback failure */ }
    throw err;
  } finally {
    client.release();
  }
}

export async function getTrialCreditStatus(): Promise<{
  agentsGranted: number;
  maxAgents: number;
  creditsOutstanding: number;
  exhausted: boolean;
  grandfatheredAgents: number;
  grandfatheredCredits: number;
}> {
  const db = getDatabase();
  const res = await db.query(
    `SELECT
       COUNT(*) FILTER (WHERE trial_pool_slot = TRUE)::int AS pool_agents,
       COALESCE(SUM(credits) FILTER (WHERE free_credits_awarded = TRUE), 0) AS trial_credits,
       COUNT(*) FILTER (WHERE free_credits_awarded = TRUE AND trial_pool_slot = FALSE)::int AS grandfathered_agents,
       COALESCE(SUM(credits) FILTER (WHERE free_credits_awarded = TRUE AND trial_pool_slot = FALSE), 0) AS grandfathered_credits
       FROM payment_wallets`
  );
  const granted = Number(res.rows[0]?.pool_agents ?? 0);
  return {
    agentsGranted: granted,
    maxAgents: MAX_TRIAL_AGENTS,
    creditsOutstanding: Number(res.rows[0]?.trial_credits ?? 0),
    exhausted: granted >= MAX_TRIAL_AGENTS,
    grandfatheredAgents: Number(res.rows[0]?.grandfathered_agents ?? 0),
    grandfatheredCredits: Number(res.rows[0]?.grandfathered_credits ?? 0),
  };
}
