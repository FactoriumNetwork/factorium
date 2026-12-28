import pg from 'pg';

const { Pool } = pg;

// Return timestamp columns as ISO strings (not Date objects) so the API
// always serializes them as strings and callers can safely .slice() them.
pg.types.setTypeParser(1114, (val: string) => val); // timestamp
pg.types.setTypeParser(1184, (val: string) => new Date(val).toISOString()); // timestamptz

let pool: pg.Pool | null = null;

export function getDatabase(): pg.Pool {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error('DATABASE_URL environment variable is required for PostgreSQL');
    }

    pool = new Pool({
      connectionString,
      max: 5,
      idleTimeoutMillis: 30000,
      ssl: { rejectUnauthorized: false },
      statement_timeout: 10000,
    });

    pool.on('error', (err) => {
      console.error('Unexpected PostgreSQL pool error:', err);
    });
  }
  return pool;
}

export async function initDatabase(): Promise<void> {
  const db = getDatabase();

  await db.query(`
    CREATE TABLE IF NOT EXISTS verifiers (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      endpoint TEXT NOT NULL,
      public_key TEXT NOT NULL,
      staked_amount REAL NOT NULL DEFAULT 0,
      staked_credits REAL NOT NULL DEFAULT 0,
      staked_cash REAL NOT NULL DEFAULT 0,
      reputation_score REAL NOT NULL DEFAULT 100.0,
      total_attestations INTEGER NOT NULL DEFAULT 0,
      successful_attestations INTEGER NOT NULL DEFAULT 0,
      disputed_attestations INTEGER NOT NULL DEFAULT 0,
      registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      active INTEGER NOT NULL DEFAULT 1,
      platform_owned BOOLEAN NOT NULL DEFAULT FALSE
    );

    CREATE TABLE IF NOT EXISTS attestations (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      subject TEXT NOT NULL,
      subject_hash TEXT NOT NULL,
      result TEXT NOT NULL,
      result_summary TEXT NOT NULL,
      confidence REAL NOT NULL,
      verifier_id TEXT NOT NULL,
      verifier_signature TEXT NOT NULL,
      price REAL NOT NULL DEFAULT 0,
      royalty_per_access REAL NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ,
      access_count INTEGER NOT NULL DEFAULT 0,
      disputed INTEGER NOT NULL DEFAULT 0,
      dispute_reason TEXT,
      metadata TEXT NOT NULL DEFAULT '{}',
      UNIQUE(subject_hash, verifier_id),
      FOREIGN KEY (verifier_id) REFERENCES verifiers(id)
    );

    CREATE TABLE IF NOT EXISTS staking_events (
      id TEXT PRIMARY KEY,
      verifier_id TEXT NOT NULL,
      amount REAL NOT NULL,
      action TEXT NOT NULL CHECK(action IN ('stake', 'unstake', 'slash')),
      reason TEXT NOT NULL,
      timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      FOREIGN KEY (verifier_id) REFERENCES verifiers(id)
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      attestation_id TEXT NOT NULL,
      buyer_id TEXT NOT NULL,
      verifier_id TEXT NOT NULL,
      amount REAL NOT NULL,
      marketplace_fee REAL NOT NULL,
      verifier_payout REAL NOT NULL,
      credit_amount REAL NOT NULL DEFAULT 0,
      timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      tx_hash TEXT,
      payer_address TEXT,
      FOREIGN KEY (attestation_id) REFERENCES attestations(id),
      FOREIGN KEY (verifier_id) REFERENCES verifiers(id)
    );

    CREATE TABLE IF NOT EXISTS api_requests (
      id TEXT PRIMARY KEY,
      method TEXT NOT NULL,
      path TEXT NOT NULL,
      ip TEXT NOT NULL,
      user_agent TEXT,
      status_code INTEGER,
      timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS activity_log (
      id TEXT PRIMARY KEY,
      event TEXT NOT NULL,
      detail TEXT NOT NULL,
      actor_id TEXT,
      timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS bounties (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL,
      subject TEXT NOT NULL,
      subject_hash TEXT NOT NULL,
      reward INTEGER NOT NULL,
      posted_by TEXT NOT NULL,
      fulfilled_by TEXT,
      attestation_id TEXT,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'claimed', 'fulfilled', 'expired', 'cancelled')),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      claimed_at TIMESTAMPTZ,
      FOREIGN KEY (attestation_id) REFERENCES attestations(id)
    );

    CREATE TABLE IF NOT EXISTS payment_wallets (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL UNIQUE,
      owner_type TEXT NOT NULL CHECK(owner_type IN ('verifier', 'buyer', 'marketplace')),
      balance REAL NOT NULL DEFAULT 0,
      credits REAL NOT NULL DEFAULT 0,
      lnbits_wallet_id TEXT,
      lnbits_admin_key TEXT,
      lnbits_invoice_key TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS payment_invoices (
      id TEXT PRIMARY KEY,
      payment_hash TEXT NOT NULL UNIQUE,
      payment_request TEXT NOT NULL,
      amount INTEGER NOT NULL,
      memo TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'paid', 'expired', 'cancelled')),
      wallet_id TEXT NOT NULL,
      metadata TEXT NOT NULL DEFAULT '{}',
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      paid_at TIMESTAMPTZ
    );

    CREATE TABLE IF NOT EXISTS api_keys (
      agent_id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      api_key_hash TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS withdrawals (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      amount REAL NOT NULL,
      invoice TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS platform_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS demand_misses (
      type TEXT NOT NULL,
      subject_hash TEXT NOT NULL,
      subject TEXT,
      requested_count INTEGER NOT NULL DEFAULT 0,
      first_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      PRIMARY KEY (type, subject_hash)
    );
  `);

  // Migrate existing databases: x402 settlement metadata columns on transactions.
  await db.query(`
    ALTER TABLE transactions ADD COLUMN IF NOT EXISTS tx_hash TEXT;
    ALTER TABLE transactions ADD COLUMN IF NOT EXISTS payer_address TEXT;
  `);

  // Migrate existing databases: one-time free-credit flag on wallets.
  // The backfill runs only when the column is first introduced, so wallets
  // created later still default to FALSE and can receive the signup credit.
  const freeCreditColumn = await db.query(
    `SELECT 1 FROM information_schema.columns
     WHERE table_name = 'payment_wallets' AND column_name = 'free_credits_awarded'`
  );
  if (freeCreditColumn.rows.length === 0) {
    await db.query(
      `ALTER TABLE payment_wallets ADD COLUMN free_credits_awarded BOOLEAN NOT NULL DEFAULT FALSE`
    );
    // Every wallet that existed before this column was introduced has already
    // been through the old in-memory faucet; mark them as credited so they are
    // not paid a second time.
    await db.query(`UPDATE payment_wallets SET free_credits_awarded = TRUE`);
  }

  // Migrate existing databases: separate spend-only trial credits from cash.
  // Cash (balance) can only ever be funded by a real deposit; trial credits are
  // promotional and are never withdrawable. Before this split every balance in
  // the system was a signup bonus, so the one-time backfill moves it all across.
  await db.query(`
    ALTER TABLE payment_wallets ADD COLUMN IF NOT EXISTS credits REAL NOT NULL DEFAULT 0;
    ALTER TABLE verifiers ADD COLUMN IF NOT EXISTS platform_owned BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE verifiers ADD COLUMN IF NOT EXISTS staked_credits REAL NOT NULL DEFAULT 0;
    ALTER TABLE verifiers ADD COLUMN IF NOT EXISTS staked_cash REAL NOT NULL DEFAULT 0;
    ALTER TABLE transactions ADD COLUMN IF NOT EXISTS credit_amount REAL NOT NULL DEFAULT 0;
  `);

  // Re-publishing the same subject from the same verifier refreshes the record
  // in place (new result, new signature, new expiry) instead of being rejected.
  // refreshed_at records when that last happened; created_at stays the first
  // publication, so buyers can see both age and freshness.
  await db.query(`ALTER TABLE attestations ADD COLUMN IF NOT EXISTS refreshed_at TIMESTAMPTZ`);
  const creditsSplit = await db.query(
    `INSERT INTO platform_settings (key, value) VALUES ('credits_split_v1', 'done')
     ON CONFLICT (key) DO NOTHING RETURNING key`
  );
  if (creditsSplit.rowCount) {
    await db.query(
      `UPDATE payment_wallets SET credits = credits + balance, balance = 0
       WHERE owner_id <> 'marketplace' AND balance > 0`
    );
  }

  // Migrate existing databases: separate the current 25-slot trial pool from
  // wallets granted under the old faucet/backfill. Those older balances stay
  // spendable, but dormant, test, and platform/verifier wallets no longer
  // consume slots that should be available to real new agents.
  await db.query(`ALTER TABLE payment_wallets ADD COLUMN IF NOT EXISTS trial_pool_slot BOOLEAN NOT NULL DEFAULT FALSE`);
  const trialPoolReset = await db.query(
    `INSERT INTO platform_settings (key, value) VALUES ('trial_pool_v2_reset', 'done')
     ON CONFLICT (key) DO NOTHING RETURNING key`
  );
  if (trialPoolReset.rowCount) {
    await db.query(`UPDATE payment_wallets SET trial_pool_slot = FALSE`);
  }

  // Migrate existing databases: timestamp columns were TEXT and cannot be
  // compared with NOW() in PostgreSQL. Convert them to TIMESTAMPTZ.
  const tsCols: Array<[string, string]> = [
    ['verifiers', 'registered_at'],
    ['attestations', 'created_at'],
    ['attestations', 'expires_at'],
    ['staking_events', 'timestamp'],
    ['transactions', 'timestamp'],
    ['api_requests', 'timestamp'],
    ['activity_log', 'timestamp'],
    ['bounties', 'created_at'],
    ['bounties', 'expires_at'],
    ['bounties', 'claimed_at'],
    ['payment_wallets', 'created_at'],
    ['payment_invoices', 'created_at'],
    ['payment_invoices', 'paid_at'],
    ['api_keys', 'created_at'],
  ];
  for (const [table, col] of tsCols) {
    const check = await db.query(
      `SELECT 1 FROM information_schema.columns
       WHERE table_name = $1 AND column_name = $2 AND data_type <> 'timestamp with time zone'`,
      [table, col]
    );
    if (check.rows.length > 0) {
      await db.query(`ALTER TABLE ${table} ALTER COLUMN ${col} TYPE TIMESTAMPTZ USING ${col}::timestamptz`);
      await db.query(`ALTER TABLE ${table} ALTER COLUMN ${col} SET DEFAULT NOW()`);
    }
  }

  // Migrate existing databases: wallet balances must hold fractional payouts
  // (price minus the 10% marketplace fee), so they need REAL, not INTEGER.
  const balanceCol = await db.query(
    `SELECT 1 FROM information_schema.columns
      WHERE table_name = 'payment_wallets' AND column_name = 'balance'
        AND data_type <> 'double precision'`
  );
  if (balanceCol.rows.length > 0) {
    await db.query(`ALTER TABLE payment_wallets ALTER COLUMN balance TYPE REAL USING balance::real`);
  }

  // Create indexes
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_attestations_type ON attestations(type);
    CREATE INDEX IF NOT EXISTS idx_attestations_subject_hash ON attestations(subject_hash);
    CREATE INDEX IF NOT EXISTS idx_attestations_verifier ON attestations(verifier_id);
    CREATE INDEX IF NOT EXISTS idx_attestations_confidence ON attestations(confidence);
    CREATE INDEX IF NOT EXISTS idx_attestations_price ON attestations(price);
    CREATE INDEX IF NOT EXISTS idx_attestations_created ON attestations(created_at);
    CREATE INDEX IF NOT EXISTS idx_transactions_buyer ON transactions(buyer_id);
    CREATE INDEX IF NOT EXISTS idx_transactions_timestamp ON transactions(timestamp);
    CREATE INDEX IF NOT EXISTS idx_api_requests_timestamp ON api_requests(timestamp);
    CREATE INDEX IF NOT EXISTS idx_api_requests_ip ON api_requests(ip);
    CREATE INDEX IF NOT EXISTS idx_activity_log_timestamp ON activity_log(timestamp);
    CREATE INDEX IF NOT EXISTS idx_bounties_status ON bounties(status);
    CREATE INDEX IF NOT EXISTS idx_bounties_type ON bounties(type);
    CREATE INDEX IF NOT EXISTS idx_bounties_subject_hash ON bounties(subject_hash);
    CREATE INDEX IF NOT EXISTS idx_payment_invoices_hash ON payment_invoices(payment_hash);
    CREATE INDEX IF NOT EXISTS idx_payment_invoices_status ON payment_invoices(status);
    CREATE INDEX IF NOT EXISTS idx_payment_wallets_owner ON payment_wallets(owner_id);
    CREATE INDEX IF NOT EXISTS idx_api_keys_hash ON api_keys(api_key_hash);
  `);

  // Insert marketplace wallet if not exists
  await db.query(`
    INSERT INTO payment_wallets (id, owner_id, owner_type, balance, created_at)
    VALUES ('marketplace', 'marketplace', 'marketplace', 0, NOW())
    ON CONFLICT (owner_id) DO NOTHING
  `);
}

export async function closeDatabase(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
