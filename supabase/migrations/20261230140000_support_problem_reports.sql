-- Report a problem (Customer Service) and technical support for every
-- registered customer.
--
-- * All registered customers (free, trial, paying, expired) can create
--   support requests, read replies and reply in their own requests. Only the
--   support functions change; support.paid_eligible, billing, plans, quotas
--   and every other paid feature are untouched.
-- * Problem reports are ordinary support tickets (category 'technical') with
--   a structured, validated `report`. Priority is set here on the server from
--   the problem type, never by the customer. A report is a customer
--   observation (source 'customer_report'), not a verified fault, and is not
--   sent to the AI Bug Monitor.
-- * An optional screenshot is stored privately in support.ticket_attachments
--   (no Storage bucket, no public link), only for the ticket's owner and
--   billing admins, checked for type and size, and deleted with the ticket
--   or the account. It is saved in the same transaction as the report, so
--   abandoned uploads cannot exist. Ticket lists only carry its id, type and
--   size, never the image itself.
-- * Queue: technical tickets are ordered by priority, then age, regardless of
--   payment status. A high-priority technical ticket is always next; other
--   technical tickets compete by age with the ticket the existing paid/free
--   3:1 rule would pick. Non-technical tickets keep the current rules.
-- * Rate limits, duplicate protection (requestId), owner isolation and the
--   5000-character message limit are kept.

begin;

-- ---------------------------------------------------------------- report
create function support.problem_codes() returns text[]
language sql immutable set search_path = '' as $$
  select array['green_indicator_not_scanning','green_indicator_stays_on','camera_clicks_sounds',
    'device_warmth','camera_not_working','battery_drain','freezes_crashes','scanning_problems','other']::text[];
$$;

create function support.problem_when_codes() returns text[]
language sql immutable set search_path = '' as $$
  select array['opening_app','before_scanning','while_scanning','after_scanning','locking_screen',
    'leaving_app','reopening_app','normal_usage','other_not_sure']::text[];
$$;

-- Reviewed first: unexpected green camera indicator, unexpected clicking,
-- camera anomalies, unusual warmth and unusual battery drain.
create function support.problem_priority(p_problem text) returns text
language sql immutable set search_path = '' as $$
  select case when p_problem in ('green_indicator_not_scanning','green_indicator_stays_on','camera_clicks_sounds',
    'device_warmth','camera_not_working','battery_drain') then 'high' else 'normal' end;
$$;

create function support.valid_problem_report(p_report jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select p_report is null or (
    jsonb_typeof(p_report) = 'object'
    and p_report->>'source' = 'customer_report'
    and p_report->>'problem' = any(support.problem_codes())
    and p_report->>'when' = any(support.problem_when_codes())
    and char_length(coalesce(p_report->>'deviceModel','')) <= 80
    and char_length(coalesce(p_report->>'osVersion','')) <= 80
    and char_length(coalesce(p_report->>'appVersion','')) <= 60
    and coalesce(p_report->>'runMode','unknown') in ('pwa','browser','unknown')
    and char_length(coalesce(p_report->>'browser','')) <= 60
    and not exists (
      select 1 from jsonb_object_keys(p_report) as k
      where k not in ('source','problem','when','deviceModel','osVersion','appVersion','runMode','browser')
    )
  );
$$;

alter table support.tickets add column report jsonb;
alter table support.tickets add constraint tickets_report_check
  check (support.valid_problem_report(report) and (report is null or category = 'technical'));

-- ---------------------------------------------------------------- screenshot
create table support.ticket_attachments (
  id uuid primary key default gen_random_uuid(),
  ticket_id uuid not null unique references support.tickets(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  content_type text not null check (content_type in ('image/png','image/jpeg','image/webp')),
  byte_size integer not null check (byte_size between 1 and 2097152),
  data bytea not null,
  created_at timestamptz not null default now(),
  constraint ticket_attachments_size check (octet_length(data) = byte_size),
  -- The bytes must really be the declared image type.
  constraint ticket_attachments_signature check (
    (content_type = 'image/png' and substring(data from 1 for 8) = '\x89504e470d0a1a0a'::bytea)
    or (content_type = 'image/jpeg' and substring(data from 1 for 3) = '\xffd8ff'::bytea)
    or (content_type = 'image/webp' and substring(data from 1 for 4) = '\x52494646'::bytea
      and substring(data from 9 for 4) = '\x57454250'::bytea)
  )
);
alter table support.ticket_attachments enable row level security;
revoke all on support.ticket_attachments from public, anon, authenticated;
grant select, insert on support.ticket_attachments to service_role;
create index support_ticket_attachments_owner on support.ticket_attachments (user_id);

-- Id, type and size only; the image is read separately, when opened.
create function support.attachment_meta(p_ticket uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select (select jsonb_build_object('id', a.id, 'contentType', a.content_type, 'byteSize', a.byte_size)
    from support.ticket_attachments a where a.ticket_id = p_ticket);
$$;

-- ---------------------------------------------------------------- queue
-- Waiting tickets with their lane: technical tickets have their own order
-- (priority, then age) whatever the customer pays; others stay paid/free.
create function support.queue_positions()
returns table (id uuid, created_at timestamptz, lane text, priority_rank integer, queue_number bigint)
language sql stable security invoker set search_path = '' as $$
  with base as materialized (
    select w.id, w.created_at, w.is_paid, t.category, t.priority
    from support.waiting_queue() w join support.tickets t on t.id = w.id
  ), laned as (
    select b.id, b.created_at,
      case when b.category = 'technical' then 'technical' when b.is_paid then 'paid' else 'free' end as lane,
      case b.priority when 'high' then 0 when 'normal' then 1 else 2 end as priority_rank
    from base b
  )
  select l.id, l.created_at, l.lane, l.priority_rank,
    row_number() over (partition by l.lane order by
      case when l.lane = 'technical' then l.priority_rank else 0 end, l.created_at, l.id) as queue_number
  from laned l;
$$;

-- An answered technical ticket does not use a turn of the paid/free 3:1 rule.
create or replace function support.advance_queue_turn() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  -- Bulk notices and edits within a waiting state do not consume a turn.
  if old.status in ('open','in_progress') and new.status in ('answered','resolved')
    and new.category <> 'technical' then
    update support.queue_turn set paid_since_free =
      case when support.queue_is_paid(new.user_id) then least(3, paid_since_free + 1) else 0 end
    where singleton;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------- customer
create or replace function support.customer_command(p_actor uuid, p_action text, p_body jsonb default '{}') returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  ticket support.tickets;
  msg text;
  request_key uuid;
  page integer := 1;
  ticket_count integer;
begin
  if p_actor is null then return jsonb_build_object('ok',false,'code','FORBIDDEN'); end if;
  if p_action = 'list' then
    if char_length(coalesce(p_body->>'page','1')) > 7
      or coalesce(p_body->>'page','1') !~ '^[0-9]+$' then
      return jsonb_build_object('ok',false,'code','INVALID_REQUEST');
    end if;
    page := coalesce(p_body->>'page','1')::integer;
    if page < 1 or page > 1000000 then return jsonb_build_object('ok',false,'code','INVALID_REQUEST'); end if;
    select count(*)::int into ticket_count from support.tickets where user_id = p_actor;
    return jsonb_build_object(
      'ok', true,
      -- Every registered customer can use customer support.
      'eligible', true,
      'page', page,
      'pageSize', 100,
      'ticketCount', ticket_count,
      'pageCount', greatest(1, (ticket_count + 99) / 100),
      'tickets', coalesce((
      select jsonb_agg(
        (to_jsonb(t) - 'user_id' - 'request_id') || jsonb_build_object(
          'lane', coalesce(q.lane, case when t.category = 'technical' then 'technical'
            when support.queue_is_paid(t.user_id) then 'paid' else 'free' end),
          'queueNumber', q.queue_number,
          'attachment', support.attachment_meta(t.id)
        ) order by t.updated_at desc, t.created_at desc)
      from (
        select * from support.tickets
        where user_id = p_actor
        order by updated_at desc, created_at desc
        limit 100 offset (page - 1) * 100
      ) t
      left join support.queue_positions() q on q.id = t.id
    ),'[]'::jsonb));
  end if;
  msg := trim(coalesce(p_body->>'message',''));
  if char_length(msg) not between 1 and 5000 then return jsonb_build_object('ok',false,'code','INVALID_REQUEST'); end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text, 0));
  if p_action = 'create' then
    request_key := (p_body->>'requestId')::uuid;
    if request_key is null or coalesce(p_body->>'category','') not in ('billing','technical','account','other','request_more_scans') then
      return jsonb_build_object('ok',false,'code','INVALID_REQUEST');
    end if;
    select * into ticket from support.tickets where user_id = p_actor and request_id = request_key;
    if found then return jsonb_build_object('ok',true,'ticket',to_jsonb(ticket) - 'user_id' - 'request_id'); end if;
    if exists (
      select 1 from support.tickets
      where user_id = p_actor and updated_at > now() - interval '5 seconds'
    ) then
      return jsonb_build_object('ok',false,'code','RATE_LIMITED');
    end if;
    if (
      select count(*) from support.tickets
      where user_id = p_actor and created_at > now() - interval '10 minutes'
    ) >= 20 then
      return jsonb_build_object('ok',false,'code','RATE_LIMITED');
    end if;
    insert into support.tickets(user_id,request_id,category,priority,thread)
      values(p_actor,request_key,p_body->>'category',case when p_body->>'category' in ('billing','request_more_scans') then 'high' else 'normal' end,
        jsonb_build_array(jsonb_build_object('role','customer','message',msg,'at',now()))) returning * into ticket;
  elsif p_action = 'reply' then
    select * into ticket from support.tickets where id = (p_body->>'ticketId')::uuid and user_id = p_actor for update;
    if not found then return jsonb_build_object('ok',false,'code','NOT_FOUND'); end if;
    if ticket.updated_at > now() - interval '5 seconds' then return jsonb_build_object('ok',false,'code','RATE_LIMITED'); end if;
    if ticket.version <> (p_body->>'version')::integer or p_body->>'version' is null then return jsonb_build_object('ok',false,'code','CONFLICT'); end if;
    update support.tickets set thread = thread || jsonb_build_array(jsonb_build_object('role','customer','message',msg,'at',now())),
      status = 'open', notification_pending = true, version = version + 1, updated_at = now()
      where id = ticket.id returning * into ticket;
  else return jsonb_build_object('ok',false,'code','INVALID_REQUEST');
  end if;
  return jsonb_build_object('ok',true,'ticket',to_jsonb(ticket) - 'user_id' - 'request_id');
end;
$$;

-- A problem report: one technical ticket, and optionally one screenshot, in
-- one transaction. p_image is base64; the server has already checked the
-- type and size, and the table checks them again.
create function support.customer_report(p_actor uuid, p_body jsonb, p_image text default null, p_image_type text default null) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  ticket support.tickets;
  msg text;
  request_key uuid;
  report_value jsonb;
  image bytea;
begin
  if p_actor is null then return jsonb_build_object('ok',false,'code','FORBIDDEN'); end if;
  begin
    request_key := (p_body->>'requestId')::uuid;
  exception when others then
    return jsonb_build_object('ok',false,'code','INVALID_REQUEST');
  end;
  msg := trim(coalesce(p_body->>'message',''));
  if request_key is null or char_length(msg) not between 1 and 5000 then
    return jsonb_build_object('ok',false,'code','INVALID_REQUEST');
  end if;
  report_value := jsonb_strip_nulls(jsonb_build_object(
    'source', 'customer_report',
    'problem', p_body->>'problem',
    'when', p_body->>'when',
    'deviceModel', nullif(trim(coalesce(p_body->>'deviceModel','')), ''),
    'osVersion', nullif(trim(coalesce(p_body->>'osVersion','')), ''),
    'appVersion', nullif(trim(coalesce(p_body->>'appVersion','')), ''),
    'runMode', coalesce(nullif(p_body->>'runMode',''), 'unknown'),
    'browser', nullif(trim(coalesce(p_body->>'browser','')), '')
  ));
  if not support.valid_problem_report(report_value) then
    return jsonb_build_object('ok',false,'code','INVALID_REQUEST');
  end if;
  if p_image is not null then
    if p_image_type is null or char_length(p_image) > 2900000 then
      return jsonb_build_object('ok',false,'code','INVALID_REQUEST');
    end if;
    begin
      image := decode(p_image, 'base64');
    exception when others then
      return jsonb_build_object('ok',false,'code','INVALID_REQUEST');
    end;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text, 0));
  select * into ticket from support.tickets where user_id = p_actor and request_id = request_key;
  if found then
    return jsonb_build_object('ok',true,'duplicate',true,
      'ticket',(to_jsonb(ticket) - 'user_id' - 'request_id') || jsonb_build_object('attachment', support.attachment_meta(ticket.id)));
  end if;
  if exists (
    select 1 from support.tickets
    where user_id = p_actor and updated_at > now() - interval '5 seconds'
  ) then
    return jsonb_build_object('ok',false,'code','RATE_LIMITED');
  end if;
  if (
    select count(*) from support.tickets
    where user_id = p_actor and created_at > now() - interval '10 minutes'
  ) >= 20 then
    return jsonb_build_object('ok',false,'code','RATE_LIMITED');
  end if;
  insert into support.tickets(user_id,request_id,category,priority,thread,report)
    values(p_actor, request_key, 'technical', support.problem_priority(report_value->>'problem'),
      jsonb_build_array(jsonb_build_object('role','customer','message',msg,'at',now())), report_value)
    returning * into ticket;
  if image is not null then
    insert into support.ticket_attachments(ticket_id, user_id, content_type, byte_size, data)
      values (ticket.id, p_actor, p_image_type, octet_length(image), image);
  end if;
  return jsonb_build_object('ok',true,
    'ticket',(to_jsonb(ticket) - 'user_id' - 'request_id') || jsonb_build_object('attachment', support.attachment_meta(ticket.id)));
exception
  when check_violation then return jsonb_build_object('ok',false,'code','INVALID_REQUEST');
end;
$$;

-- The screenshot of the customer's own ticket, read only when opened.
create function support.customer_attachment(p_actor uuid, p_attachment uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce((
    select jsonb_build_object('ok', true, 'contentType', a.content_type, 'data', encode(a.data, 'base64'))
    from support.ticket_attachments a
    where a.id = p_attachment and a.user_id = p_actor and p_actor is not null
  ), jsonb_build_object('ok', false, 'code', 'NOT_FOUND'));
$$;

create function support.admin_attachment(p_actor uuid, p_attachment uuid) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare result jsonb;
begin
  if not coalesce(billing.has_billing_admin(p_actor),false) then return jsonb_build_object('ok',false,'code','FORBIDDEN'); end if;
  select jsonb_build_object('ok', true, 'contentType', a.content_type, 'data', encode(a.data, 'base64')) into result
    from support.ticket_attachments a where a.id = p_attachment;
  return coalesce(result, jsonb_build_object('ok',false,'code','NOT_FOUND'));
end;
$$;

-- ---------------------------------------------------------------- admin
create or replace function support.admin_command(p_actor uuid, p_action text, p_body jsonb default '{}') returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare ticket support.tickets; msg text; page_paid integer; page_free integer; page_technical integer; payload jsonb;
begin
  if not coalesce(billing.has_billing_admin(p_actor),false) then return jsonb_build_object('ok',false,'code','FORBIDDEN'); end if;
  if p_action = 'list' then
    if char_length(coalesce(p_body->>'pagePaid','1')) > 7
      or char_length(coalesce(p_body->>'pageFree','1')) > 7
      or char_length(coalesce(p_body->>'pageTechnical','1')) > 7
      or coalesce(p_body->>'pagePaid','1') !~ '^[0-9]+$'
      or coalesce(p_body->>'pageFree','1') !~ '^[0-9]+$'
      or coalesce(p_body->>'pageTechnical','1') !~ '^[0-9]+$' then
      return jsonb_build_object('ok',false,'code','INVALID_REQUEST');
    end if;
    page_paid := coalesce(p_body->>'pagePaid','1')::integer;
    page_free := coalesce(p_body->>'pageFree','1')::integer;
    page_technical := coalesce(p_body->>'pageTechnical','1')::integer;
    if page_paid < 1 or page_paid > 1000000 or page_free < 1 or page_free > 1000000
      or page_technical < 1 or page_technical > 1000000 then
      return jsonb_build_object('ok',false,'code','INVALID_REQUEST');
    end if;
    with positions as materialized (
      select * from support.queue_positions()
    ), numbered as (
      select p.id, p.created_at, p.lane = 'paid' as is_paid, p.queue_number
      from positions p where p.lane in ('paid','free')
    ), technical as (
      select p.id, p.created_at, p.priority_rank, p.queue_number
      from positions p where p.lane = 'technical'
    ), counts as (
      select count(*) filter (where is_paid)::int as paid_count,
             count(*) filter (where not is_paid)::int as free_count,
             (select count(*) from technical)::int as technical_count
      from numbered
    ), bounds as (
      select counts.*,
        least(page_paid, greatest(1, (paid_count + 49) / 50)) as effective_paid,
        least(page_free, greatest(1, (free_count + 49) / 50)) as effective_free,
        least(page_technical, greatest(1, (technical_count + 49) / 50)) as effective_technical
      from counts
    ), lane_pick as (
      -- The existing paid/free 3:1 rule, unchanged.
      select n.id, n.is_paid, n.queue_number, n.created_at
      from numbered n
      order by case when n.is_paid = (
        (select paid_since_free < 3 from support.queue_turn where singleton)
        or not exists (select 1 from numbered f where not f.is_paid)
      ) then 0 else 1 end, n.created_at, n.id
      limit 1
    ), candidates as (
      -- 1. Oldest high-priority technical ticket. 2. Otherwise whichever is
      -- older: the next technical ticket by priority, or the lane pick.
      (select t.id, 'technical'::text as lane, t.queue_number, 0 as tier, t.created_at
        from technical t where t.priority_rank = 0 order by t.created_at, t.id limit 1)
      union all
      (select t.id, 'technical'::text, t.queue_number, 1, t.created_at
        from technical t where t.priority_rank > 0 order by t.priority_rank, t.created_at, t.id limit 1)
      union all
      (select l.id, case when l.is_paid then 'paid' else 'free' end, l.queue_number, 1, l.created_at from lane_pick l)
    ), next_one as (
      select c.* from candidates c order by c.tier, c.created_at, c.id limit 1
    ), paid_page as (
      select coalesce(jsonb_agg(
        (to_jsonb(t) - 'request_id') || jsonb_build_object('lane','paid','queueNumber',n.queue_number,'due',false,
          'attachment', support.attachment_meta(t.id))
        order by n.queue_number
      ), '[]'::jsonb) as tickets
      from (
        select n.* from numbered n cross join bounds b where n.is_paid
        and n.queue_number > (b.effective_paid - 1) * 50
        and n.queue_number <= b.effective_paid * 50
      ) n join support.tickets t on t.id = n.id
    ), free_page as (
      select coalesce(jsonb_agg(
        (to_jsonb(t) - 'request_id') || jsonb_build_object(
          'lane','free',
          'queueNumber', n.queue_number,
          'due', (select paid_since_free >= 3 from support.queue_turn where singleton),
          'attachment', support.attachment_meta(t.id)
        ) order by n.queue_number
      ), '[]'::jsonb) as tickets
      from (
        select n.* from numbered n cross join bounds b where not n.is_paid
        and n.queue_number > (b.effective_free - 1) * 50
        and n.queue_number <= b.effective_free * 50
      ) n join support.tickets t on t.id = n.id
    ), technical_page as (
      select coalesce(jsonb_agg(
        (to_jsonb(t) - 'request_id') || jsonb_build_object('lane','technical','queueNumber',n.queue_number,'due',false,
          'attachment', support.attachment_meta(t.id))
        order by n.queue_number
      ), '[]'::jsonb) as tickets
      from (
        select n.* from technical n cross join bounds b
        where n.queue_number > (b.effective_technical - 1) * 50
        and n.queue_number <= b.effective_technical * 50
      ) n join support.tickets t on t.id = n.id
    )
    select jsonb_build_object(
      'ok', true,
      'pendingCount', (select count(*) from support.tickets where notification_pending),
      'pageSize', 50,
      'waiting', jsonb_build_object(
        'paid', counts.paid_count,
        'free', counts.free_count,
        'technical', counts.technical_count,
        'total', counts.paid_count + counts.free_count + counts.technical_count
      ),
      'next', case when next_one.id is null then null else jsonb_build_object(
        'id', next_one.id,
        'lane', next_one.lane,
        'queueNumber', next_one.queue_number
      ) end,
      'queues', jsonb_build_object(
        'paid', jsonb_build_object(
          'page', bounds.effective_paid, 'pageSize', 50, 'waiting', counts.paid_count,
          'pageCount', greatest(1, (counts.paid_count + 49) / 50),
          'tickets', paid_page.tickets
        ),
        'free', jsonb_build_object(
          'page', bounds.effective_free, 'pageSize', 50, 'waiting', counts.free_count,
          'pageCount', greatest(1, (counts.free_count + 49) / 50),
          'tickets', free_page.tickets
        ),
        'technical', jsonb_build_object(
          'page', bounds.effective_technical, 'pageSize', 50, 'waiting', counts.technical_count,
          'pageCount', greatest(1, (counts.technical_count + 49) / 50),
          'tickets', technical_page.tickets
        )
      ),
      'tickets', technical_page.tickets || paid_page.tickets || free_page.tickets
    ) into payload
    from counts
    cross join bounds
    cross join paid_page
    cross join free_page
    cross join technical_page
    left join next_one on true;
    return payload;
  end if;
  select * into ticket from support.tickets where id = (p_body->>'ticketId')::uuid for update;
  if not found then return jsonb_build_object('ok',false,'code','NOT_FOUND'); end if;
  if ticket.version <> (p_body->>'version')::integer or p_body->>'version' is null then return jsonb_build_object('ok',false,'code','CONFLICT'); end if;
  if p_action = 'update' then
    if coalesce(p_body->>'status','') not in ('open','in_progress','answered','resolved')
      or coalesce(p_body->>'priority','') not in ('high','normal','low') then return jsonb_build_object('ok',false,'code','INVALID_REQUEST'); end if;
    update support.tickets set status = p_body->>'status', priority = p_body->>'priority', notification_pending = false,
      version = version + 1, updated_at = now() where id = ticket.id returning * into ticket;
  elsif p_action = 'reply' then
    msg := trim(coalesce(p_body->>'message',''));
    if char_length(msg) not between 1 and 5000 then return jsonb_build_object('ok',false,'code','INVALID_REQUEST'); end if;
    update support.tickets set thread = thread || jsonb_build_array(jsonb_build_object('role','support','message',msg,'at',now())),
      notification_pending = false, status = 'answered', version = version + 1, updated_at = now()
      where id = ticket.id returning * into ticket;
  else return jsonb_build_object('ok',false,'code','INVALID_REQUEST');
  end if;
  return jsonb_build_object('ok',true,'ticket',to_jsonb(ticket) - 'request_id');
end;
$$;

revoke all on function support.problem_codes(), support.problem_when_codes(), support.problem_priority(text),
  support.valid_problem_report(jsonb), support.attachment_meta(uuid), support.queue_positions(),
  support.customer_report(uuid,jsonb,text,text), support.customer_attachment(uuid,uuid),
  support.admin_attachment(uuid,uuid) from public, anon, authenticated;
grant execute on function support.problem_codes(), support.problem_when_codes(), support.problem_priority(text),
  support.valid_problem_report(jsonb), support.attachment_meta(uuid), support.queue_positions(),
  support.customer_report(uuid,jsonb,text,text), support.customer_attachment(uuid,uuid),
  support.admin_attachment(uuid,uuid) to service_role;
revoke all on function support.customer_command(uuid,text,jsonb), support.admin_command(uuid,text,jsonb),
  support.advance_queue_turn() from public, anon, authenticated;
grant execute on function support.customer_command(uuid,text,jsonb), support.admin_command(uuid,text,jsonb),
  support.advance_queue_turn() to service_role;

commit;
