begin;

create or replace function support.admin_history(p_actor uuid, p_page integer default 1)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  safe_page integer := greatest(1, least(coalesce(p_page, 1), 1000000));
  total_count integer;
  page_count integer;
  items jsonb;
begin
  if not coalesce(billing.has_billing_admin(p_actor), false) then
    return jsonb_build_object('ok', false, 'code', 'FORBIDDEN');
  end if;

  select count(*)::integer into total_count
  from support.tickets
  where status in ('answered', 'resolved');

  page_count := greatest(1, (total_count + 49) / 50);
  safe_page := least(safe_page, page_count);

  select coalesce(jsonb_agg(to_jsonb(t) - 'request_id' order by t.updated_at desc, t.id), '[]'::jsonb)
  into items
  from (
    select *
    from support.tickets
    where status in ('answered', 'resolved')
    order by updated_at desc, id
    limit 50 offset (safe_page - 1) * 50
  ) t;

  return jsonb_build_object(
    'ok', true,
    'page', safe_page,
    'pageSize', 50,
    'pageCount', page_count,
    'total', total_count,
    'tickets', items
  );
end;
$$;

revoke all on function support.admin_history(uuid, integer) from public, anon, authenticated;
grant execute on function support.admin_history(uuid, integer) to service_role;

commit;
