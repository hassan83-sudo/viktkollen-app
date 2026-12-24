-- Customer support redesign: public ticket numbers, 5000-character messages,
-- no waiting/daily/thread product caps, keep anti-abuse and owner isolation.
-- No billing, payment, subscription or permission writes.

begin;

create sequence if not exists support.ticket_number_seq start with 100;
alter table support.tickets add column if not exists ticket_number integer;
update support.tickets set ticket_number = nextval('support.ticket_number_seq') where ticket_number is null;
alter table support.tickets alter column ticket_number set default nextval('support.ticket_number_seq');
alter table support.tickets alter column ticket_number set not null;
alter sequence support.ticket_number_seq owned by support.tickets.ticket_number;
create unique index if not exists support_ticket_number on support.tickets (ticket_number);

alter table support.tickets drop constraint if exists tickets_thread_check;
alter table support.tickets add constraint tickets_thread_check
  check (jsonb_typeof(thread) = 'array' and jsonb_array_length(thread) between 1 and 500);

create or replace function support.customer_command(p_actor uuid, p_action text, p_body jsonb default '{}') returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  eligible boolean;
  ticket support.tickets;
  msg text;
  request_key uuid;
  page integer := 1;
  ticket_count integer;
begin
  if p_actor is null then return jsonb_build_object('ok',false,'code','FORBIDDEN'); end if;
  eligible := support.paid_eligible(p_actor);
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
      'eligible', eligible,
      'page', page,
      'pageSize', 100,
      'ticketCount', ticket_count,
      'pageCount', greatest(1, (ticket_count + 99) / 100),
      'tickets', coalesce((
      with base as materialized (
        select * from support.waiting_queue()
      ), numbered as (
        select b.id, b.is_paid,
          row_number() over (partition by b.is_paid order by b.created_at, b.id) as queue_number
        from base b
      )
      select jsonb_agg(
        (to_jsonb(t) - 'user_id' - 'request_id') || jsonb_build_object(
          'lane', case when coalesce(n.is_paid, support.queue_is_paid(t.user_id)) then 'paid' else 'free' end,
          'queueNumber', n.queue_number
        ) order by t.updated_at desc, t.created_at desc)
      from (
        select * from support.tickets
        where user_id = p_actor
        order by updated_at desc, created_at desc
        limit 100 offset (page - 1) * 100
      ) t
      left join numbered n on n.id = t.id
    ),'[]'::jsonb));
  end if;
  msg := trim(coalesce(p_body->>'message',''));
  if char_length(msg) not between 1 and 5000 then return jsonb_build_object('ok',false,'code','INVALID_REQUEST'); end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text, 0));
  if p_action = 'create' then
    if not eligible and coalesce(p_body->>'category','') not in ('billing','request_more_scans') then
      return jsonb_build_object('ok',false,'code','PAID_SUPPORT_REQUIRED');
    end if;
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
    if not eligible and ticket.category not in ('billing','request_more_scans') then
      return jsonb_build_object('ok',false,'code','PAID_SUPPORT_REQUIRED');
    end if;
    if jsonb_array_length(ticket.thread) >= 500 then return jsonb_build_object('ok',false,'code','RATE_LIMITED'); end if;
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

create or replace function support.admin_command(p_actor uuid, p_action text, p_body jsonb default '{}') returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare ticket support.tickets; msg text; page_paid integer; page_free integer; payload jsonb;
begin
  if not coalesce(billing.has_billing_admin(p_actor),false) then return jsonb_build_object('ok',false,'code','FORBIDDEN'); end if;
  if p_action = 'list' then
    if char_length(coalesce(p_body->>'pagePaid','1')) > 7
      or char_length(coalesce(p_body->>'pageFree','1')) > 7
      or coalesce(p_body->>'pagePaid','1') !~ '^[0-9]+$'
      or coalesce(p_body->>'pageFree','1') !~ '^[0-9]+$' then
      return jsonb_build_object('ok',false,'code','INVALID_REQUEST');
    end if;
    page_paid := coalesce(p_body->>'pagePaid','1')::integer;
    page_free := coalesce(p_body->>'pageFree','1')::integer;
    if page_paid < 1 or page_paid > 1000000 or page_free < 1 or page_free > 1000000 then
      return jsonb_build_object('ok',false,'code','INVALID_REQUEST');
    end if;
    with base as materialized (
        select * from support.waiting_queue()
      ), numbered as (
      select b.*, row_number() over (partition by b.is_paid order by b.created_at, b.id) as queue_number
      from base b
    ), counts as (
      select count(*) filter (where is_paid)::int as paid_count,
             count(*) filter (where not is_paid)::int as free_count
      from numbered
    ), bounds as (
      select counts.*,
        least(page_paid, greatest(1, (paid_count + 49) / 50)) as effective_paid,
        least(page_free, greatest(1, (free_count + 49) / 50)) as effective_free
      from counts
    ), next_one as (
      select n.id, n.is_paid, n.queue_number
      from numbered n
      order by case when n.is_paid = (
        (select paid_since_free < 3 from support.queue_turn where singleton)
        or not exists (select 1 from numbered f where not f.is_paid)
      ) then 0 else 1 end, n.created_at, n.id
      limit 1
    ), paid_page as (
      select coalesce(jsonb_agg(
        (to_jsonb(t) - 'request_id') || jsonb_build_object('lane','paid','queueNumber',n.queue_number,'due',false)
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
          'due', (select paid_since_free >= 3 from support.queue_turn where singleton)
        ) order by n.queue_number
      ), '[]'::jsonb) as tickets
      from (
        select n.* from numbered n cross join bounds b where not n.is_paid
        and n.queue_number > (b.effective_free - 1) * 50
        and n.queue_number <= b.effective_free * 50
      ) n join support.tickets t on t.id = n.id
    )
    select jsonb_build_object(
      'ok', true,
      'pendingCount', (select count(*) from support.tickets where notification_pending),
      'pageSize', 50,
      'waiting', jsonb_build_object(
        'paid', counts.paid_count,
        'free', counts.free_count,
        'total', counts.paid_count + counts.free_count
      ),
      'next', case when next_one.id is null then null else jsonb_build_object(
        'id', next_one.id,
        'lane', case when next_one.is_paid then 'paid' else 'free' end,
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
        )
      ),
      'tickets', paid_page.tickets || free_page.tickets
    ) into payload
    from counts
    cross join bounds
    cross join paid_page
    cross join free_page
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
    if jsonb_array_length(ticket.thread) >= 500 then return jsonb_build_object('ok',false,'code','RATE_LIMITED'); end if;
    update support.tickets set thread = thread || jsonb_build_array(jsonb_build_object('role','support','message',msg,'at',now())),
      notification_pending = false, status = 'answered', version = version + 1, updated_at = now()
      where id = ticket.id returning * into ticket;
  else return jsonb_build_object('ok',false,'code','INVALID_REQUEST');
  end if;
  return jsonb_build_object('ok',true,'ticket',to_jsonb(ticket) - 'request_id');
end;
$$;

commit;
