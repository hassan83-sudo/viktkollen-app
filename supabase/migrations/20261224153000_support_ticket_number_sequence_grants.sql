-- Preview send failed with 503 because INSERT into support.tickets uses
-- nextval(support.ticket_number_seq) and service_role had no USAGE.
-- Keep browser roles denied.

begin;
grant usage, select on sequence support.ticket_number_seq to service_role;
revoke all on sequence support.ticket_number_seq from public, anon, authenticated;
commit;
