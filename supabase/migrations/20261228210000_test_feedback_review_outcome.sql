-- Staging-approved Sprint 2B: dedicated review_outcome for Naturfeedback.
-- Do not apply to Production until Hassan approves that separately.
-- Existing comments, ticket status, admin_note, grants and billing.has_billing_admin stay as they are.
-- Customer "No, incorrect" is not treated as a confirmed AI error.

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

create or replace function test_feedback.admin_command(p_actor uuid, p_action text, p_body jsonb default '{}') returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare report test_feedback.reports; report_key uuid; next_outcome text;
begin
  if not coalesce(billing.has_billing_admin(p_actor),false) then return jsonb_build_object('ok',false,'code','FORBIDDEN'); end if;
  if p_action = 'list' then
    return jsonb_build_object('ok',true,
      'summary', jsonb_build_object(
        'total', (select count(*) from test_feedback.reports),
        'open', (select count(*) from test_feedback.reports where status in ('open','in_progress')),
        'resolved', (select count(*) from test_feedback.reports where status = 'resolved'),
        'closed', (select count(*) from test_feedback.reports where status = 'closed'),
        'topFeatures', coalesce((select jsonb_agg(jsonb_build_object('feature',feature,'count',total,'open',open_total) order by total desc, feature)
          from (select feature, count(*) as total, count(*) filter (where r.status in ('open','in_progress')) as open_total
            from test_feedback.reports r, unnest(r.features) as feature group by feature order by total desc, feature limit 10) f),'[]'::jsonb),
        'categories', coalesce((select jsonb_object_agg(category,total)
          from (select category, count(*) as total from test_feedback.reports group by category) c),'{}'::jsonb),
        'ratings', coalesce((select jsonb_object_agg(rating,total)
          from (select rating, count(*) as total from test_feedback.reports where rating is not null group by rating) g),'{}'::jsonb)
      ),
      'reports', coalesce((select jsonb_agg(to_jsonb(t) - 'request_id' order by t.created_at desc)
        from (select r.*, test_feedback.reporter_email(r.user_id) as user_email from test_feedback.reports r
          order by r.created_at desc limit 500) t),'[]'::jsonb));
  end if;
  if p_action <> 'update' then return jsonb_build_object('ok',false,'code','INVALID_REQUEST'); end if;
  begin
    report_key := (p_body->>'reportId')::uuid;
  exception when others then
    return jsonb_build_object('ok',false,'code','INVALID_REQUEST');
  end;
  if coalesce(p_body->>'status','') not in ('open','in_progress','resolved','closed')
    or char_length(coalesce(p_body->>'adminNote','')) > 2000 then
    return jsonb_build_object('ok',false,'code','INVALID_REQUEST');
  end if;
  if p_body ? 'reviewOutcome'
    and coalesce(p_body->>'reviewOutcome','') not in ('unreviewed','confirmed_ai_error','correct_identification','actioned') then
    return jsonb_build_object('ok',false,'code','INVALID_REQUEST');
  end if;
  select * into report from test_feedback.reports where id = report_key for update;
  if not found then return jsonb_build_object('ok',false,'code','NOT_FOUND'); end if;
  if p_body->>'version' is null or report.version <> (p_body->>'version')::integer then
    return jsonb_build_object('ok',false,'code','CONFLICT');
  end if;
  next_outcome := case when p_body ? 'reviewOutcome' then p_body->>'reviewOutcome' else report.review_outcome end;
  update test_feedback.reports set status = p_body->>'status', admin_note = trim(coalesce(p_body->>'adminNote','')),
    review_outcome = next_outcome, version = version + 1, updated_at = now()
    where id = report.id returning * into report;
  return jsonb_build_object('ok',true,'report',to_jsonb(report) - 'request_id');
end;
$$;

commit;
