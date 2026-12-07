-- #236 steg 2: de fem beslutade abonnemangen kan säljas.
-- 12 kr behåller dagens regel (till salu om inget annat är satt).
-- 19, 29, 39 och 49 kr säljs först när en admin uttryckligen har aktiverat
-- dem med set_plan_availability, så migreringen öppnar ingen försäljning själv.
CREATE OR REPLACE FUNCTION billing.plan_enabled_for_sale(p_plan_id text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  select case
    when p_plan_id = 'plan.prelim.sek.month.12' then coalesce((
      select enabled_for_sale from billing.plan_commercial_controls where plan_id = p_plan_id
    ), true)
    when p_plan_id in ('plan.prelim.sek.month.19', 'plan.prelim.sek.month.29',
                       'plan.prelim.sek.month.39', 'plan.prelim.sek.month.49') then coalesce((
      select enabled_for_sale from billing.plan_commercial_controls where plan_id = p_plan_id
    ), false)
    else false
  end;
$function$;
