-- =====================================================================
-- KK Chicken — PROPOSED migration 0004: notification idempotency hardening
--
-- *** NOT APPLIED — REQUIRES OWNER APPROVAL — DO NOT RUN ***
--
-- This file is a PROPOSAL ONLY. It has NOT been executed against the live
-- Supabase project and MUST NOT be run without explicit owner approval.
--
-- WHY (M5 requirement 4 — "database-backed idempotency"):
--   The exactly-once owner notification is already guaranteed WITHOUT this
--   migration, because notifications fire ONLY from the winner of the M4
--   atomic paid-state transition (Postgres row lock on `orders`), plus a
--   notification_logs 'sent'-row guard. This proposal closes the LAST
--   theoretical window: two truly simultaneous MANUAL whatsapp-retry calls
--   (check-then-send race on the log guard).
--
-- WHAT IT ADDS:
--   1. status 'pending' — a claim row written BEFORE the Graph API call;
--      flipped to 'sent' only after Meta confirms acceptance, or back to
--      'failed' (which frees the order for a new retry) on failure.
--   2. A partial unique index: at most ONE live (pending or sent) WhatsApp
--      notification per order. Concurrent senders cannot both claim.
--
-- IMPACT: additive only. No column changes, no data changes, no policy
-- changes. Old 'sent'/'failed' rows remain valid. Nothing in the current
-- code breaks before this is applied (the code works identically without
-- it; the claim row is a future code hardening).
-- =====================================================================

-- 1. allow the 'pending' claim status
alter table public.notification_logs
  drop constraint notification_logs_status_check;
alter table public.notification_logs
  add constraint notification_logs_status_check
  check (status in ('sent', 'failed', 'pending'));

-- 2. at most ONE live owner-notification claim per order
--    (a 'sent' row or a 'pending' claim blocks a second one)
create unique index idx_notification_logs_owner_claim
  on public.notification_logs (order_id)
  where channel = 'whatsapp' and status in ('pending', 'sent');

-- Rollback (if ever needed):
--   drop index if exists public.idx_notification_logs_owner_claim;
--   (leave rows as they are; 'pending' rows can be updated to 'failed')
