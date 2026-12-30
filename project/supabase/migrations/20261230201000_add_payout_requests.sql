/*
# HostMeUp - Payout Requests

## Overview
Adds the payout_requests table so users can request withdrawals of their earnings to a bank account.

## New Tables

### payout_requests
- Payout/withdrawal requests from users to their bank account.
- `id` (uuid, PK, default gen_random_uuid()) — unique request id.
- `user_id` (uuid, NOT NULL, references profiles) — the user requesting the payout.
- `amount` (numeric, NOT NULL) — payout amount.
- `bank_name` (text, NOT NULL) — destination bank name.
- `account_holder` (text, NOT NULL) — name on the bank account.
- `account_number` (text, NOT NULL) — bank account number (masked in UI, never shown fully).
- `branch_code` (text, optional) — bank branch code.
- `account_type` (text, NOT NULL, CHECK 'cheque'|'savings'|'transmission') — account type.
- `status` (text, default 'pending', CHECK 'pending'|'approved'|'paid'|'rejected') — request status.
- `processed_at` (timestamptz, nullable) — when the payout was processed.
- `created_at` (timestamptz, default now()) — request creation time.

## Security (RLS)
- **payout_requests**: users can SELECT and INSERT only their own rows (auth.uid() = user_id). Admins (profiles.is_admin = true) can SELECT all rows and UPDATE status/processed_at.
*/

-- ============ PAYOUT_REQUESTS ============
CREATE TABLE IF NOT EXISTS payout_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  amount numeric NOT NULL,
  bank_name text NOT NULL,
  account_holder text NOT NULL,
  account_number text NOT NULL,
  branch_code text,
  account_type text NOT NULL CHECK (account_type IN ('cheque', 'savings', 'transmission')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'paid', 'rejected')),
  processed_at timestamptz,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE payout_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "payout_requests_select_own" ON payout_requests;
CREATE POLICY "payout_requests_select_own"
  ON payout_requests FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "payout_requests_insert_own" ON payout_requests;
CREATE POLICY "payout_requests_insert_own"
  ON payout_requests FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "payout_requests_select_admin" ON payout_requests;
CREATE POLICY "payout_requests_select_admin"
  ON payout_requests FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND is_admin));

DROP POLICY IF EXISTS "payout_requests_update_admin" ON payout_requests;
CREATE POLICY "payout_requests_update_admin"
  ON payout_requests FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND is_admin))
  WITH CHECK (EXISTS (SELECT 1 FROM profiles WHERE id = auth.uid() AND is_admin));

-- ============ INDEXES ============
CREATE INDEX IF NOT EXISTS idx_payout_requests_user_id ON payout_requests(user_id);
CREATE INDEX IF NOT EXISTS idx_payout_requests_status ON payout_requests(status);
