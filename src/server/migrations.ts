import type { PluginSqlMigration } from '@sidelineos/plugin-sdk';

/**
 * Vorwärtskompatible SQL-Migrationen für `plugin_runbook`.
 * Eingebettet für Zero-Runtime-Filesystem-Abhängigkeit in `dist/server.js`.
 */
export const RUNBOOK_MIGRATIONS: readonly PluginSqlMigration[] = [
  {
    name: '001_init_plugin_runbook',
    sql: `
CREATE TABLE IF NOT EXISTS block_definitions (
  id TEXT PRIMARY KEY,
  scope_type TEXT NOT NULL CHECK (scope_type IN ('user', 'space')),
  scope_id TEXT NOT NULL,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  placement TEXT NOT NULL CHECK (placement IN ('meta', 'timeline', 'both')) DEFAULT 'both',
  visual_json TEXT NOT NULL,
  fields_json TEXT NOT NULL,
  default_duration_mode TEXT NOT NULL CHECK (default_duration_mode IN ('fixed_duration', 'until_next_anchor')) DEFAULT 'fixed_duration',
  default_duration_minutes INTEGER,
  default_rules_json TEXT NOT NULL,
  default_payload_json TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (scope_type, scope_id, slug)
);

CREATE INDEX IF NOT EXISTS idx_runbook_block_defs_scope
  ON block_definitions (scope_type, scope_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS runbooks (
  id TEXT PRIMARY KEY,
  scope_type TEXT NOT NULL CHECK (scope_type IN ('user', 'space')),
  scope_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('event', 'draft', 'template')) DEFAULT 'draft',
  status TEXT NOT NULL CHECK (status IN ('draft', 'published', 'archived')) DEFAULT 'draft',
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  template_category TEXT NOT NULL DEFAULT 'Training',
  event_uri TEXT,
  event_snapshot_json TEXT,
  start_time TEXT NOT NULL DEFAULT '18:30',
  end_time TEXT,
  meta_blocks_json TEXT NOT NULL DEFAULT '[]',
  sections_json TEXT NOT NULL DEFAULT '[]',
  slots_json TEXT NOT NULL DEFAULT '[]',
  couplings_json TEXT NOT NULL DEFAULT '[]',
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_runbooks_scope_kind
  ON runbooks (scope_type, scope_id, kind, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_runbooks_event_uri
  ON runbooks (scope_type, scope_id, event_uri)
  WHERE event_uri IS NOT NULL;
`,
  },
  {
    name: '002_sub_runbooks',
    sql: `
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
`,
  },
];
