-- Screenshot reads (Report a problem): return the base64 text without the
-- line breaks PostgreSQL adds every 76 characters, so the app gets exactly the
-- bytes that were stored. Access rules are unchanged: owner or billing admin.

begin;

create or replace function support.customer_attachment(p_actor uuid, p_attachment uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce((
    select jsonb_build_object('ok', true, 'contentType', a.content_type, 'data', translate(encode(a.data, 'base64'), E'\n', ''))
    from support.ticket_attachments a
    where a.id = p_attachment and a.user_id = p_actor and p_actor is not null
  ), jsonb_build_object('ok', false, 'code', 'NOT_FOUND'));
$$;

create or replace function support.admin_attachment(p_actor uuid, p_attachment uuid) returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare result jsonb;
begin
  if not coalesce(billing.has_billing_admin(p_actor),false) then return jsonb_build_object('ok',false,'code','FORBIDDEN'); end if;
  select jsonb_build_object('ok', true, 'contentType', a.content_type, 'data', translate(encode(a.data, 'base64'), E'\n', '')) into result
    from support.ticket_attachments a where a.id = p_attachment;
  return coalesce(result, jsonb_build_object('ok',false,'code','NOT_FOUND'));
end;
$$;

revoke all on function support.customer_attachment(uuid,uuid), support.admin_attachment(uuid,uuid) from public, anon, authenticated;
grant execute on function support.customer_attachment(uuid,uuid), support.admin_attachment(uuid,uuid) to service_role;

commit;
