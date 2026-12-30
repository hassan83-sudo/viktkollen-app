# Sprint 4B – disposable-email protection at sign-up

Status 2026-12-30: hook active in **Staging**. In Production the four migrations are applied, the domain list is not loaded yet and the hook is **not** turned on.

## How it works

Supabase Auth runs the Postgres hook `public.auth_before_user_created`
("Before User Created", type Postgres) before a user is created.

- `billing.email_domain_disposable(email)` checks the domain and each parent
  domain (subdomains), first against `billing.email_domain_overrides`
  (`allow` wins, `block` adds), then against `billing.disposable_email_domains`
  (12,717 domains, list `disposable-email-domains` pinned to commit
  `5ce4fd91…`, SHA-256 `030bd37a…` checked on load).
- A blocked address gets HTTP 400 with
  "Please use a valid, permanent email address to create your account."
- Only `supabase_auth_admin` (and `postgres`) may run the hook; `service_role`
  may only read the statistics (`auth_hook_state`, select on `auth_hook_status`). There is no
  HTTP endpoint, no secret and no Vercel dependency.
- Every call is recorded in Security Center through
  `security_center.record_auth_hook`: a SHA-256 of the call id
  (`metadata.uuid`) and the blocked flag. No email, domain, IP or payload.
  The write is in its own protected block; a failure never stops a sign-up.
- An unexpected error in the domain check lets the sign-up through.
- The admin view shows the protection as **Aktiv** only after Auth has run the
  hook and it was recorded; after 14 days without a call it shows
  **Ej bekräftad**.

Migrations (Staging versions):

| File | What |
|---|---|
| `20261229210430_security_center_auth_hook.sql` | receipts, status, event type `DISPOSABLE_SIGNUP_BLOCKED`, `record_auth_hook` |
| `20261230052907_disposable_email_hook_existing.sql` | the existing solution, word for word (part A below) |
| `20261230052921_disposable_email_hook_stats.sql` | hook: VOLATILE, fail-safe, statistics; 24 `allow` overrides |
| `20261230101356_disposable_email_hook_privileges.sql` | least privilege: only Auth runs the hook, only the hook writes statistics; the server keeps read access |

Production recorded them as `20261230100716`, `20261230100752`, `20261230100806` and `20261230101356` (Supabase records the time of the run, not the file number; the privileges file is named after its record). All are safe to run again.

## Coordination with `claude/sumup-sandbox-test`

`supabase/migrations/20261224200000_trial_abuse_protection.sql` on that branch
(commit `8d4c4b0b`, not merged, no pull request) contains:

- **Part A** – the disposable-email tables, functions and hook. Versioned on
  this branch in `20261230052907_disposable_email_hook_existing.sql`.
- **Part B** – one free trial per email identity (HMAC). Not touched here.

Before `claude/sumup-sandbox-test` is merged, **drop part A from its
migration** (keep part B). If part A is applied after `20261230052921`, its
`create or replace function public.auth_before_user_created` puts the old
hook back: STABLE, no statistics, no fail-safe. Part B's
`billing.trial_email_not_permanent` keeps working, as it only calls
`billing.email_domain_disposable`, which is unchanged.

## Rollback (fastest first)

1. A wrongly blocked domain: `insert into billing.email_domain_overrides
   (domain, action, note) values ('<domain>', 'allow', '<why>');` Takes effect
   at once, no deploy.
2. Supabase Dashboard → Authentication → Hooks → turn Before User Created off.
3. Emergency: `create or replace function public.auth_before_user_created(event jsonb)
   returns jsonb language sql volatile security definer set search_path = ''
   as $$ select '{}'::jsonb $$;` (keep the grant to `supabase_auth_admin`).

1 and 3 were tested in Staging inside a transaction that was rolled back.

## Before Production (needs separate approval)

- Apply the migrations in order (done in Production 2026-12-30); then load the list with
  `billing.request_disposable_email_domains()` and
  `billing.load_disposable_email_domains()` and check `domain_count` and that
  `loaded_sha256 = expected_sha256`.
- Point the Before User Created hook at `public.auth_before_user_created`
  (Postgres) in the Production dashboard.
- Check that a blocked test sign-up is recorded in Production's
  `security_center` (not only Staging's), and that the status changes only
  from a call that Auth itself made.
- Note: anyone with `postgres` access who calls the hook function by hand also
  creates a statistics row. Do not call it by hand in Production.
