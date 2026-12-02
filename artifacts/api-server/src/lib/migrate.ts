import { pool } from "@workspace/db";
import { logger } from "./logger";

export async function runAppMigrations(): Promise<void> {
  const client = await pool.connect();
  try {
    // Optional localized labels for custom ticket statuses.
    await client.query(`
      ALTER TABLE ticket_statuses
        ADD COLUMN IF NOT EXISTS label_it TEXT,
        ADD COLUMN IF NOT EXISTS label_en TEXT;
    `);

    // Add ticket_number column if it doesn't exist
    await client.query(`
      ALTER TABLE tickets ADD COLUMN IF NOT EXISTS ticket_number INTEGER;
    `);

    // Preserve who recorded a resolution note and when without storing it as a comment.
    await client.query(`
      ALTER TABLE tickets
        ADD COLUMN IF NOT EXISTS resolution_note_by INTEGER
          REFERENCES users(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS resolution_note_at TIMESTAMPTZ;
    `);

    // Store the total time spent on a ticket as whole minutes.
    await client.query(`
      ALTER TABLE tickets ADD COLUMN IF NOT EXISTS worked_minutes INTEGER;
    `);

    // Keep a safe snapshot of why a newly received email was associated with a client.
    await client.query(`
      ALTER TABLE tickets
        ADD COLUMN IF NOT EXISTS email_client_association_reason TEXT,
        ADD COLUMN IF NOT EXISTS email_client_association_source TEXT,
        ADD COLUMN IF NOT EXISTS email_client_association_forwarded BOOLEAN,
        ADD COLUMN IF NOT EXISTS email_original_sender TEXT,
        ADD COLUMN IF NOT EXISTS email_original_recipient TEXT;
    `);

    // Track whether recorded extra work has already been billed.
    await client.query(`
      ALTER TABLE tickets
        ADD COLUMN IF NOT EXISTS worked_billing_status TEXT NOT NULL DEFAULT 'unbilled';
    `);

    // Keep deleted tickets recoverable in the trash for the retention period.
    await client.query(`
      ALTER TABLE tickets ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;
      CREATE INDEX IF NOT EXISTS tickets_deleted_at_idx ON tickets (organization_id, deleted_at);
    `);

    // Backfill ticket_number for rows that don't have it yet,
    // assigning per-organization sequential numbers starting from 1
    await client.query(`
      WITH ranked AS (
        SELECT id,
               ROW_NUMBER() OVER (
                 PARTITION BY COALESCE(organization_id, 0)
                 ORDER BY created_at, id
               ) AS rn
        FROM tickets
        WHERE ticket_number IS NULL
      )
      UPDATE tickets t
      SET ticket_number = r.rn
      FROM ranked r
      WHERE t.id = r.id;
    `);

    // Add updated_at column to ticket_comments if it doesn't exist
    await client.query(`
      ALTER TABLE ticket_comments ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;
    `);

    // Backfill onboarding_done: organisations that pre-date the onboarding feature
    // (created before 2026-05-22) should be treated as already onboarded so their
    // admins are never shown the onboarding screen on login.
    // New orgs registered after this date are explicitly created with onboarding_done=false
    // by the register and Google OAuth routes and must complete the onboarding flow.
    await client.query(`
      UPDATE organizations
      SET onboarding_done = true
      WHERE onboarding_done = false
        AND created_at < '2026-05-22T00:00:00Z';
    `);

    // Remove legacy IMAP email_channels rows and orphaned settings keys
    await client.query(`
      DELETE FROM email_channels WHERE type = 'imap';
    `);
    await client.query(`
      DELETE FROM settings WHERE key LIKE 'org_%_imap_config'
         OR key LIKE 'email_channel_%_status'
         OR key LIKE 'org_%_gmail_%'
         OR key LIKE 'org_%_microsoft_%';
    `);

    // Add clients_enabled column to organizations if it doesn't exist
    await client.query(`
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS clients_enabled BOOLEAN NOT NULL DEFAULT true;
    `);

    // Email tickets can keep pending client suggestions until an admin confirms them.
    // Sender and domain rules are persisted separately and remain organization-scoped.
    await client.query(`
      ALTER TABLE tickets
        ADD COLUMN IF NOT EXISTS suggested_client_id INTEGER
        CONSTRAINT tickets_suggested_client_id_clients_id_fk
        REFERENCES clients(id) ON DELETE SET NULL;
      CREATE INDEX IF NOT EXISTS tickets_suggested_client_id_idx
        ON tickets (suggested_client_id);

      CREATE TABLE IF NOT EXISTS email_client_sender_rules (
        id SERIAL PRIMARY KEY,
        organization_id INTEGER NOT NULL
          CONSTRAINT email_client_sender_rules_organization_id_organizations_id_fk
          REFERENCES organizations(id) ON DELETE CASCADE,
        sender_email TEXT NOT NULL,
        client_id INTEGER NOT NULL
          CONSTRAINT email_client_sender_rules_client_id_clients_id_fk
          REFERENCES clients(id) ON DELETE CASCADE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT email_client_sender_rules_org_email_uniq UNIQUE (organization_id, sender_email)
      );
      CREATE INDEX IF NOT EXISTS email_client_sender_rules_client_idx
        ON email_client_sender_rules (client_id);

      CREATE TABLE IF NOT EXISTS email_client_domain_rules (
        id SERIAL PRIMARY KEY,
        organization_id INTEGER NOT NULL
          CONSTRAINT email_client_domain_rules_organization_id_organizations_id_fk
          REFERENCES organizations(id) ON DELETE CASCADE,
        domain TEXT NOT NULL,
        client_id INTEGER NOT NULL
          CONSTRAINT email_client_domain_rules_client_id_clients_id_fk
          REFERENCES clients(id) ON DELETE CASCADE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT email_client_domain_rules_org_domain_uniq UNIQUE (organization_id, domain)
      );
      CREATE INDEX IF NOT EXISTS email_client_domain_rules_client_idx
        ON email_client_domain_rules (client_id);

      ALTER TABLE email_client_sender_rules
        ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
      ALTER TABLE email_client_domain_rules
        ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
    `);

    // Persist only whether this organization tried a referral code, not the code or referrer identity.
    await client.query(`
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS referral_attempted BOOLEAN NOT NULL DEFAULT false;
    `);

    // Hide organizations only from the superadmin list; organization data and user access remain unchanged.
    await client.query(`
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS hidden_from_superadmin BOOLEAN NOT NULL DEFAULT false;
    `);

    // Shared workspaces are separate tenants; member accounts retain billing in their home organization.
    await client.query(`
      CREATE TABLE IF NOT EXISTS app_migrations (
        key TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
    await client.query(`
      ALTER TABLE organizations
        ADD COLUMN IF NOT EXISTS is_shared_workspace BOOLEAN NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS external_sharing_enabled BOOLEAN NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS billing_owner_organization_id INTEGER
          REFERENCES organizations(id) ON DELETE SET NULL;
      CREATE TABLE IF NOT EXISTS workspace_memberships (
        id SERIAL PRIMARY KEY,
        workspace_organization_id INTEGER NOT NULL
          REFERENCES organizations(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role TEXT NOT NULL DEFAULT 'user',
        permission_overrides TEXT NOT NULL DEFAULT '{}',
        sponsored BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT workspace_memberships_workspace_user_uniq
          UNIQUE (workspace_organization_id, user_id)
      );
      CREATE INDEX IF NOT EXISTS workspace_memberships_user_idx
        ON workspace_memberships (user_id);
      CREATE TABLE IF NOT EXISTS workspace_invite_tokens (
        id SERIAL PRIMARY KEY,
        token TEXT NOT NULL UNIQUE,
        workspace_organization_id INTEGER NOT NULL
          REFERENCES organizations(id) ON DELETE CASCADE,
        created_by_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        invitee_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        invitee_role TEXT NOT NULL DEFAULT 'user',
        expires_at TIMESTAMPTZ NOT NULL,
        revoked_at TIMESTAMPTZ,
        accepted_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      ALTER TABLE workspace_invite_tokens
        ADD COLUMN IF NOT EXISTS invitee_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        ADD COLUMN IF NOT EXISTS invitee_role TEXT NOT NULL DEFAULT 'user',
        ADD COLUMN IF NOT EXISTS accepted_at TIMESTAMPTZ;
      CREATE INDEX IF NOT EXISTS workspace_invite_tokens_workspace_idx
        ON workspace_invite_tokens (workspace_organization_id);
      CREATE INDEX IF NOT EXISTS workspace_invite_tokens_invitee_idx
        ON workspace_invite_tokens (invitee_user_id);
      ALTER TABLE notifications
        ADD COLUMN IF NOT EXISTS workspace_invite_id INTEGER
          REFERENCES workspace_invite_tokens(id) ON DELETE SET NULL;
    `);
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM app_migrations
          WHERE key = 'workspace_invite_notification_links_v1'
        ) THEN
          UPDATE notifications n
          SET workspace_invite_id = invite.id
          FROM workspace_invite_tokens invite
          JOIN organizations workspace ON workspace.id = invite.workspace_organization_id
          JOIN users inviter ON inviter.id = invite.created_by_user_id
          WHERE n.user_id = invite.invitee_user_id
            AND n.workspace_invite_id IS NULL
            AND invite.revoked_at IS NULL
            AND invite.accepted_at IS NULL
            AND invite.expires_at > NOW()
            AND (
              n.notification_text = 'Hai ricevuto un invito da '
                || COALESCE(inviter.name, 'un amministratore')
                || ' a collaborare nello spazio condiviso '
                || workspace.name
                || '. Apri l''email per accettare l''invito.'
              OR n.notification_text = 'Hai ricevuto un invito da '
                || COALESCE(inviter.name, 'un amministratore')
                || ' a collaborare nello spazio condiviso '
                || workspace.name
                || '. Puoi accettare direttamente da questa notifica.'
            );
          INSERT INTO app_migrations (key) VALUES ('workspace_invite_notification_links_v1');
        END IF;
      END $$;
    `);
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM app_migrations
          WHERE key = 'workspace_invite_notification_action_copy_v1'
        ) THEN
          UPDATE notifications
          SET notification_text = replace(
            notification_text,
            'Apri l''email per accettare l''invito.',
            'Puoi accettare direttamente da questa notifica.'
          )
          WHERE workspace_invite_id IS NOT NULL
            AND notification_text LIKE '%Apri l''email per accettare l''invito.';
          INSERT INTO app_migrations (key) VALUES ('workspace_invite_notification_action_copy_v1');
        END IF;
      END $$;
    `);
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM app_migrations
          WHERE key = 'workspace_external_sharing_enabled'
        ) THEN
          UPDATE organizations
          SET external_sharing_enabled = true
          WHERE is_shared_workspace = true;
          INSERT INTO app_migrations (key) VALUES ('workspace_external_sharing_enabled');
        END IF;
      END $$;
    `);

    // Keep each user's notifications scoped to the workspace that generated them.
    await client.query(`
      ALTER TABLE notifications
        ADD COLUMN IF NOT EXISTS organization_id INTEGER
          REFERENCES organizations(id) ON DELETE CASCADE;
      UPDATE notifications n SET organization_id = t.organization_id
        FROM tickets t WHERE n.ticket_id = t.id AND n.organization_id IS NULL;
      UPDATE notifications n SET organization_id = u.organization_id
        FROM users u WHERE n.user_id = u.id AND n.organization_id IS NULL;
      CREATE INDEX IF NOT EXISTS notifications_organization_id_idx
        ON notifications (organization_id, user_id);
    `);

    // Create sticky_notes table
    await client.query(`
      CREATE TABLE IF NOT EXISTS sticky_notes (
        id SERIAL PRIMARY KEY,
        organization_id INTEGER REFERENCES organizations(id) ON DELETE CASCADE,
        created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        text TEXT NOT NULL DEFAULT '',
        color VARCHAR(32) NOT NULL DEFAULT 'yellow',
        visibility VARCHAR(32) NOT NULL DEFAULT 'private',
        target_group_name VARCHAR(128),
        target_user_ids TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // Create sticky_note_user_states table (id PK + unique constraint matches Drizzle schema)
    await client.query(`
      CREATE TABLE IF NOT EXISTS sticky_note_user_states (
        id SERIAL PRIMARY KEY,
        note_id INTEGER NOT NULL REFERENCES sticky_notes(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        position_x INTEGER NOT NULL DEFAULT 100,
        position_y INTEGER NOT NULL DEFAULT 100,
        closed BOOLEAN NOT NULL DEFAULT false,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT sticky_note_user_uniq UNIQUE (note_id, user_id)
      );
    `);

    // Add width/height columns to sticky_note_user_states for per-user resize persistence
    await client.query(`
      ALTER TABLE sticky_note_user_states ADD COLUMN IF NOT EXISTS width INTEGER;
      ALTER TABLE sticky_note_user_states ADD COLUMN IF NOT EXISTS height INTEGER;
    `);

    // Add UTM tracking columns to organizations
    await client.query(`
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS utm_source TEXT;
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS utm_medium TEXT;
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS utm_campaign TEXT;
    `);

    // Add layout column to clients for team-shared dashboard block order/visibility
    await client.query(`
      ALTER TABLE clients ADD COLUMN IF NOT EXISTS layout JSONB;
    `);

    // Add shared layout column to organizations for org-wide client block layout
    await client.query(`
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS client_shared_layout JSONB;
    `);

    // Add checkedById and checkedAt to ticket_checklist_items for "checked by" tooltip
    await client.query(`
      ALTER TABLE ticket_checklist_items
        ADD COLUMN IF NOT EXISTS checked_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS checked_at TIMESTAMPTZ;
    `);

    // Create bug_reports table for superadmin bug report tracking
    await client.query(`
      CREATE TABLE IF NOT EXISTS bug_reports (
        id SERIAL PRIMARY KEY,
        user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        organization_id INTEGER REFERENCES organizations(id) ON DELETE SET NULL,
        user_name TEXT NOT NULL,
        user_email TEXT NOT NULL,
        description TEXT NOT NULL,
        current_page TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'pending',
        reply_text TEXT,
        replied_at TIMESTAMPTZ,
        processed_at TIMESTAMPTZ,
        is_read BOOLEAN NOT NULL DEFAULT false,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS bug_reports_status_idx ON bug_reports (status);
      CREATE INDEX IF NOT EXISTS bug_reports_created_at_idx ON bug_reports (created_at);
      CREATE INDEX IF NOT EXISTS bug_reports_is_read_idx ON bug_reports (is_read);
    `);

    // Add reminder columns to appointments table
    await client.query(`
      ALTER TABLE appointments
        ADD COLUMN IF NOT EXISTS reminder_minutes INTEGER NOT NULL DEFAULT 60,
        ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS is_all_day BOOLEAN NOT NULL DEFAULT false;
    `);

    // Add notes2 column to clients for second fixed-notes block
    await client.query(`
      ALTER TABLE clients ADD COLUMN IF NOT EXISTS notes2 TEXT;
    `);

    // Add tour_done and registered_via_invite columns to users for invite onboarding flow
    await client.query(`
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS tour_done BOOLEAN NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS registered_via_invite BOOLEAN NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS preferred_language TEXT;
    `);

    // Backfill org shared layout: ensure fixed-notes-2 block is present for all existing orgs
    await client.query(`
      UPDATE organizations
      SET client_shared_layout = (
        CASE
          WHEN client_shared_layout IS NULL THEN
            '[{"id":"company-info","instanceId":"company-info","visible":true},{"id":"fixed-notes","instanceId":"fixed-notes","visible":true},{"id":"fixed-notes-2","instanceId":"fixed-notes-2","visible":true},{"id":"client-notes","instanceId":"client-notes","visible":true},{"id":"linked-tickets","instanceId":"linked-tickets","visible":true}]'::jsonb
          WHEN NOT EXISTS (
            SELECT 1 FROM jsonb_array_elements(client_shared_layout) AS b
            WHERE b->>'instanceId' = 'fixed-notes-2'
          ) THEN
            client_shared_layout || '[{"id":"fixed-notes-2","instanceId":"fixed-notes-2","visible":true}]'::jsonb
          ELSE
            client_shared_layout
        END
      )
      WHERE client_shared_layout IS NULL
         OR NOT EXISTS (
           SELECT 1 FROM jsonb_array_elements(client_shared_layout) AS b
           WHERE b->>'instanceId' = 'fixed-notes-2'
         );
    `);

    // Add trial reminder flag columns to organizations
    await client.query(`
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS trial_reminder_sent_at TIMESTAMPTZ;
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS trial_expired_reminder_sent_at TIMESTAMPTZ;
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS subscription_expiry_reminder_key TEXT;
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS subscription_expiry_reminder_sent_at TIMESTAMPTZ;
    `);

    // Backfill: orgs whose trial is already expired (and no subscription) should have
    // the expired-reminder flag set immediately so the job never sends a retroactive email.
    await client.query(`
      UPDATE organizations o
      SET trial_expired_reminder_sent_at = NOW()
      WHERE o.trial_expired_reminder_sent_at IS NULL
        AND EXISTS (
          SELECT 1 FROM users u
          WHERE u.organization_id = o.id
            AND u.role = 'admin'
            AND u.is_active = true
            AND u.trial_ends_at IS NOT NULL
            AND u.trial_ends_at < NOW()
            AND u.stripe_subscription_id IS NULL
        );
    `);

    // Add custom entity term columns to organizations
    await client.query(`
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS entity_singular TEXT;
      ALTER TABLE organizations ADD COLUMN IF NOT EXISTS entity_plural TEXT;
    `);

    // Closure emails are opt-in. Apply the default to existing organizations once,
    // without overwriting a later admin choice on subsequent server starts.
    await client.query(`
      CREATE TABLE IF NOT EXISTS app_migrations (
        key TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      ALTER TABLE organizations
        ADD COLUMN IF NOT EXISTS send_closure_email BOOLEAN NOT NULL DEFAULT false;
      ALTER TABLE organizations
        ALTER COLUMN send_closure_email SET DEFAULT false;
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM app_migrations
          WHERE key = 'closure_email_opt_in_default'
        ) THEN
          UPDATE organizations SET send_closure_email = false;
          INSERT INTO app_migrations (key) VALUES ('closure_email_opt_in_default');
        END IF;
      END $$;
    `);

    // Worked time is enabled by default for all organizations. When disabled,
    // the historical values remain stored but are hidden from the ticket UI and reports.
    await client.query(`
      ALTER TABLE organizations
        ADD COLUMN IF NOT EXISTS worked_time_enabled BOOLEAN NOT NULL DEFAULT true;
    `);

    // Optional timer module. Existing manual worked-time records remain untouched.
    await client.query(`
      ALTER TABLE organizations
        ADD COLUMN IF NOT EXISTS time_tracking_module_enabled BOOLEAN NOT NULL DEFAULT false;
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS hourly_compensated BOOLEAN NOT NULL DEFAULT false;
      ALTER TABLE tickets
        ADD COLUMN IF NOT EXISTS time_tracking_enabled BOOLEAN NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS time_tracking_billable BOOLEAN NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS time_tracking_compensation_override BOOLEAN;
      CREATE TABLE IF NOT EXISTS ticket_time_sessions (
        id SERIAL PRIMARY KEY,
        organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        ended_at TIMESTAMPTZ,
        client_billable BOOLEAN NOT NULL DEFAULT false,
        collaborator_recognizable BOOLEAN NOT NULL DEFAULT false
      );
      CREATE INDEX IF NOT EXISTS ticket_time_sessions_org_started_idx
        ON ticket_time_sessions (organization_id, started_at);
      CREATE INDEX IF NOT EXISTS ticket_time_sessions_ticket_idx
        ON ticket_time_sessions (ticket_id, started_at);
      CREATE INDEX IF NOT EXISTS ticket_time_sessions_user_idx
        ON ticket_time_sessions (user_id, started_at);
      CREATE UNIQUE INDEX IF NOT EXISTS ticket_time_sessions_one_active_per_user
        ON ticket_time_sessions (user_id) WHERE ended_at IS NULL;
    `);
    await client.query(`
      ALTER TABLE ticket_time_sessions
        ADD COLUMN IF NOT EXISTS collaborator_invoice_received BOOLEAN NOT NULL DEFAULT false;
    `);
    await client.query(`
      UPDATE ticket_statuses
      SET label = 'In attesa'
      WHERE key = 'waiting_client'
        AND label = 'In attesa cliente';
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS ticket_time_session_edits (
        id SERIAL PRIMARY KEY,
        organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
        session_id INTEGER NOT NULL REFERENCES ticket_time_sessions(id) ON DELETE CASCADE,
        collaborator_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        edited_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        previous_duration_minutes INTEGER NOT NULL,
        updated_duration_minutes INTEGER NOT NULL,
        previous_client_billable BOOLEAN NOT NULL,
        updated_client_billable BOOLEAN NOT NULL,
        previous_collaborator_recognizable BOOLEAN NOT NULL,
        updated_collaborator_recognizable BOOLEAN NOT NULL,
        edited_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS ticket_time_session_edits_ticket_idx
        ON ticket_time_session_edits (ticket_id, edited_at);
      CREATE INDEX IF NOT EXISTS ticket_time_session_edits_collaborator_idx
        ON ticket_time_session_edits (collaborator_id, edited_at);
    `);

    // Daily reports — operator EOD report saved in DB; colleagues see badge + auto-briefing
    await client.query(`
      CREATE TABLE IF NOT EXISTS daily_reports (
        id SERIAL PRIMARY KEY,
        organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        author_user_id INTEGER NOT NULL REFERENCES users(id),
        date DATE NOT NULL,
        content TEXT NOT NULL,
        tickets_snapshot JSONB,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS daily_reports_org_date_idx ON daily_reports (organization_id, date);
    `);

    // Add location column to daily_reports (for sede-aware reports)
    await client.query(`
      ALTER TABLE daily_reports ADD COLUMN IF NOT EXISTS location TEXT;
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS daily_report_reads (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        daily_report_id INTEGER NOT NULL REFERENCES daily_reports(id) ON DELETE CASCADE,
        read_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT daily_report_reads_user_report_uniq UNIQUE (user_id, daily_report_id)
      );
    `);

    await client.query(`
      ALTER TABLE notifications
        ADD COLUMN IF NOT EXISTS daily_report_id INTEGER
        REFERENCES daily_reports(id) ON DELETE CASCADE;
    `);

    // Attach older report notifications to their report when their author and
    // publication time identify a single close match. Leave ambiguous/unmatched
    // rows untouched rather than linking them to the wrong report.
    await client.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM app_migrations
          WHERE key = 'daily_report_notification_links'
        ) THEN
          WITH ranked_matches AS (
            SELECT
              n.id AS notification_id,
              dr.id AS report_id,
              ROW_NUMBER() OVER (
                PARTITION BY n.id
                ORDER BY ABS(EXTRACT(EPOCH FROM (n.created_at - dr.created_at))), dr.id DESC
              ) AS match_rank,
              COUNT(*) OVER (PARTITION BY n.id) AS match_count
            FROM notifications n
            JOIN users recipient ON recipient.id = n.user_id
            JOIN daily_reports dr ON dr.organization_id = recipient.organization_id
            JOIN users author ON author.id = dr.author_user_id
            WHERE n.type = 'daily_report_submitted'
              AND n.daily_report_id IS NULL
              AND n.notification_text = author.name || ' ha pubblicato il report di oggi'
              AND n.created_at >= dr.created_at - INTERVAL '10 seconds'
              AND n.created_at < dr.created_at + INTERVAL '5 minutes'
          )
          UPDATE notifications n
          SET daily_report_id = ranked_matches.report_id
          FROM ranked_matches
          WHERE n.id = ranked_matches.notification_id
            AND ranked_matches.match_rank = 1
            AND ranked_matches.match_count = 1;

          INSERT INTO app_migrations (key) VALUES ('daily_report_notification_links');
        END IF;
      END $$;
    `);

    // Ticket visibility: existing tickets remain visible to the organization.
    await client.query(`
      ALTER TABLE tickets
        ADD COLUMN IF NOT EXISTS visibility TEXT NOT NULL DEFAULT 'organization';
      ALTER TABLE inbound_email_channels
        ADD COLUMN IF NOT EXISTS default_visibility TEXT NOT NULL DEFAULT 'organization';
    `);

    // Referral attribution and one-time Stripe reward ledger.
    await client.query(`
      CREATE TABLE IF NOT EXISTS referral_codes (
        id SERIAL PRIMARY KEY,
        organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        code TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS referral_codes_organization_uniq
        ON referral_codes (organization_id);
      CREATE UNIQUE INDEX IF NOT EXISTS referral_codes_code_uniq
        ON referral_codes (code);

      CREATE TABLE IF NOT EXISTS pending_referral_attributions (
        id SERIAL PRIMARY KEY,
        referred_organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        code TEXT NOT NULL,
        attempts INTEGER NOT NULL DEFAULT 0,
        retry_after TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS pending_referral_attributions_org_uniq
        ON pending_referral_attributions (referred_organization_id);

      CREATE TABLE IF NOT EXISTS referrals (
        id SERIAL PRIMARY KEY,
        referrer_organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        referred_organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'pending_payment',
        qualifying_invoice_id TEXT,
        reward_customer_id TEXT,
        reward_amount INTEGER,
        reward_currency TEXT,
        stripe_balance_transaction_id TEXT,
        qualified_at TIMESTAMPTZ,
        rewarded_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE UNIQUE INDEX IF NOT EXISTS referrals_referred_organization_uniq
        ON referrals (referred_organization_id);
      CREATE UNIQUE INDEX IF NOT EXISTS referrals_qualifying_invoice_uniq
        ON referrals (qualifying_invoice_id)
        WHERE qualifying_invoice_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS referrals_referrer_status_idx
        ON referrals (referrer_organization_id, status);
      ALTER TABLE referrals
        ADD COLUMN IF NOT EXISTS stripe_reward_reversal_balance_transaction_id TEXT,
        ADD COLUMN IF NOT EXISTS reward_revocation_reason TEXT,
        ADD COLUMN IF NOT EXISTS reward_revoked_at TIMESTAMPTZ;
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS ticket_attachment_onedrive_copies (
        id SERIAL PRIMARY KEY,
        attachment_id INTEGER NOT NULL REFERENCES ticket_attachments(id) ON DELETE CASCADE,
        owner_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
        owner_name TEXT NOT NULL,
        owner_email TEXT NOT NULL,
        owner_tenant_id TEXT NOT NULL,
        item_id TEXT NOT NULL,
        is_current BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS ticket_attachment_onedrive_copies_attachment_idx
        ON ticket_attachment_onedrive_copies (attachment_id);
      CREATE INDEX IF NOT EXISTS ticket_attachment_onedrive_copies_stale_idx
        ON ticket_attachment_onedrive_copies (attachment_id, is_current);
      CREATE UNIQUE INDEX IF NOT EXISTS ticket_attachment_onedrive_copies_identity_idx
        ON ticket_attachment_onedrive_copies (attachment_id, owner_tenant_id, owner_email, item_id);
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS gym_access_events (
        id SERIAL PRIMARY KEY,
        organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL,
        person_name TEXT NOT NULL,
        occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_by INTEGER NOT NULL REFERENCES users(id),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      ALTER TABLE gym_access_events
        ADD COLUMN IF NOT EXISTS client_id INTEGER REFERENCES clients(id) ON DELETE SET NULL;
      CREATE INDEX IF NOT EXISTS gym_access_events_org_occurred_idx
        ON gym_access_events (organization_id, occurred_at);
      CREATE INDEX IF NOT EXISTS gym_access_events_org_client_occurred_idx
        ON gym_access_events (organization_id, client_id, occurred_at);
      CREATE INDEX IF NOT EXISTS gym_access_events_org_person_idx
        ON gym_access_events (organization_id, person_name);
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS knowledge_procedure_proposals (
        id SERIAL PRIMARY KEY,
        organization_id INTEGER NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        content TEXT NOT NULL,
        category TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        reviewed_at TIMESTAMPTZ,
        knowledge_article_id INTEGER REFERENCES knowledge_articles(id) ON DELETE SET NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS knowledge_procedure_proposals_org_status_idx
        ON knowledge_procedure_proposals (organization_id, status);
      CREATE INDEX IF NOT EXISTS knowledge_procedure_proposals_fts_idx
        ON knowledge_procedure_proposals USING GIN (to_tsvector('italian', title || ' ' || content));
    `);

    logger.info("App migrations completed");
  } catch (err) {
    logger.error({ err }, "App migration failed");
    throw err;
  } finally {
    client.release();
  }
}
