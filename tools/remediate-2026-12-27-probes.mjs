// One-time, narrowly scoped repair for the 2026-12-27 unbacked-stake and
// unauthenticated-repeat-dispute probes. Default mode is read-only.
// Apply only after reviewing the audit: node tools/remediate-2026-12-27-probes.mjs --apply
import pg from 'pg';
import { randomUUID } from 'node:crypto';

const apply = process.argv.includes('--apply');
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required; it is never printed.');

const db = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
const probeIds = ['ag_6e84e53e', 'ag_8761f7a0', 'ag_7745650d', 'ag_8b76d8a8', 'ag_caab58af'];
const proofIds = ['bff5e54b-880d-45fb-9ac6-5453e6770b5c', '6c00a3e9-eae9-4a74-ab0d-5571e7692a36'];
const regressionId = 'ag_8b9e17d6';
const regressionAttestationId = '36ec693b-fc47-45d0-bc32-7ddb027895ff';
const goodsId = 'ag_b728e573';

async function audit(client) {
  const [probes, proofs, goods, goodsAttestations, regression, money] = await Promise.all([
    client.query('SELECT id,name,staked_amount,reputation_score,total_attestations,disputed_attestations,active,registered_at FROM verifiers WHERE id = ANY($1) ORDER BY id', [probeIds]),
    client.query('SELECT id,subject,verifier_id,price,disputed,dispute_reason,created_at FROM attestations WHERE id = ANY($1) ORDER BY id', [proofIds]),
    client.query('SELECT id,name,reputation_score,total_attestations,disputed_attestations,active FROM verifiers WHERE id = $1', [goodsId]),
    client.query('SELECT id,subject,disputed,dispute_reason FROM attestations WHERE verifier_id = $1 ORDER BY created_at', [goodsId]),
    client.query('SELECT id,staked_amount,reputation_score,disputed_attestations,active FROM verifiers WHERE id=$1', [regressionId]),
    client.query("SELECT (SELECT COUNT(*) FROM transactions)::int AS transactions, (SELECT COALESCE(SUM(amount),0) FROM transactions) AS volume, (SELECT COALESCE(SUM(amount),0) FROM payment_invoices WHERE status='paid') AS deposited, (SELECT COALESCE(SUM(amount),0) FROM withdrawals) AS withdrawn"),
  ]);
  return { probes: probes.rows, proofs: proofs.rows, goods: goods.rows[0], goodsAttestations: goodsAttestations.rows, regression: regression.rows[0], money: money.rows[0] };
}

const client = await db.connect();
try {
  const before = await audit(client);
  console.log(JSON.stringify({ mode: apply ? 'apply' : 'audit', before }, null, 2));
  if (!apply) process.exitCode = 0;
  else {
    if (before.probes.length !== 5 || before.proofs.length !== 2) throw new Error('Probe records changed; aborting instead of guessing.');
    if (!before.goods || before.goods.total_attestations !== 7 || before.goods.disputed_attestations !== 10 || Number(before.goods.reputation_score) !== 50) {
      throw new Error('402 Goods counters differ from the reviewed probe damage; aborting instead of guessing.');
    }
    const damaged = before.goodsAttestations.filter(a => a.disputed);
    if (before.goodsAttestations.length !== 7 || damaged.length !== 3) throw new Error('Expected exactly three damaged 402 Goods listings; aborting.');
    if (Number(before.money.deposited) !== 0 || Number(before.money.withdrawn) !== 0) throw new Error('Cash state changed; review before applying this credit-only repair.');

    await client.query('BEGIN');
    const correction = 'Security probe correction 2026-12-27: removed unbacked stake; no wallet funds were returned or moved.';
    for (const probe of before.probes) {
      await client.query(
        'INSERT INTO staking_events (id,verifier_id,amount,action,reason) VALUES ($1,$2,$3,$4,$5)',
        [randomUUID(), probe.id, probe.staked_amount, 'unstake', correction]
      );
    }
    await client.query(
      'UPDATE verifiers SET active=0, staked_amount=0, staked_credits=0, staked_cash=0 WHERE id = ANY($1)',
      [[...probeIds, regressionId]]
    );
    await client.query(
      `UPDATE attestations
          SET disputed=1,
              dispute_reason='Inactive security-research probe record; not independent adoption or a customer verification.',
              metadata=(metadata::jsonb || $2::jsonb)::text
        WHERE id = ANY($1)`,
      [[...proofIds, regressionAttestationId], JSON.stringify({ securityProbe: true, deactivatedAt: new Date().toISOString(), remediation: '2026-12-27-unbacked-stake-dispute-probes' })]
    );
    await client.query(
      'UPDATE attestations SET disputed=0, dispute_reason=NULL WHERE verifier_id=$1 AND disputed=1',
      [goodsId]
    );
    await client.query(
      'UPDATE verifiers SET reputation_score=100, disputed_attestations=0, active=1 WHERE id=$1',
      [goodsId]
    );
    await client.query(
      'INSERT INTO activity_log (id,event,detail,actor_id) VALUES ($1,$2,$3,NULL)',
      [randomUUID(), 'security_remediation', 'Deactivated five outside security-probe verifiers and one owner-created regression verifier, marked three test listings inactive, removed invented stake, and reversed unauthenticated repeat-dispute damage to three 402 Goods listings. No money moved.']
    );
    await client.query('COMMIT');
    const after = await audit(client);
    console.log(JSON.stringify({ applied: true, after }, null, 2));
  }
} catch (err) {
  if (apply) {
    try { await client.query('ROLLBACK'); } catch { /* no transaction or already committed */ }
  }
  throw err;
} finally {
  client.release();
  await db.end();
}
