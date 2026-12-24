-- migrations/0041_audit_moderation_actions.sql
-- Add the audit actions the moderator tools write (privacy round 1, piece 5):
--   review_redacted          (entity 'review')  admin hid part of a review, or one answer, from the public version
--   review_redaction_undone  (entity 'review')  admin undid a redaction
--   review_sent_back         (entity 'review')  admin returned a review to its author with a reason
--   review_landlord_updated  (entity 'review')  admin corrected the reviewer-typed landlord or manager name
-- SQLite cannot ALTER a CHECK constraint, so the table is rebuilt (0014/0028/0030/0038 pattern):
-- create audit_logs_v6, copy every row with its id, drop, rename, recreate the four indexes.
--
-- The starting point is 0038's definition, which lives on feat/tenant-protections and is
-- already on production: every column, default, allowed action (verification_viewed included)
-- and allowed entity is 0038's, and only the four actions above are new. Leaving out
-- verification_viewed would stop every proof-of-address view, because that writer fails closed.
-- src/lib/__tests__/moderationMigrations.test.ts holds 0037's and 0038's lists as fixtures and
-- fails if this list stops being a superset of 0038's.
--
-- This file does not need 0038 to have run first: every column has been the same since 0013,
-- so the copy works from 0030's table (this branch's test schema) or 0038's (production).
--
-- No PRAGMA: audit_logs has no foreign keys and nothing references it. The copy keeps every
-- id, and no code deletes audit rows, so the AUTOINCREMENT counter carries on from the
-- highest id as before.
--
-- A re-run is harmless only while this is the newest rebuild of the table. Once a later
-- migration rebuilds it, re-running this file would put this CHECK list back, so after
-- applying it, do not re-run it.
--
-- If a run stops after the INSERT and before the DROP, the original table is untouched and a
-- re-run fails at the INSERT on a duplicate id. Drop the copy table (DROP TABLE audit_logs_v6)
-- and run the file again. If a run stops between the DROP and the RENAME, a re-run stops at
-- the INSERT (no audit_logs to copy from) and changes nothing; finish by hand with the RENAME
-- and the four CREATE INDEX statements below.
--
-- PRODUCTION NOTE: apply with `wrangler d1 execute --remote --file`, never
-- `migrations apply --remote`, BEFORE the branch that writes these actions is pushed or its
-- preview is used. Previews share the production D1 binding, so a preview runs this code
-- against production. The live code writes none of the new actions, so applying it first is
-- safe. Back up audit_logs first and verify the row count after. See migrations/AGENTS.md.

CREATE TABLE IF NOT EXISTS audit_logs_v6 (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    admin_user_id TEXT NOT NULL,
    admin_ip TEXT NOT NULL,
    action_type TEXT NOT NULL CHECK (action_type IN (
        -- reviews
        'review_approved', 'review_rejected', 'review_flagged', 'review_pending',
        'review_deleted',
        -- disputes
        'dispute_resolved', 'dispute_dismissed', 'dispute_upheld', 'dispute_partially_valid',
        -- landlords
        'landlord_created', 'landlord_updated', 'landlord_deleted',
        -- buildings
        'building_updated', 'building_deleted', 'buildings_bulk_deleted',
        -- property managers
        'manager_created', 'manager_updated',
        -- verification
        'verification_approved', 'verification_rejected',
        -- users / admin privilege
        'admin_granted', 'admin_revoked',
        -- bug reports
        'bug_report_updated',
        -- public records (migration 0030)
        'records_pulled', 'record_correction_resolved',
        -- proof-of-address document views (migration 0038)
        'verification_viewed',
        -- moderator tools (migration 0041)
        'review_redacted', 'review_redaction_undone', 'review_sent_back', 'review_landlord_updated'
    )),
    -- MAINTENANCE: this list must be extended in the same change that introduces a
    -- new action type. A missing value fails the INSERT, and createAuditLog is
    -- best-effort, so the failure is invisible unless you are reading logs.
    -- verification_viewed is the exception: its writer fails closed, so a missing value
    -- stops every document view instead.
    entity_type TEXT NOT NULL CHECK (entity_type IN (
        'review', 'dispute', 'landlord', 'building',
        'manager', 'verification', 'user', 'bug_report'
    )),
    entity_id TEXT NOT NULL,
    old_value TEXT,
    new_value TEXT,
    notes TEXT
);

INSERT INTO audit_logs_v6 (
    id, created_at, admin_user_id, admin_ip, action_type,
    entity_type, entity_id, old_value, new_value, notes
)
SELECT
    id, created_at, admin_user_id, admin_ip, action_type,
    entity_type, entity_id, old_value, new_value, notes
FROM audit_logs;

DROP TABLE audit_logs;

ALTER TABLE audit_logs_v6 RENAME TO audit_logs;

CREATE INDEX IF NOT EXISTS idx_audit_admin ON audit_logs(admin_user_id);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_audit_action ON audit_logs(action_type);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id);
