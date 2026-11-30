-- Support-only queue scaling and shared 3:1 turn state. No billing writes.
begin;
create index support_waiting_fifo_covering on support.tickets (created_at, id)
  include (user_id) where status in ('open','in_progress');
drop index if exists support.support_waiting_created;

-- Evaluate current paid membership once per user set, not once per ticket.
create function support.waiting_queue()
returns table (id uuid, created_at timestamptz, is_paid boolean)
language sql stable security invoker set search_path = '' as $$
  with paid_users as materialized (
    select distinct s.user_id from billing.subscriptions s
    join billing.plans p on p.plan_id = s.plan_id
    where p.price_minor > 0 and s.current_period_start <= now() and s.current_period_end > now()
      and (s.status = 'ACTIVE' or (s.status = 'PAST_DUE' and s.past_due_grace_until > now()))
  )
  select t.id, t.created_at, p.user_id is not null as is_paid
  from support.tickets t left join paid_users p on p.user_id = t.user_id
  where t.status in ('open','in_progress');
$$;
revoke all on function support.waiting_queue() from public, anon, authenticated;
grant execute on function support.waiting_queue() to service_role;

create table support.queue_turn (
  singleton boolean primary key default true check (singleton),
  paid_since_free integer not null default 0 check (paid_since_free between 0 and 3)
);
alter table support.queue_turn enable row level security;
revoke all on support.queue_turn from public, anon, authenticated;
grant select, update on support.queue_turn to service_role;
create policy queue_turn_server on support.queue_turn to service_role using (true) with check (true);
insert into support.queue_turn values (true, 0);
create function support.advance_queue_turn() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  -- Bulk notices and edits within a waiting state do not consume a turn.
  if old.status in ('open','in_progress') and new.status in ('answered','resolved') then
    update support.queue_turn set paid_since_free =
      case when support.queue_is_paid(new.user_id) then least(3, paid_since_free + 1) else 0 end
    where singleton;
  end if;
  return new;
end;
$$;
revoke all on function support.advance_queue_turn() from public, anon, authenticated;
grant execute on function support.advance_queue_turn() to service_role;
create trigger support_queue_turn after update of status on support.tickets
  for each row execute function support.advance_queue_turn();

create or replace function support.customer_command(p_actor uuid, p_action text, p_body jsonb default '{}') returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare eligible boolean; ticket support.tickets; msg text; request_key uuid;
begin
  if p_actor is null then return jsonb_build_object('ok',false,'code','FORBIDDEN'); end if;
  eligible := support.paid_eligible(p_actor);
  if p_action = 'list' then
    return jsonb_build_object('ok',true,'eligible',eligible,'tickets', coalesce((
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
        ) order by t.created_at desc)
      from (select * from support.tickets where user_id = p_actor order by created_at desc limit 50) t
      left join numbered n on n.id = t.id
    ),'[]'::jsonb));
  end if;
  msg := trim(coalesce(p_body->>'message',''));
  if length(msg) not between 1 and 2000 then return jsonb_build_object('ok',false,'code','INVALID_REQUEST'); end if;
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text, 0));
  if p_action = 'create' then
    if not eligible and coalesce(p_body->>'category','') <> 'billing' then return jsonb_build_object('ok',false,'code','PAID_SUPPORT_REQUIRED'); end if;
    request_key := (p_body->>'requestId')::uuid;
    if request_key is null or coalesce(p_body->>'category','') not in ('billing','technical','account','other') then
      return jsonb_build_object('ok',false,'code','INVALID_REQUEST');
    end if;
    select * into ticket from support.tickets where user_id = p_actor and request_id = request_key;
    if found then return jsonb_build_object('ok',true,'ticket',to_jsonb(ticket) - 'user_id' - 'request_id'); end if;
    if (select count(*) from support.tickets where user_id = p_actor and status in ('open','in_progress')) >= 3
      or (select count(*) from support.tickets where user_id = p_actor and created_at > now() - interval '1 day') >= 10 then
      return jsonb_build_object('ok',false,'code','RATE_LIMITED');
    end if;
    insert into support.tickets(user_id,request_id,category,priority,thread)
      values(p_actor,request_key,p_body->>'category',case when p_body->>'category' = 'billing' then 'high' else 'normal' end,
        jsonb_build_array(jsonb_build_object('role','customer','message',msg,'at',now()))) returning * into ticket;
  elsif p_action = 'reply' then
    select * into ticket from support.tickets where id = (p_body->>'ticketId')::uuid and user_id = p_actor for update;
    if not found then return jsonb_build_object('ok',false,'code','NOT_FOUND'); end if;
    if not eligible and ticket.category <> 'billing' then return jsonb_build_object('ok',false,'code','PAID_SUPPORT_REQUIRED'); end if;
    if jsonb_array_length(ticket.thread) >= 50 then return jsonb_build_object('ok',false,'code','RATE_LIMITED'); end if;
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
    -- Shared server-side 3:1 dispatch recommendation; FIFO inside each lane.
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
    if length(msg) not between 1 and 2000 then return jsonb_build_object('ok',false,'code','INVALID_REQUEST'); end if;
    if jsonb_array_length(ticket.thread) >= 50 then return jsonb_build_object('ok',false,'code','RATE_LIMITED'); end if;
    update support.tickets set thread = thread || jsonb_build_array(jsonb_build_object('role','support','message',msg,'at',now())),
      notification_pending = false, status = 'answered', version = version + 1, updated_at = now()
      where id = ticket.id returning * into ticket;
  else return jsonb_build_object('ok',false,'code','INVALID_REQUEST');
  end if;
  return jsonb_build_object('ok',true,'ticket',to_jsonb(ticket) - 'request_id');
end;
$$;


commit;
