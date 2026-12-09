import { getDatabase } from '../registry/database.js';
import { getOrCreateWallet } from '../payments/wallets.js';

/**
 * Trial credits are a capped marketing giveaway, not money.
 *
 * They are spend-only: they can be redeemed against platform-owned inventory
 * (the reference and demo verifiers) and can never be withdrawn. A fixed
 * number of agents can receive them, so the total giveaway is bounded no
 * matter how much traffic the site suddenly gets.
 */
export const TRIAL_CREDITS_PER_AGENT = 1000;
export const MAX_TRIAL_AGENTS = 25;

/**
 * Award the one-time signup credit.
 *
 * The award is persisted on the wallet row (free_credits_awarded) and the
 * amount is decided inside the same atomic UPDATE, so an agent can never be
 * credited twice. Returns the number of credits actually granted (0 when the
 * giveaway is exhausted).
 */
export async function onboardAgent(agentId: string): Promise<number> {
  // Ensure the wallet exists before the conditional credit.
  const before = await getOrCreateWallet(agentId, 'buyer');

  const db = getDatabase();
  const result = await db.query(
    `UPDATE payment_wallets w
        SET free_credits_awarded = TRUE,
            credits = w.credits + CASE
              WHEN (SELECT COUNT(*) FROM payment_wallets x WHERE x.free_credits_awarded = TRUE) < $3
              THEN $2 ELSE 0 END
      WHERE w.owner_id = $1 AND w.free_credits_awarded = FALSE
      RETURNING w.credits AS credits`,
    [agentId, TRIAL_CREDITS_PER_AGENT, MAX_TRIAL_AGENTS]
  );

  if ((result.rowCount ?? 0) === 0) return 0;
  return Number(result.rows[0].credits) - Number(before.credits ?? 0);
}

export async function getTrialCreditStatus(): Promise<{
  agentsGranted: number;
  maxAgents: number;
  creditsOutstanding: number;
  exhausted: boolean;
}> {
  const db = getDatabase();
  const res = await db.query(
    `SELECT COUNT(*)::int AS n, COALESCE(SUM(credits), 0) AS credits
       FROM payment_wallets WHERE free_credits_awarded = TRUE`
  );
  const granted = Number(res.rows[0]?.n ?? 0);
  return {
    agentsGranted: granted,
    maxAgents: MAX_TRIAL_AGENTS,
    creditsOutstanding: Number(res.rows[0]?.credits ?? 0),
    exhausted: granted >= MAX_TRIAL_AGENTS,
  };
}
