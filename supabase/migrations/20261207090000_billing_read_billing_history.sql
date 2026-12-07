-- #236 steg 2: betalningshistorik för abonnemangssidan.
-- checkout_intents och sumup_renewal_attempts är stängda för direkt läsning,
-- även för service_role. Den här funktionen läser bara den inloggade
-- användarens genomförda köp och lyckade förnyelser, med de kolumner som
-- historiken behöver. Inga referenser, kunder, instrument eller belopp från
-- leverantören lämnas ut. Endast läsning; inga data ändras.
--
-- Åtkomst: bara servern (service_role) får anropa funktionen. anon och
-- authenticated saknar USAGE på schemat billing och får ingen EXECUTE.
-- Servern skickar alltid den verifierade inloggade användarens id, aldrig ett
-- id från klienten. Som extra skydd returneras ingenting om anropet bär en
-- JWT med en annan roll än service_role, även om någon senare skulle ge fler
-- roller rätt att köra funktionen.
create function billing.read_billing_history(p_user_id uuid)
returns jsonb
language sql
stable
security definer
set search_path to 'pg_catalog', 'pg_temp'
as $function$
  select pg_catalog.jsonb_build_object(
    'purchases', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'checkout_id', i.checkout_id,
        'plan_id', i.plan_id,
        'consumed_at', i.consumed_at,
        'created_at', i.created_at
      ) order by i.created_at desc)
      from (
        select checkout_id, plan_id, consumed_at, created_at
        from billing.checkout_intents
        where user_id = p_user_id and status = 'consumed'
        order by created_at desc
        limit 24
      ) i
    ), '[]'::jsonb),
    'renewals', coalesce((
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'subscription_id', a.subscription_id,
        'period_end', a.period_end,
        'created_at', a.created_at,
        'updated_at', a.updated_at
      ) order by a.created_at desc)
      from (
        select r.subscription_id, r.period_end, r.created_at, r.updated_at
        from billing.sumup_renewal_attempts r
        join billing.subscriptions s on s.subscription_id = r.subscription_id
        where s.user_id = p_user_id and r.status = 'succeeded'
        order by r.created_at desc
        limit 24
      ) a
    ), '[]'::jsonb)
  )
  where p_user_id is not null
    and coalesce(
      nullif(pg_catalog.current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
      'service_role'
    ) = 'service_role';
$function$;
revoke all on function billing.read_billing_history(uuid) from public, anon, authenticated, service_role;
grant execute on function billing.read_billing_history(uuid) to service_role;
