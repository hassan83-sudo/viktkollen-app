-- Payment Monitoring: who changed an incident's status, and when.
-- Own table, so the existing billing.admin_audit constraints stay unchanged.
create table if not exists billing.payment_monitor_status_log (
  log_id bigint generated always as identity primary key,
  incident_id uuid not null references billing.payment_monitor_incidents (incident_id) on delete cascade,
  admin_user_id uuid not null,
  status_before text not null check (status_before in ('open', 'investigating', 'resolved')),
  status_after text not null check (status_after in ('open', 'investigating', 'resolved')),
  changed_at timestamptz not null default now()
);

create index if not exists payment_monitor_status_log_incident_idx
  on billing.payment_monitor_status_log (incident_id, changed_at desc);

alter table billing.payment_monitor_status_log enable row level security;
revoke all on billing.payment_monitor_status_log from public, anon, authenticated;
grant select, insert on billing.payment_monitor_status_log to service_role;
