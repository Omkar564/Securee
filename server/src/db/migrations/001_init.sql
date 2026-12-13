-- 001_init.sql - Secure Banking Schema
-- All money stored as BIGINT (paise). UUIDs for PKs. timestamptz for timestamps.

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================
-- USERS
-- ============================================================
CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR(255) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  phone VARCHAR(20),
  password_hash TEXT NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'CUSTOMER'
    CHECK (role IN ('CUSTOMER', 'TELLER', 'ADMIN', 'AUDITOR')),
  kyc_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
    CHECK (kyc_status IN ('PENDING', 'VERIFIED', 'REJECTED')),
  failed_attempts INT NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  totp_secret TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================
-- REFRESH TOKENS
-- ============================================================
CREATE TABLE refresh_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_refresh_tokens_user ON refresh_tokens(user_id);
CREATE INDEX idx_refresh_tokens_hash ON refresh_tokens(token_hash);

-- ============================================================
-- ACCOUNTS
-- ============================================================
CREATE TABLE accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES users(id),
  account_number VARCHAR(12) NOT NULL UNIQUE,
  type VARCHAR(20) NOT NULL DEFAULT 'CUSTOMER'
    CHECK (type IN ('CUSTOMER', 'SUSPENSE', 'SETTLEMENT', 'BANK_NOSTRO')),
  status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'ACTIVE', 'FROZEN', 'CLOSED')),
  balance_paise BIGINT NOT NULL DEFAULT 0,
  opening_balance_paise BIGINT NOT NULL DEFAULT 0,
  daily_limit_paise BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  -- Customer accounts can never go negative
  CONSTRAINT chk_customer_balance CHECK (type <> 'CUSTOMER' OR balance_paise >= 0)
);

CREATE INDEX idx_accounts_user ON accounts(user_id);
CREATE INDEX idx_accounts_number ON accounts(account_number);

-- ============================================================
-- BENEFICIARIES
-- ============================================================
CREATE TABLE beneficiaries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(255) NOT NULL,
  account_number VARCHAR(20) NOT NULL,
  bank_name VARCHAR(255),
  ifsc VARCHAR(11),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  active_from TIMESTAMPTZ NOT NULL,
  UNIQUE(user_id, account_number)
);

CREATE INDEX idx_beneficiaries_user ON beneficiaries(user_id);

-- ============================================================
-- TRANSFERS
-- ============================================================
CREATE TABLE transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key UUID,
  user_id UUID NOT NULL REFERENCES users(id),
  source_account_id UUID NOT NULL REFERENCES accounts(id),
  destination_account_id UUID REFERENCES accounts(id),
  external_account_number VARCHAR(20),
  external_ifsc VARCHAR(11),
  mode VARCHAR(10) NOT NULL CHECK (mode IN ('INTERNAL', 'IMPS', 'NEFT')),
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  status VARCHAR(20) NOT NULL DEFAULT 'INITIATED'
    CHECK (status IN ('INITIATED', 'VALIDATED', 'PENDING', 'COMPLETED', 'FAILED', 'REVERSED', 'REVIEW')),
  reason_code VARCHAR(100),
  parent_transfer_id UUID REFERENCES transfers(id),
  retry_count INT NOT NULL DEFAULT 0,
  bank_reference VARCHAR(100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_transfers_user ON transfers(user_id);
CREATE INDEX idx_transfers_status ON transfers(status);
CREATE INDEX idx_transfers_idempotency ON transfers(idempotency_key);
CREATE INDEX idx_transfers_source ON transfers(source_account_id);
CREATE INDEX idx_transfers_created ON transfers(created_at);
CREATE INDEX idx_transfers_parent ON transfers(parent_transfer_id);

-- ============================================================
-- IDEMPOTENCY KEYS
-- ============================================================
CREATE TABLE idempotency_keys (
  key UUID NOT NULL,
  user_id UUID NOT NULL REFERENCES users(id),
  request_hash VARCHAR(64) NOT NULL,
  response_status INT,
  response_body JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, key)
);

-- ============================================================
-- LEDGER ENTRIES (append-only)
-- ============================================================
CREATE TABLE ledger_entries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id UUID NOT NULL,
  transfer_id UUID NOT NULL REFERENCES transfers(id),
  account_id UUID NOT NULL REFERENCES accounts(id),
  entry_type VARCHAR(6) NOT NULL CHECK (entry_type IN ('DEBIT', 'CREDIT')),
  amount_paise BIGINT NOT NULL CHECK (amount_paise > 0),
  balance_after_paise BIGINT NOT NULL,
  is_reversal BOOLEAN NOT NULL DEFAULT FALSE,
  reverses_entry_id UUID REFERENCES ledger_entries(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_ledger_transfer ON ledger_entries(transfer_id);
CREATE INDEX idx_ledger_account ON ledger_entries(account_id);
CREATE INDEX idx_ledger_transaction ON ledger_entries(transaction_id);
CREATE INDEX idx_ledger_created ON ledger_entries(created_at);

-- ============================================================
-- AUDIT LOG (append-only)
-- ============================================================
CREATE TABLE audit_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id UUID REFERENCES users(id),
  action VARCHAR(100) NOT NULL,
  entity VARCHAR(100),
  entity_id UUID,
  ip VARCHAR(45),
  details JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_audit_actor ON audit_log(actor_id);
CREATE INDEX idx_audit_action ON audit_log(action);
CREATE INDEX idx_audit_created ON audit_log(created_at);

-- ============================================================
-- OUTBOX EVENTS (transactional outbox pattern)
-- ============================================================
CREATE TABLE outbox_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  topic VARCHAR(100) NOT NULL,
  payload JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  published_at TIMESTAMPTZ
);

CREATE INDEX idx_outbox_unpublished ON outbox_events(created_at) WHERE published_at IS NULL;

-- ============================================================
-- NOTIFICATIONS
-- ============================================================
CREATE TABLE notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  channel VARCHAR(10) NOT NULL DEFAULT 'INAPP'
    CHECK (channel IN ('EMAIL', 'SMS', 'INAPP')),
  subject VARCHAR(500) NOT NULL,
  body TEXT NOT NULL,
  read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_notifications_user ON notifications(user_id);
CREATE INDEX idx_notifications_unread ON notifications(user_id, created_at) WHERE read = FALSE;

-- ============================================================
-- BANK SETTLEMENT FILES & ROWS
-- ============================================================
CREATE TABLE bank_settlement_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  filename VARCHAR(500) NOT NULL,
  uploaded_by UUID REFERENCES users(id),
  uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE bank_settlement_rows (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  file_id UUID NOT NULL REFERENCES bank_settlement_files(id) ON DELETE CASCADE,
  reference VARCHAR(100) NOT NULL,
  amount_paise BIGINT NOT NULL,
  status VARCHAR(20) NOT NULL,
  row_number INT NOT NULL
);

CREATE INDEX idx_settlement_rows_file ON bank_settlement_rows(file_id);

-- ============================================================
-- RECONCILIATION
-- ============================================================
CREATE TABLE reconciliation_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  file_id UUID REFERENCES bank_settlement_files(id),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  total_ledger INT NOT NULL DEFAULT 0,
  total_bank INT NOT NULL DEFAULT 0,
  matched INT NOT NULL DEFAULT 0,
  match_rate NUMERIC(5,2),
  triggered_by VARCHAR(10) NOT NULL DEFAULT 'MANUAL'
    CHECK (triggered_by IN ('NIGHTLY', 'MANUAL'))
);

CREATE TABLE reconciliation_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id UUID NOT NULL REFERENCES reconciliation_runs(id) ON DELETE CASCADE,
  reference VARCHAR(100),
  class VARCHAR(30) NOT NULL
    CHECK (class IN ('MATCHED', 'MISSING_IN_BANK', 'MISSING_IN_LEDGER', 'DUPLICATE', 'AMOUNT_MISMATCH', 'STATUS_MISMATCH')),
  ledger_amount BIGINT,
  bank_amount BIGINT,
  ledger_status VARCHAR(20),
  bank_status VARCHAR(20),
  resolution VARCHAR(30) NOT NULL DEFAULT 'NONE'
    CHECK (resolution IN ('AUTO_RESOLVED', 'EXCEPTION', 'PENDING_STATUS_CHECK', 'NONE'))
);

CREATE INDEX idx_recon_items_run ON reconciliation_items(run_id);

-- ============================================================
-- EXCEPTIONS (maker-checker)
-- ============================================================
CREATE TABLE exceptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID NOT NULL REFERENCES reconciliation_items(id),
  status VARCHAR(20) NOT NULL DEFAULT 'OPEN'
    CHECK (status IN ('OPEN', 'PROPOSED', 'APPROVED', 'REJECTED')),
  proposed_by UUID REFERENCES users(id),
  proposed_action TEXT,
  proposed_at TIMESTAMPTZ,
  approved_by UUID REFERENCES users(id),
  approved_at TIMESTAMPTZ,
  -- Two different admins: maker cannot be checker
  CONSTRAINT chk_maker_checker CHECK (approved_by IS NULL OR approved_by <> proposed_by)
);

CREATE INDEX idx_exceptions_status ON exceptions(status);

-- ============================================================
-- LIMITS CONFIG
-- ============================================================
CREATE TABLE limits_config (
  mode VARCHAR(10) PRIMARY KEY CHECK (mode IN ('INTERNAL', 'IMPS', 'NEFT')),
  per_txn_paise BIGINT NOT NULL,
  daily_paise BIGINT NOT NULL
);

-- Default limits (prototype)
INSERT INTO limits_config (mode, per_txn_paise, daily_paise) VALUES
  ('INTERNAL', 20000000, 50000000),  -- INR 2,00,000 / INR 5,00,000
  ('IMPS',     10000000, 30000000),  -- INR 1,00,000 / INR 3,00,000
  ('NEFT',     50000000, 50000000);  -- INR 5,00,000 / INR 5,00,000

-- ============================================================
-- APP SETTINGS
-- ============================================================
CREATE TABLE app_settings (
  key VARCHAR(100) PRIMARY KEY,
  value TEXT NOT NULL
);

INSERT INTO app_settings (key, value) VALUES
  ('beneficiary_cooldown_seconds', '60'),
  ('otp_threshold_paise', '5000000'),  -- INR 50,000
  ('pending_max_age_seconds', '30'),
  ('neft_batch_interval_seconds', '60'),
  ('max_retry_count', '3'),
  ('lockout_duration_minutes', '15'),
  ('max_failed_attempts', '5'),
  ('circuit_breaker_threshold', '5'),
  ('circuit_breaker_cooldown_seconds', '30');

-- ============================================================
-- BANK SIMULATOR STATE (for the simulated bank)
-- ============================================================
CREATE TABLE bank_sim_config (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  mode VARCHAR(20) NOT NULL DEFAULT 'NORMAL'
    CHECK (mode IN ('NORMAL', 'ALWAYS_REJECT', 'TIMEOUT', 'SLOW', 'FLAKY')),
  latency_ms INT NOT NULL DEFAULT 200,
  failure_percent INT NOT NULL DEFAULT 0 CHECK (failure_percent >= 0 AND failure_percent <= 100)
);

INSERT INTO bank_sim_config (id, mode, latency_ms, failure_percent) VALUES (1, 'NORMAL', 200, 0);

-- Bank sim transactions (what the simulated bank "saw")
CREATE TABLE bank_sim_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference VARCHAR(100) NOT NULL UNIQUE,
  amount_paise BIGINT NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'COMPLETED', 'FAILED', 'TIMEOUT')),
  source_account VARCHAR(20),
  destination_account VARCHAR(20),
  destination_ifsc VARCHAR(11),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

-- ============================================================
-- TRIGGERS: Append-only on ledger_entries and audit_log
-- ============================================================

-- Ledger entries: append-only (no UPDATE, no DELETE)
CREATE OR REPLACE FUNCTION prevent_ledger_modification()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'append-only table: ledger_entries cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_ledger_append_only
  BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW
  EXECUTE FUNCTION prevent_ledger_modification();

-- Audit log: append-only (no UPDATE, no DELETE)
CREATE OR REPLACE FUNCTION prevent_audit_modification()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'append-only table: audit_log cannot be modified or deleted';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_append_only
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW
  EXECUTE FUNCTION prevent_audit_modification();

-- ============================================================
-- Trigger to auto-update transfers.updated_at
-- ============================================================
CREATE OR REPLACE FUNCTION update_transfer_timestamp()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_transfer_updated_at
  BEFORE UPDATE ON transfers
  FOR EACH ROW
  EXECUTE FUNCTION update_transfer_timestamp();
