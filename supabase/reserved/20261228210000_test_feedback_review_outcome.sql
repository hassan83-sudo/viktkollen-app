-- RESERVED — do not apply until Hassan approves this Sprint 2B follow-up.
-- Kept outside supabase/migrations so it cannot run with ordinary migrate.
-- Adds a dedicated review_outcome column so a customer "No, incorrect" is not
-- treated as a confirmed AI error. Ticket status stays open/in_progress/resolved/closed.
-- admin_note must not be used as a permanent substitute for this column.

begin;

alter table test_feedback.reports
  add column if not exists review_outcome text not null default 'unreviewed';

alter table test_feedback.reports
  drop constraint if exists test_feedback_reports_review_outcome_check;

alter table test_feedback.reports
  add constraint test_feedback_reports_review_outcome_check
  check (review_outcome in ('unreviewed', 'confirmed_ai_error', 'correct_identification', 'actioned'));

comment on column test_feedback.reports.review_outcome is
  'Admin nature-scan review, distinct from ticket status and from the customer Answer line.';

commit;
