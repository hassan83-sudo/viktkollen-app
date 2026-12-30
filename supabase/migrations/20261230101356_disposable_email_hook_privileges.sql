-- Sprint 4B follow-up: least privilege for the Before User Created hook.
--
-- Only Supabase Auth may run the hook, and only the hook may write hook
-- statistics. The statistics write functions and tables were also open to
-- service_role for the removed HTTPS hook; nothing in the app calls them now.
-- In Production, Supabase's default privileges had also given service_role
-- execute on public.auth_before_user_created.
--
-- The hook is SECURITY DEFINER (owner postgres), so it keeps writing
-- statistics without any of these grants. The server keeps read access:
-- execute on the state functions and select on the status table.

revoke execute on function public.auth_before_user_created(jsonb) from service_role;
revoke execute on function public.security_center_record_auth_hook(text, boolean) from service_role;
revoke execute on function security_center.record_auth_hook(text, boolean) from service_role;

revoke all on security_center.auth_hook_receipts from service_role;
revoke insert, update, delete on security_center.auth_hook_status from service_role;

grant select on security_center.auth_hook_status to service_role;
grant execute on function security_center.auth_hook_state() to service_role;
grant execute on function public.security_center_auth_hook_state() to service_role;
grant execute on function public.auth_before_user_created(jsonb) to supabase_auth_admin;
