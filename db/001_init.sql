-- Compute credits app. Safe to run more than once.
CREATE TABLE IF NOT EXISTS grants (
  id text PRIMARY KEY, wallet text NOT NULL, credits integer NOT NULL, remaining integer NOT NULL,
  at bigint NOT NULL, until bigint NOT NULL, test boolean NOT NULL DEFAULT false);
CREATE INDEX IF NOT EXISTS grants_wallet ON grants (wallet, until);
CREATE TABLE IF NOT EXISTS spends (
  id text PRIMARY KEY, wallet text NOT NULL, kind text NOT NULL, credits integer NOT NULL,
  at bigint NOT NULL, test boolean NOT NULL DEFAULT false, ok boolean);
CREATE INDEX IF NOT EXISTS spends_wallet ON spends (wallet, at);
CREATE TABLE IF NOT EXISTS sessions (sid text PRIMARY KEY, wallet text NOT NULL, until bigint NOT NULL);
CREATE TABLE IF NOT EXISTS test_credits (wallet text PRIMARY KEY, day text NOT NULL, credits integer NOT NULL);
CREATE TABLE IF NOT EXISTS snapshots (
  id text PRIMARY KEY, at bigint NOT NULL, reason text, holders integer, counted integer, skipped integer,
  budget_usd numeric, source text, given integer, bags jsonb NOT NULL);
-- every creator-fee claim the claimer records; each split spends unallocated claims (LIVE mode only)
CREATE TABLE IF NOT EXISTS fee_claims (
  signature text PRIMARY KEY, at bigint NOT NULL, sol numeric NOT NULL, usd numeric NOT NULL, allocated_at bigint);
CREATE TABLE IF NOT EXISTS settings (key text PRIMARY KEY, value jsonb NOT NULL);
