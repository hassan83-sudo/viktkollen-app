-- Steg B: loggning av redan verifierade betalningar och förnyelser.
--
-- AFTER-triggers på billing.checkout_intents (status -> consumed) och
-- billing.sumup_renewal_attempts (status -> succeeded). Triggerfunktionerna
-- läser bara och skriver enbart till billing.sale_records eller, vid fel,
-- billing.sale_record_failures. De returnerar null (AFTER) och fångar alla
-- fel, så en verifierad betalning eller förnyelse kan aldrig stoppas eller
-- ändras av loggningen. Befintliga skyddstriggrar lämnas orörda.

begin;

create or replace function billing.log_checkout_sale()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  ctx billing.checkout_sale_context;
  residence billing.customer_tax_residence;
  amount bigint;
  currency text;
begin
  begin
    select * into ctx from billing.checkout_sale_context where checkout_id = new.checkout_id;
    select * into residence from billing.customer_tax_residence where user_id = new.user_id;
    if ctx.checkout_id is not null then
      amount := ctx.amount_minor;
      currency := ctx.currency;
    else
      select p.price_minor, p.currency into amount, currency
      from billing.plans p where p.plan_id = new.plan_id
      order by p.version desc limit 1;
    end if;
    if amount is null then
      raise exception 'sale_amount_unknown';
    end if;
    perform billing.write_sale_record(
      'checkout', new.checkout_id, new.user_id,
      coalesce(new.provider_event_id, new.provider_checkout_ref), new.provider_checkout_ref,
      coalesce(new.consumed_at, pg_catalog.now()), coalesce(currency, 'SEK'), amount, new.plan_id,
      coalesce(ctx.country_code, residence.declared_country),
      case when ctx.checkout_id is not null then ctx.ip_country else residence.ip_country end
    );
  exception when others then
    insert into billing.sale_record_failures (source, source_ref, error)
    values ('checkout', new.checkout_id, left(sqlerrm, 200));
  end;
  return null;
end;
$$;

create or replace function billing.log_renewal_sale()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Raden läses som jsonb: belopps- och transaktionsfälten finns inte i alla
  -- miljöer. Saknas de används abonnemangets planpris.
  attempt jsonb := pg_catalog.to_jsonb(new);
  owner uuid;
  sub_plan text;
  sub_version integer;
  amount bigint;
  currency text;
  plan text;
  residence billing.customer_tax_residence;
begin
  begin
    select s.user_id, s.plan_id, s.plan_version into owner, sub_plan, sub_version
    from billing.subscriptions s where s.subscription_id = new.subscription_id;
    if owner is null then
      raise exception 'renewal_owner_unknown';
    end if;
    amount := nullif(attempt->>'expected_amount_minor', '')::bigint;
    plan := nullif(attempt->>'expected_plan_id', '');
    currency := nullif(attempt->>'expected_currency', '');
    if amount is null or plan is null then
      plan := sub_plan;
      select p.price_minor, p.currency into amount, currency
      from billing.plans p
      where p.plan_id = sub_plan and (sub_version is null or p.version = sub_version)
      order by p.version desc limit 1;
    end if;
    if amount is null or plan is null then
      raise exception 'renewal_amount_unknown';
    end if;
    select * into residence from billing.customer_tax_residence where user_id = owner;
    perform billing.write_sale_record(
      'renewal', new.checkout_reference, owner,
      coalesce(nullif(attempt->>'observed_transaction_id', ''), new.provider_checkout_ref), new.provider_checkout_ref,
      coalesce(new.updated_at, pg_catalog.now()), coalesce(currency, 'SEK'),
      amount, plan,
      residence.declared_country, residence.ip_country
    );
  exception when others then
    insert into billing.sale_record_failures (source, source_ref, error)
    values ('renewal', new.checkout_reference, left(sqlerrm, 200));
  end;
  return null;
end;
$$;

revoke all on function billing.log_checkout_sale() from public, anon, authenticated, service_role;
revoke all on function billing.log_renewal_sale() from public, anon, authenticated, service_role;

create or replace trigger log_checkout_sale
  after update of status on billing.checkout_intents
  for each row
  when (new.status = 'consumed' and old.status is distinct from 'consumed')
  execute function billing.log_checkout_sale();

create or replace trigger log_renewal_sale_update
  after update of status on billing.sumup_renewal_attempts
  for each row
  when (new.status = 'succeeded' and old.status is distinct from 'succeeded')
  execute function billing.log_renewal_sale();

create or replace trigger log_renewal_sale_insert
  after insert on billing.sumup_renewal_attempts
  for each row
  when (new.status = 'succeeded')
  execute function billing.log_renewal_sale();

commit;
