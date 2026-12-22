-- "Email me a sign-in link" (Roux, 21 Dec): the portal's server records those requests in auth_email_log too, as
-- kind 'magic', next to password resets. Until this runs, the log refuses them and nothing else changes.
alter table public.auth_email_log drop constraint if exists auth_email_log_kind_check;
alter table public.auth_email_log add constraint auth_email_log_kind_check check (kind in ('reset', 'magic'));
