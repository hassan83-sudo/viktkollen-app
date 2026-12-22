-- Records that a purchase confirmation email was claimed, so webhook and
-- return-status retries do not send a second message. Does not change
-- payment, entitlement, or refund handling.
create table if not exists billing.purchase_confirmation_emails (
  checkout_id text primary key,
  sent_at timestamptz not null default pg_catalog.now()
);

alter table billing.purchase_confirmation_emails enable row level security;
revoke all on billing.purchase_confirmation_emails from public, anon, authenticated, service_role;
grant insert, select, delete on billing.purchase_confirmation_emails to service_role;
