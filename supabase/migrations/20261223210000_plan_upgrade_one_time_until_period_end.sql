-- Plan upgrade: the two-hour guard before the period end applies only to
-- periods that renew automatically, where an upgrade could meet a renewal
-- charge. A period that does not renew (one-time payment, or a scheduled
-- cancellation) can be upgraded until it ends.
-- Only this one condition in billing.open_plan_upgrade_checkout changes.
do $$
declare
  def text;
  patched text;
  needle constant text := 'or current_sub.current_period_end <= pg_catalog.now() + interval ''2 hours'' then';
begin
  def := pg_get_functiondef('billing.open_plan_upgrade_checkout(uuid,text,text,integer)'::regprocedure);
  if position('cancel_at_period_end is distinct from true' in def) > 0 then
    return;
  end if;
  if (length(def) - length(replace(def, needle, ''))) <> length(needle) then
    raise exception 'open_plan_upgrade_checkout patch point not found exactly once';
  end if;
  patched := replace(def, needle,
    'or current_sub.current_period_end <= pg_catalog.now()'
    || ' or (current_sub.cancel_at_period_end is distinct from true'
    || ' and current_sub.current_period_end <= pg_catalog.now() + interval ''2 hours'') then');
  execute patched;
end;
$$;
