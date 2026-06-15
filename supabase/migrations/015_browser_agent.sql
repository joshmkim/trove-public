-- ─────────────────────────────────────────────────────────────────────────────
-- 015_browser_agent.sql
-- Adds agent_sessions table and website_credentials to vendors.
-- ─────────────────────────────────────────────────────────────────────────────

-- ── Encrypted vendor credentials ─────────────────────────────────────────────
ALTER TABLE vendors
  ADD COLUMN IF NOT EXISTS website_credentials JSONB;
-- Shape: { "iv": "<hex>", "ciphertext": "<hex>", "authTag": "<hex>" }
-- Encrypted with AES-256-GCM using AGENT_CREDENTIAL_ENCRYPTION_KEY env var.
-- NOT included in any existing fetchVendorsWithProducts query (explicit col list).

-- ── Agent sessions ────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS agent_sessions (
  id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id            UUID        NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  vendor_id           UUID        NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
  order_item_ids      UUID[]      NOT NULL DEFAULT '{}',
  status              TEXT        NOT NULL DEFAULT 'planning'
                      CHECK (status IN (
                        'planning',
                        'awaiting_approval',
                        'executing',
                        'paused',
                        'completed',
                        'failed',
                        'cancelled'
                      )),
  plan                JSONB,
  execution_log       JSONB       NOT NULL DEFAULT '[]',
  error_message       TEXT,
  confirmation_number TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS agent_sessions_order_idx  ON agent_sessions (order_id);
CREATE INDEX IF NOT EXISTS agent_sessions_vendor_idx ON agent_sessions (vendor_id);
CREATE INDEX IF NOT EXISTS agent_sessions_status_idx ON agent_sessions (status);

-- ── Auto-update updated_at ────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS agent_sessions_updated_at ON agent_sessions;
CREATE TRIGGER agent_sessions_updated_at
  BEFORE UPDATE ON agent_sessions
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ── RLS (match project's permissive anon model) ───────────────────────────────
ALTER TABLE agent_sessions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "anon_read_agent_sessions"  ON agent_sessions;
DROP POLICY IF EXISTS "anon_write_agent_sessions" ON agent_sessions;

CREATE POLICY "anon_read_agent_sessions"
  ON agent_sessions FOR SELECT TO anon USING (true);
CREATE POLICY "anon_write_agent_sessions"
  ON agent_sessions FOR ALL TO anon USING (true) WITH CHECK (true);
