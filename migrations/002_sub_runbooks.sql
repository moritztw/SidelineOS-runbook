-- SidelineOS-runbook Migration 002 (SDK v3.0, Schema plugin_runbook)
-- Additiv & idempotent: Sub-Runbooks ("Runbook im Runbook" bis 3 Ebenen),
-- Delegation in den persönlichen Bereich und Live-Verknüpfung von Entwürfen.

ALTER TABLE runbooks
  ADD COLUMN IF NOT EXISTS parent_runbook_id TEXT;

ALTER TABLE runbooks
  ADD COLUMN IF NOT EXISTS parent_slot_id TEXT;

ALTER TABLE runbooks
  ADD COLUMN IF NOT EXISTS delegated_to_user_uuid TEXT;

CREATE INDEX IF NOT EXISTS idx_runbooks_parent
  ON runbooks (parent_runbook_id)
  WHERE parent_runbook_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_runbooks_delegated
  ON runbooks (delegated_to_user_uuid)
  WHERE delegated_to_user_uuid IS NOT NULL;

CREATE TABLE IF NOT EXISTS runbook_links (
  id TEXT PRIMARY KEY,
  parent_runbook_id TEXT NOT NULL,
  parent_slot_id TEXT NOT NULL,
  child_runbook_id TEXT NOT NULL,
  link_mode TEXT NOT NULL CHECK (link_mode IN ('instance', 'linked_draft')),
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (parent_runbook_id, parent_slot_id)
);

CREATE INDEX IF NOT EXISTS idx_runbook_links_parent
  ON runbook_links (parent_runbook_id);

CREATE INDEX IF NOT EXISTS idx_runbook_links_child
  ON runbook_links (child_runbook_id);
