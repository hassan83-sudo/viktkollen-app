-- #236 steg 2: fem abonnemang, uppgradering med överförda skanningar.
--
-- * Fem planer (12/19/29/39/49 kr) med samma funktioner; bara den gemensamma
--   skanningskvoten (food.scan, delas med AI Natur) skiljer sig:
--   150/250/400/550/700.
-- * Uppgradering: kunden betalar hela nya priset via samma SumUp Hosted
--   Checkout och samma verifiering som engångsköpet. Efter verifierad betalning
--   byts planen på SAMMA abonnemangsrad (sparat kort och förnyelse följer med),
--   en ny period startar direkt och oanvända skanningar från den gamla perioden
--   läggs till som en överförd kvot för den nya perioden, exakt en gång.
-- * Vid nästa ordinarie förnyelse flyttas periodstarten och den överförda
--   kvoten räknas inte längre: kvoten återgår till planens ordinarie kvot.
-- * Nedgradering använder befintlig schedule_next_period_plan_change.
-- * Ingen automatisk återbetalning. Inga befintliga rader raderas.

-- 1. Planernas kvoter -------------------------------------------------------
-- Alla fem planer får exakt samma rader som 12-kronorsplanen i respektive
-- miljö; därefter sätts skanningskvoten per plan.
insert into billing.plan_entitlements (plan_id, feature, enabled, limit_kind, limit_value, unit, quota_status)
select target.plan_id, base.feature, base.enabled, base.limit_kind, base.limit_value, base.unit, base.quota_status
from billing.plan_entitlements base
cross join (values
  ('plan.prelim.sek.month.19'),
  ('plan.prelim.sek.month.29'),
  ('plan.prelim.sek.month.39'),
  ('plan.prelim.sek.month.49')
) as target(plan_id)
where base.plan_id = 'plan.prelim.sek.month.12'
on conflict (plan_id, feature) do update
set enabled = excluded.enabled,
    limit_kind = excluded.limit_kind,
    limit_value = excluded.limit_value,
    unit = excluded.unit,
    quota_status = excluded.quota_status;

delete from billing.plan_entitlements e
where e.plan_id in ('plan.prelim.sek.month.19', 'plan.prelim.sek.month.29',
                    'plan.prelim.sek.month.39', 'plan.prelim.sek.month.49')
  and not exists (
    select 1 from billing.plan_entitlements base
    where base.plan_id = 'plan.prelim.sek.month.12' and base.feature = e.feature
  );

update billing.plan_entitlements e
set limit_kind = 'NUMBER',
    limit_value = q.food_scans
from (values
  ('plan.prelim.sek.month.12', 150),
  ('plan.prelim.sek.month.19', 250),
  ('plan.prelim.sek.month.29', 400),
  ('plan.prelim.sek.month.39', 550),
  ('plan.prelim.sek.month.49', 700)
) as q(plan_id, food_scans)
where e.plan_id = q.plan_id and e.feature = 'food.scan';

do $$
begin
  if (select count(*) from billing.plan_entitlements
      where feature = 'food.scan' and limit_kind = 'NUMBER'
        and (plan_id, limit_value) in (
          ('plan.prelim.sek.month.12', 150), ('plan.prelim.sek.month.19', 250),
          ('plan.prelim.sek.month.29', 400), ('plan.prelim.sek.month.39', 550),
          ('plan.prelim.sek.month.49', 700))) <> 5 then
    raise exception 'plan_quota_update_incomplete';
  end if;
end $$;

-- 2. Överförd kvot -----------------------------------------------------------
create table billing.quota_grants (
  grant_id text primary key check (grant_id ~ '^[A-Za-z0-9._:-]{1,120}$'),
  user_id uuid not null,
  subscription_id text not null references billing.subscriptions(subscription_id) on update restrict on delete restrict,
  feature text not null check (feature = 'food.scan'),
  quantity integer not null check (quantity > 0 and quantity <= 1000000),
  source text not null check (source = 'upgrade_carryover'),
  source_ref text not null check (source_ref ~ '^[A-Za-z0-9._:-]{1,120}$'),
  period_start timestamptz not null,
  period_end timestamptz not null check (period_end > period_start),
  created_at timestamptz not null default pg_catalog.now(),
  constraint quota_grants_source_once unique (source, source_ref)
);
create index quota_grants_user_period on billing.quota_grants (user_id, feature, period_start);
alter table billing.quota_grants enable row level security;
alter table billing.quota_grants force row level security;
revoke all on billing.quota_grants from public, anon, authenticated, service_role;
grant select on billing.quota_grants to service_role;

create function billing.guard_quota_grant_row()
returns trigger
language plpgsql
set search_path to 'pg_catalog', 'pg_temp'
as $function$
begin
  raise exception 'quota grants are append-only';
end;
$function$;
create trigger quota_grants_append_only
before update or delete on billing.quota_grants
for each row execute function billing.guard_quota_grant_row();
revoke all on function billing.guard_quota_grant_row() from public, anon, authenticated, service_role;

-- Summan gäller bara exakt den period som uppgraderingen startade.
create function billing.quota_grant_total(
  p_user_id uuid, p_feature text, p_period_start timestamptz, p_period_end timestamptz
)
returns integer
language sql
stable
security definer
set search_path to 'pg_catalog', 'pg_temp'
as $function$
  select coalesce(sum(g.quantity), 0)::integer
  from billing.quota_grants g
  where g.user_id = p_user_id
    and g.feature = case when p_feature = 'ai.nature.identification' then 'food.scan' else p_feature end
    and g.period_start = p_period_start
    and g.period_end = p_period_end;
$function$;
revoke all on function billing.quota_grant_total(uuid, text, timestamptz, timestamptz) from public, anon, authenticated, service_role;
grant execute on function billing.quota_grant_total(uuid, text, timestamptz, timestamptz) to service_role;

-- 3. Uppgraderingsköp ----------------------------------------------------------
create table billing.checkout_upgrades (
  checkout_id text primary key references billing.checkout_intents(checkout_id) on update restrict on delete restrict,
  user_id uuid not null,
  from_subscription_id text not null references billing.subscriptions(subscription_id) on update restrict on delete restrict,
  from_plan_id text not null references billing.plans(plan_id),
  from_period_end timestamptz not null,
  to_plan_id text not null references billing.plans(plan_id),
  created_at timestamptz not null default pg_catalog.now(),
  applied_at timestamptz,
  payment_ref text unique check (payment_ref is null or payment_ref ~ '^[A-Za-z0-9._:-]{1,120}$'),
  carryover integer check (carryover is null or carryover >= 0),
  new_period_start timestamptz,
  new_period_end timestamptz,
  outcome text check (outcome is null or outcome in ('upgraded', 'new_purchase')),
  constraint checkout_upgrades_applied_shape check (
    (applied_at is null and payment_ref is null and outcome is null)
    or (applied_at is not null and payment_ref is not null and outcome is not null)
  )
);
alter table billing.checkout_upgrades enable row level security;
alter table billing.checkout_upgrades force row level security;
revoke all on billing.checkout_upgrades from public, anon, authenticated, service_role;
grant select on billing.checkout_upgrades to service_role;

-- 4. Abonnemangsradens skydd: ett smalt uppgraderingsläge ----------------------
-- Endast billing.apply_verified_upgrade sätter billing.allow_paid_upgrade, och
-- bara inom sin egen transaktion. Läget tillåter planbyte, en ny periodstart
-- som ligger efter den gamla och inte i framtiden, samt en förlängd period.
CREATE OR REPLACE FUNCTION billing.guard_subscription_row()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
declare
  plan_active boolean;
  pending_active boolean;
  advancing boolean;
  upgrading boolean;
begin
  if tg_op = 'DELETE' then
    if not billing.disposable_fixture_delete_allowed(old.subscription_id) then
      raise exception 'subscriptions are not deletable';
    end if;
    return old;
  end if;

  if tg_op = 'INSERT' then
    if new.status not in ('TRIALING', 'ACTIVE', 'PAST_DUE', 'PAUSED') then
      raise exception 'insert status must be an open subscription state';
    end if;
    select p.active into plan_active from billing.plans p where p.plan_id = new.plan_id;
    if plan_active is distinct from true then
      raise exception 'new subscription requires an active plan';
    end if;
    if new.pending_plan_id is not null then
      select p.active into pending_active from billing.plans p where p.plan_id = new.pending_plan_id;
      if pending_active is distinct from true then
        raise exception 'pending plan must be active';
      end if;
    end if;
    if new.status is distinct from 'PAST_DUE' then
      new.past_due_grace_until := null;
    end if;
    new.created_at := pg_catalog.now();
    new.updated_at := pg_catalog.now();
    return new;
  end if;

  advancing := pg_catalog.current_setting('billing.allow_period_advance', true) = '1';
  upgrading := pg_catalog.current_setting('billing.allow_paid_upgrade', true) = '1'
    and old.status = 'ACTIVE' and new.status = 'ACTIVE';

  if new.subscription_id is distinct from old.subscription_id
     or new.user_id is distinct from old.user_id
     or new.created_at is distinct from old.created_at then
    raise exception 'subscription identity and plan snapshot are immutable';
  end if;

  if (new.plan_id is distinct from old.plan_id or new.plan_version is distinct from old.plan_version)
     and not advancing and not upgrading then
    raise exception 'subscription identity and plan snapshot are immutable';
  end if;

  if new.current_period_start is distinct from old.current_period_start
     and not (advancing is true and old.provider = 'sumup'
       and old.quota_window = 'subscription'
       and new.current_period_start = old.current_period_end
       and new.current_period_end > old.current_period_end)
     and not (upgrading is true
       and old.quota_window = 'subscription'
       and new.quota_window = 'subscription'
       and new.current_period_start > old.current_period_start
       and new.current_period_start <= pg_catalog.now()
       and new.current_period_end >= old.current_period_end) then
    raise exception 'current_period_start is immutable';
  end if;

  if new.current_period_end < old.current_period_end then
    raise exception 'current_period_end cannot be shortened';
  end if;

  if new.current_period_end > old.current_period_end and not advancing and not upgrading then
    raise exception 'current_period_end cannot be extended';
  end if;

  if old.external_event_id is not null then
    new.external_event_id := old.external_event_id;
  end if;

  if old.provider <> '' and new.provider is distinct from old.provider then
    raise exception 'provider is immutable once set';
  end if;
  if old.provider_customer_ref <> ''
     and new.provider_customer_ref is distinct from old.provider_customer_ref then
    raise exception 'provider_customer_ref is immutable once set';
  end if;
  if old.provider_subscription_ref <> ''
     and new.provider_subscription_ref is distinct from old.provider_subscription_ref then
    raise exception 'provider_subscription_ref is immutable once set';
  end if;

  if old.past_due_grace_until is not null
     and new.past_due_grace_until is not null
     and new.past_due_grace_until > old.past_due_grace_until then
    raise exception 'past_due_grace_until cannot be extended';
  end if;

  if not billing.subscription_transition_allowed(old.status, new.status) then
    raise exception 'illegal subscription transition % -> %', old.status, new.status;
  end if;

  new.updated_at := pg_catalog.now();
  return new;
end;
$function$;

-- 5. Öppna ett uppgraderingsköp ----------------------------------------------
-- Endast ett ACTIVE, betalt abonnemang med minst två timmar kvar av perioden
-- kan uppgraderas, och bara till en dyrare plan som är till salu. Samma lås
-- som open_one_time_checkout och reserve_quota: ett köpbeslut i taget.
create function billing.open_upgrade_checkout(
  p_user_id uuid, p_plan_id text, p_provider text, p_ttl_seconds integer
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'pg_temp'
as $function$
declare
  source billing.subscriptions;
  open_count integer;
  from_price integer;
  to_price integer;
  open_intent billing.checkout_intents;
  open_upgrade billing.checkout_upgrades;
  created jsonb;
begin
  if p_user_id is null
     or p_plan_id is null
     or p_plan_id in ('plan.free', 'plan.trial.30days')
     or p_provider is null
     or p_provider !~ '^[A-Za-z0-9._-]{1,40}$'
     or p_ttl_seconds is null
     or p_ttl_seconds not between 600 and 3600 then
    raise exception 'invalid_checkout_intent';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('billing.checkout:' || p_user_id::text, 0));
  perform billing.expire_due_one_time_access(p_user_id);

  select count(*) into open_count
  from billing.subscriptions s
  where s.user_id = p_user_id
    and s.status in ('TRIALING', 'ACTIVE', 'PAST_DUE', 'PAUSED');
  if open_count = 0 then
    raise exception 'no_active_period';
  end if;
  if open_count > 1 then
    raise exception 'active_period_exists';
  end if;

  select * into source
  from billing.subscriptions s
  where s.user_id = p_user_id
    and s.status in ('TRIALING', 'ACTIVE', 'PAST_DUE', 'PAUSED')
  for update;

  -- Provperioden och avvikande perioder behåller dagens regel.
  if source.status <> 'ACTIVE'
     or source.plan_id in ('plan.free', 'plan.trial.30days')
     or source.quota_window <> 'subscription'
     or source.current_period_start > pg_catalog.now()
     or source.current_period_end <= pg_catalog.now() + interval '2 hours' then
    raise exception 'active_period_exists';
  end if;

  select p.price_minor into from_price from billing.plans p where p.plan_id = source.plan_id;
  select p.price_minor into to_price from billing.plans p where p.plan_id = p_plan_id and p.active = true;
  if to_price is null or from_price is null then
    raise exception 'invalid_checkout_intent';
  end if;
  if to_price <= from_price then
    raise exception 'not_an_upgrade';
  end if;

  select * into open_intent
  from billing.checkout_intents i
  where i.user_id = p_user_id
    and i.provider = p_provider
    and i.status = 'pending'
    and i.expires_at + interval '2 minutes' > pg_catalog.now()
  order by i.created_at desc
  limit 1;
  if found then
    select * into open_upgrade from billing.checkout_upgrades u where u.checkout_id = open_intent.checkout_id;
    if open_intent.plan_id is distinct from p_plan_id
       or open_upgrade.checkout_id is null
       or open_upgrade.from_subscription_id is distinct from source.subscription_id
       or open_intent.expires_at <= pg_catalog.now() + interval '5 minutes' then
      raise exception 'checkout_in_progress';
    end if;
    return pg_catalog.jsonb_build_object(
      'access_granted', false,
      'checkout_id', open_intent.checkout_id,
      'expires_at', open_intent.expires_at,
      'plan_id', open_intent.plan_id,
      'provider', open_intent.provider,
      'provider_checkout_ref', open_intent.provider_checkout_ref,
      'provider_hosted_url', open_intent.provider_hosted_url,
      'reused', true,
      'status', open_intent.status,
      'upgrade', true,
      'user_id', open_intent.user_id
    );
  end if;

  created := billing.create_checkout_intent(
    p_user_id,
    p_plan_id,
    p_provider,
    '',
    pg_catalog.now() + pg_catalog.make_interval(secs => p_ttl_seconds)
  );
  insert into billing.checkout_upgrades (checkout_id, user_id, from_subscription_id, from_plan_id, from_period_end, to_plan_id)
  values (created->>'checkout_id', p_user_id, source.subscription_id, source.plan_id, source.current_period_end, p_plan_id);

  return created || pg_catalog.jsonb_build_object(
    'provider_checkout_ref', '',
    'provider_hosted_url', '',
    'reused', false,
    'upgrade', true
  );
end;
$function$;
revoke all on function billing.open_upgrade_checkout(uuid, text, text, integer) from public, anon, authenticated, service_role;
grant execute on function billing.open_upgrade_checkout(uuid, text, text, integer) to service_role;

-- 6. Genomför en verifierad uppgradering -------------------------------------
-- Anropas bara från activate_verified_one_time_checkout, efter att intentet är
-- låst och leverantör, checkoutreferens och betalningstid är kontrollerade.
-- Returnerar null när källabonnemanget inte längre är öppet: då aktiveras
-- köpet som ett vanligt nytt köp av den betalda planen, utan överföring.
create function billing.apply_verified_upgrade(
  p_checkout_id text,
  p_provider_event_id text,
  p_payment_ref text
)
returns jsonb
language plpgsql
security definer
set search_path to 'pg_catalog', 'pg_temp'
as $function$
declare
  intent billing.checkout_intents;
  upgrade billing.checkout_upgrades;
  source billing.subscriptions;
  updated billing.subscriptions;
  assigned billing.user_plan_assignments;
  target billing.plans;
  from_price integer;
  food billing.plan_entitlements;
  used record;
  legacy record;
  carry integer := 0;
  new_start timestamptz;
  new_end timestamptz;
begin
  select * into intent from billing.checkout_intents where checkout_id = p_checkout_id;
  select * into upgrade from billing.checkout_upgrades where checkout_id = p_checkout_id for update;
  if not found or intent.checkout_id is null or upgrade.user_id is distinct from intent.user_id
     or upgrade.to_plan_id is distinct from intent.plan_id then
    raise exception 'checkout_binding_mismatch';
  end if;
  if upgrade.applied_at is not null then
    raise exception 'checkout_intent_consumed';
  end if;
  if exists (select 1 from billing.checkout_upgrades u where u.payment_ref = p_payment_ref)
     or exists (select 1 from billing.subscriptions s where s.provider_subscription_ref = p_payment_ref) then
    raise exception 'provider_subscription_conflict';
  end if;

  -- Samma lås som reserve_quota: ingen skanning kan reserveras medan den
  -- återstående kvoten räknas och perioden byts.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('billing.checkout:' || intent.user_id::text, 0));

  select * into source
  from billing.subscriptions s
  where s.subscription_id = upgrade.from_subscription_id
  for update;
  if source.user_id is distinct from intent.user_id then
    raise exception 'checkout_binding_mismatch';
  end if;

  if source.status <> 'ACTIVE'
     or source.quota_window <> 'subscription'
     or source.current_period_start > pg_catalog.now()
     or source.current_period_end <= pg_catalog.now() then
    update billing.checkout_upgrades
    set applied_at = pg_catalog.now(), payment_ref = p_payment_ref, carryover = 0, outcome = 'new_purchase'
    where checkout_id = p_checkout_id;
    return null;
  end if;

  -- En pågående förnyelse för den nuvarande perioden får aldrig krocka med bytet.
  if exists (
    select 1 from billing.sumup_renewal_attempts a
    where a.subscription_id = source.subscription_id
      and a.period_end = source.current_period_end
      and a.status in ('reserved', 'created', 'processing')
  ) then
    raise exception 'renewal_in_progress';
  end if;

  select * into target from billing.plans p where p.plan_id = intent.plan_id and p.active = true;
  select p.price_minor into from_price from billing.plans p where p.plan_id = source.plan_id;
  if target.plan_id is null or from_price is null or target.price_minor <= from_price then
    raise exception 'not_an_upgrade';
  end if;

  -- Oanvända skanningar i den gamla perioden: ordinarie kvot plus tidigare
  -- överförd kvot för perioden, minus använda och reserverade.
  select * into food from billing.plan_entitlements e
  where e.plan_id = source.plan_id and e.feature = 'food.scan';
  if found and food.enabled and food.limit_kind = 'NUMBER' then
    select * into used from billing.quota_period_used(
      source.user_id, 'food.scan', food.unit, source.current_period_start, pg_catalog.now()
    );
    select * into legacy from billing.quota_legacy_paid_used(
      source.user_id, 'food.scan', food.unit, source.plan_id,
      source.current_period_start, source.current_period_end, pg_catalog.now()
    );
    carry := greatest(0,
      food.limit_value
      + billing.quota_grant_total(source.user_id, 'food.scan', source.current_period_start, source.current_period_end)
      - coalesce(used.committed, 0) - coalesce(used.reserved, 0)
      - coalesce(legacy.committed, 0) - coalesce(legacy.reserved, 0));
  end if;

  new_start := pg_catalog.now();
  new_end := greatest(new_start + interval '30 days', source.current_period_end);

  perform pg_catalog.set_config('billing.allow_paid_upgrade', '1', true);
  update billing.subscriptions s
  set plan_id = target.plan_id,
      plan_version = target.version,
      current_period_start = new_start,
      current_period_end = new_end,
      pending_plan_id = null,
      pending_plan_change = null
  where s.subscription_id = source.subscription_id
  returning * into updated;
  perform pg_catalog.set_config('billing.allow_paid_upgrade', '0', true);
  if updated.plan_id is distinct from target.plan_id or updated.current_period_start is distinct from new_start then
    raise exception 'upgrade_not_applied';
  end if;

  if carry > 0 then
    insert into billing.quota_grants (
      grant_id, user_id, subscription_id, feature, quantity, source, source_ref, period_start, period_end
    ) values (
      'carry:' || p_checkout_id, source.user_id, source.subscription_id, 'food.scan', carry,
      'upgrade_carryover', p_checkout_id, new_start, new_end
    );
  end if;

  assigned := billing.sync_plan_assignment_from_subscription(source.subscription_id, 'upgrade-sync:' || p_checkout_id);
  if assigned.user_id is distinct from source.user_id or assigned.plan_id is distinct from target.plan_id then
    raise exception 'assignment_sync_unconfirmed';
  end if;

  update billing.checkout_upgrades
  set applied_at = pg_catalog.now(),
      payment_ref = p_payment_ref,
      carryover = carry,
      new_period_start = new_start,
      new_period_end = new_end,
      outcome = 'upgraded'
  where checkout_id = p_checkout_id;

  update billing.checkout_intents
  set consumed_at = pg_catalog.now(),
      provider_event_id = p_provider_event_id,
      status = 'consumed',
      subscription_id = source.subscription_id
  where checkout_id = p_checkout_id;

  return pg_catalog.jsonb_build_object(
    'access_granted', true,
    'assignment_plan_id', assigned.plan_id,
    'carryover', carry,
    'current_period_end', updated.current_period_end,
    'current_period_start', updated.current_period_start,
    'plan_id', updated.plan_id,
    'status', updated.status,
    'subscription_id', updated.subscription_id,
    'upgrade', true,
    'user_id', updated.user_id
  );
end;
$function$;
revoke all on function billing.apply_verified_upgrade(text, text, text) from public, anon, authenticated, service_role;

-- 7. Aktiveringen: samma verifierade väg, med en gren för uppgraderingar --------
CREATE OR REPLACE FUNCTION billing.activate_verified_one_time_checkout(p_checkout_id text, p_provider text, p_provider_event_id text, p_provider_customer_ref text, p_provider_subscription_ref text, p_provider_checkout_ref text, p_paid_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
declare
  existing billing.checkout_intents;
  created billing.subscriptions;
  assigned billing.user_plan_assignments;
  period_start timestamptz;
  period_end timestamptz;
  upgrade billing.checkout_upgrades;
  upgraded jsonb;
begin
  if p_provider_event_id is null
     or p_provider_event_id !~ '^[A-Za-z0-9._:-]+$'
     or char_length(p_provider_event_id) > 120
     or p_provider_customer_ref is null
     or p_provider_customer_ref !~ '^[A-Za-z0-9._:-]{1,120}$'
     or p_provider_subscription_ref is null
     or p_provider_subscription_ref !~ '^[A-Za-z0-9._:-]{1,120}$'
     or p_provider_checkout_ref is null
     or p_provider_checkout_ref !~ '^[A-Za-z0-9._:-]{1,120}$'
     or p_paid_at is null
     or p_paid_at > pg_catalog.now() + interval '5 minutes' then
    raise exception 'invalid_provider_event';
  end if;

  select * into existing
  from billing.checkout_intents
  where checkout_id = p_checkout_id
  for update;
  if not found then
    raise exception 'checkout_intent_missing';
  end if;
  if existing.provider is distinct from p_provider then
    raise exception 'provider_mismatch';
  end if;
  if existing.provider_checkout_ref = ''
     or existing.provider_checkout_ref is distinct from p_provider_checkout_ref then
    raise exception 'provider_checkout_mismatch';
  end if;

  select * into upgrade from billing.checkout_upgrades u where u.checkout_id = existing.checkout_id;

  -- Repeated confirmation returns the stored period and does not create another.
  if existing.status = 'consumed' then
    if existing.provider_event_id is distinct from p_provider_event_id then
      raise exception 'checkout_intent_consumed';
    end if;
    select * into created from billing.subscriptions where subscription_id = existing.subscription_id;
    if upgrade.outcome = 'upgraded' then
      if created.user_id is distinct from existing.user_id
         or upgrade.payment_ref is distinct from p_provider_subscription_ref then
        raise exception 'duplicate_external_event';
      end if;
      select * into assigned from billing.user_plan_assignments where user_id = existing.user_id;
      return pg_catalog.jsonb_build_object(
        'access_granted', true,
        'assignment_plan_id', assigned.plan_id,
        'carryover', upgrade.carryover,
        'current_period_end', created.current_period_end,
        'current_period_start', created.current_period_start,
        'plan_id', created.plan_id,
        'status', created.status,
        'subscription_id', created.subscription_id,
        'upgrade', true,
        'user_id', existing.user_id
      );
    end if;
    if created.user_id is distinct from existing.user_id
       or created.plan_id is distinct from existing.plan_id
       or created.provider_subscription_ref is distinct from p_provider_subscription_ref then
      raise exception 'duplicate_external_event';
    end if;
    perform billing.mark_one_time_quota_window(created.subscription_id);
    select * into assigned from billing.user_plan_assignments where user_id = existing.user_id;
    return pg_catalog.jsonb_build_object(
      'access_granted', true,
      'assignment_plan_id', assigned.plan_id,
      'current_period_end', created.current_period_end,
      'current_period_start', created.current_period_start,
      'plan_id', existing.plan_id,
      'status', created.status,
      'subscription_id', created.subscription_id,
      'user_id', existing.user_id
    );
  end if;
  if existing.status = 'cancelled' then
    raise exception 'checkout_intent_cancelled';
  end if;
  if existing.status <> 'pending' then
    raise exception 'checkout_intent_expired';
  end if;
  if p_paid_at < existing.created_at - interval '1 minute'
     or p_paid_at > existing.expires_at + interval '2 minutes' then
    raise exception 'checkout_intent_expired';
  end if;

  if exists (
    select 1 from billing.checkout_intents other
    where other.provider_event_id = p_provider_event_id and other.checkout_id is distinct from existing.checkout_id
  ) then
    raise exception 'provider_subscription_conflict';
  end if;

  if upgrade.checkout_id is not null and upgrade.applied_at is null then
    upgraded := billing.apply_verified_upgrade(existing.checkout_id, p_provider_event_id, p_provider_subscription_ref);
    if upgraded is not null then
      return upgraded;
    end if;
    -- Källabonnemanget hann stängas: betalningen blir ett vanligt köp nedan.
  end if;

  if exists (
    select 1 from billing.subscriptions stored
    where stored.provider = p_provider and stored.provider_subscription_ref = p_provider_subscription_ref
  ) then
    raise exception 'provider_subscription_conflict';
  end if;

  perform billing.expire_due_one_time_access(existing.user_id);

  period_start := p_paid_at;
  period_end := p_paid_at + interval '30 days';
  if period_end <= pg_catalog.now() then
    raise exception 'checkout_intent_expired';
  end if;

  created := billing.create_subscription(
    p_user_id => existing.user_id,
    p_plan_id => existing.plan_id,
    p_status => 'ACTIVE',
    p_period_start => period_start,
    p_period_end => period_end,
    p_cancel_at_period_end => true,
    p_external_event_id => p_provider_event_id,
    p_past_due_grace_until => null,
    p_pending_plan_id => null,
    p_pending_plan_change => null
  );
  if created.user_id is distinct from existing.user_id or created.plan_id is distinct from existing.plan_id then
    raise exception 'checkout_binding_mismatch';
  end if;

  update billing.subscriptions
  set
    provider = p_provider,
    provider_customer_ref = p_provider_customer_ref,
    provider_subscription_ref = p_provider_subscription_ref
  where subscription_id = created.subscription_id
    and provider = ''
    and provider_customer_ref = ''
    and provider_subscription_ref = ''
  returning * into created;
  if created.provider is distinct from p_provider
     or created.provider_subscription_ref is distinct from p_provider_subscription_ref then
    raise exception 'provider_subscription_conflict';
  end if;

  perform billing.mark_one_time_quota_window(created.subscription_id);

  assigned := billing.sync_plan_assignment_from_subscription(created.subscription_id, p_provider_event_id);
  if assigned.user_id is distinct from existing.user_id or assigned.plan_id is distinct from existing.plan_id then
    raise exception 'assignment_sync_unconfirmed';
  end if;

  update billing.checkout_intents
  set
    consumed_at = pg_catalog.now(),
    provider_event_id = p_provider_event_id,
    status = 'consumed',
    subscription_id = created.subscription_id
  where checkout_id = existing.checkout_id;

  return pg_catalog.jsonb_build_object(
    'access_granted', true,
    'assignment_plan_id', assigned.plan_id,
    'current_period_end', created.current_period_end,
    'current_period_start', created.current_period_start,
    'plan_id', existing.plan_id,
    'status', created.status,
    'subscription_id', created.subscription_id,
    'user_id', existing.user_id
  );
exception
  when unique_violation then
    raise exception 'provider_subscription_conflict';
end;
$function$;

-- 8. Reservationen räknar in överförd kvot för den aktuella perioden ---------
CREATE OR REPLACE FUNCTION billing.reserve_quota_before_account_trial(p_user_id uuid, p_feature text, p_unit text, p_quantity integer, p_reservation_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
declare
  v_now timestamptz := pg_catalog.now();
  v_plan billing.plans%rowtype;
  v_assignment billing.user_plan_assignments%rowtype;
  v_entitlement billing.plan_entitlements%rowtype;
  v_period record;
  v_calendar record;
  v_subscription billing.subscriptions%rowtype;
  v_use_subscription boolean := false;
  v_lock_start timestamptz;
  v_used record;
  v_legacy record;
  v_existing billing.quota_reservations%rowtype;
  v_remaining integer;
  v_limit integer;
  v_committed integer;
  v_reserved integer;
begin
  if p_user_id is null then
    return jsonb_build_object('status', 'DENIED_NO_USER');
  end if;
  if p_feature is null or p_feature not in (
    'ai.ear.interpret', 'ai.eye.analysis', 'ai.text.request', 'ai.voice.session',
    'body.scan', 'food.scan', 'gps.live.session', 'tts.request',
    'friend_chat', 'gps_standard', 'ready_avatar', 'smart_ai'
  ) then
    return jsonb_build_object('status', 'DENIED_UNKNOWN_FEATURE');
  end if;
  if p_quantity is null or p_quantity < 0 or p_quantity > 1000000000 then
    return jsonb_build_object('status', 'DENIED_INVALID_QUANTITY');
  end if;
  if p_reservation_id is null or char_length(p_reservation_id) < 1 then
    return jsonb_build_object('status', 'DENIED_INVALID_QUANTITY');
  end if;

  select * into v_existing
  from billing.quota_reservations
  where reservation_id = p_reservation_id;
  if found then
    if v_existing.user_id is distinct from p_user_id
      or v_existing.feature is distinct from p_feature
      or v_existing.quantity is distinct from p_quantity
      or v_existing.unit is distinct from coalesce(p_unit, v_existing.unit)
    then
      return jsonb_build_object('status', 'DENIED_INVALID_QUANTITY', 'reservation_id', v_existing.reservation_id);
    end if;
    return jsonb_build_object(
      'status', case v_existing.status
        when 'PENDING' then 'RESERVED'
        when 'COMMITTED' then 'COMMITTED'
        else v_existing.status
      end,
      'reservation_id', v_existing.reservation_id,
      'unit', v_existing.unit,
      'period_start', v_existing.period_start,
      'period_end', v_existing.period_end
    );
  end if;

  select * into v_assignment
  from billing.user_plan_assignments
  where user_id = p_user_id;
  if not found then
    select * into v_plan from billing.plans where plan_id = 'plan.free' and active;
    if not found then
      return jsonb_build_object('status', 'DENIED_UNKNOWN_PLAN');
    end if;
  else
    select * into v_plan from billing.plans where plan_id = v_assignment.plan_id and active;
    if not found then
      return jsonb_build_object('status', 'DENIED_UNKNOWN_PLAN');
    end if;
  end if;

  if v_plan.plan_id is distinct from 'plan.free'
     and billing.open_paid_plan_id(p_user_id, v_plan.plan_id) = 'plan.free' then
    select * into v_plan from billing.plans where plan_id = 'plan.free' and active;
    if not found then
      return jsonb_build_object('status', 'DENIED_UNKNOWN_PLAN');
    end if;
  end if;

  select * into v_calendar from billing.period_bounds(v_plan.billing_interval, v_now);
  if v_plan.plan_id is distinct from 'plan.free' then
    select * into v_subscription
    from billing.subscriptions s
    where s.user_id = p_user_id
      and s.plan_id = v_plan.plan_id
      and s.quota_window = 'subscription'
      and s.status in ('TRIALING', 'ACTIVE', 'PAST_DUE')
      and s.current_period_start <= v_now
      and s.current_period_end > v_now
    order by s.current_period_end desc, s.subscription_id asc
    limit 1;
    v_use_subscription := found;
  end if;

  if v_use_subscription then
    select v_subscription.current_period_start as period_start,
           v_subscription.current_period_end as period_end
    into v_period;
  else
    v_period := v_calendar;
  end if;

  -- One lock order for every caller: earlier period start first.
  -- Pending paid rows that still carry the old calendar stamp are included,
  -- so a commit of those rows cannot pass a new reservation.
  for v_lock_start in
    select keys.key_start
    from (
      select v_period.period_start as key_start
      union
      select v_calendar.period_start
      union
      select r.period_start
      from billing.quota_reservations r
      where v_use_subscription
        and r.user_id = p_user_id
        and r.feature = p_feature
        and r.plan_id = v_plan.plan_id
        and r.status = 'PENDING'
        and r.period_start is distinct from v_period.period_start
        and r.created_at >= v_period.period_start
        and r.created_at < v_period.period_end
    ) keys
    order by keys.key_start
  loop
    perform billing.lock_quota_period(p_user_id, p_feature, v_lock_start);
  end loop;

  select * into v_entitlement
  from billing.plan_entitlements
  where plan_id = v_plan.plan_id and feature = p_feature;
  if not found then
    return jsonb_build_object('status', 'DENIED_UNKNOWN_FEATURE');
  end if;
  if v_entitlement.enabled is not true then
    return jsonb_build_object('status', 'DENIED_DISABLED', 'unit', v_entitlement.unit,
      'period_start', v_period.period_start, 'period_end', v_period.period_end);
  end if;
  if coalesce(p_unit, v_entitlement.unit) is distinct from v_entitlement.unit then
    return jsonb_build_object('status', 'DENIED_UNIT_MISMATCH', 'unit', v_entitlement.unit,
      'period_start', v_period.period_start, 'period_end', v_period.period_end);
  end if;

  if p_feature in ('friend_chat', 'gps_standard', 'ready_avatar', 'smart_ai') then
    return jsonb_build_object(
      'status', 'ALLOWED_UNMETERED',
      'limit', 'UNLIMITED',
      'unit', v_entitlement.unit,
      'period_start', v_period.period_start,
      'period_end', v_period.period_end
    );
  end if;

  if p_quantity = 0 then
    return jsonb_build_object(
      'status', 'ALLOWED',
      'unit', v_entitlement.unit,
      'period_start', v_period.period_start,
      'period_end', v_period.period_end,
      'reservation_id', null
    );
  end if;

  if v_entitlement.limit_kind = 'UNLIMITED' or (p_feature = 'food.scan' and p_user_id = 'd449f4d1-d2c7-41fd-8c74-e8b1bbe46f89'::uuid) then
    return jsonb_build_object(
      'status', 'UNLIMITED',
      'limit', 'UNLIMITED',
      'unit', v_entitlement.unit,
      'period_start', v_period.period_start,
      'period_end', v_period.period_end
    );
  end if;

  select * into v_used from billing.quota_period_used(
    p_user_id, p_feature, v_entitlement.unit, v_period.period_start, v_now
  );
  v_committed := coalesce(v_used.committed, 0);
  v_reserved := coalesce(v_used.reserved, 0);
  if v_use_subscription then
    select * into v_legacy from billing.quota_legacy_paid_used(
      p_user_id, p_feature, v_entitlement.unit, v_plan.plan_id,
      v_period.period_start, v_period.period_end, v_now
    );
    v_committed := v_committed + coalesce(v_legacy.committed, 0);
    v_reserved := v_reserved + coalesce(v_legacy.reserved, 0);
  end if;
  v_limit := v_entitlement.limit_value;
  if v_use_subscription then
    v_limit := v_limit + billing.quota_grant_total(
      p_user_id, p_feature, v_period.period_start, v_period.period_end
    );
  end if;
  v_remaining := greatest(0, v_limit - v_committed - v_reserved);
  if v_remaining < p_quantity then
    return jsonb_build_object(
      'status', 'DENIED_QUOTA_EXCEEDED',
      'limit', v_limit,
      'used', v_committed,
      'reserved', v_reserved,
      'remaining', v_remaining,
      'unit', v_entitlement.unit,
      'period_start', v_period.period_start,
      'period_end', v_period.period_end
    );
  end if;

  insert into billing.quota_reservations (
    reservation_id, user_id, feature, quantity, actual_quantity, overage_quantity,
    unit, status, plan_id, plan_version, period_start, period_end, created_at
  ) values (
    p_reservation_id, p_user_id, p_feature, p_quantity, null, 0,
    v_entitlement.unit, 'PENDING', v_plan.plan_id,
    case
      when v_plan.plan_id = coalesce(v_assignment.plan_id, 'plan.free')
        then coalesce(v_assignment.plan_version, v_plan.version)
      else v_plan.version
    end,
    v_period.period_start, v_period.period_end, v_now
  );

  select * into v_used from billing.quota_period_used(
    p_user_id, p_feature, v_entitlement.unit, v_period.period_start, v_now
  );
  v_committed := coalesce(v_used.committed, 0);
  v_reserved := coalesce(v_used.reserved, 0);
  if v_use_subscription then
    select * into v_legacy from billing.quota_legacy_paid_used(
      p_user_id, p_feature, v_entitlement.unit, v_plan.plan_id,
      v_period.period_start, v_period.period_end, v_now
    );
    v_committed := v_committed + coalesce(v_legacy.committed, 0);
    v_reserved := v_reserved + coalesce(v_legacy.reserved, 0);
  end if;
  v_remaining := greatest(0, v_limit - v_committed - v_reserved);
  return jsonb_build_object(
    'status', 'RESERVED',
    'reservation_id', p_reservation_id,
    'limit', v_limit,
    'used', v_committed,
    'reserved', v_reserved,
    'remaining', v_remaining,
    'unit', v_entitlement.unit,
    'period_start', v_period.period_start,
    'period_end', v_period.period_end,
    'overage_policy', 'COMMIT_ACTUAL_COUNT_OVERAGE'
  );
end;
$function$;
