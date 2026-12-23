drop function if exists public.get_api_site_checkin_credentials();
create function public.get_api_site_checkin_credentials()
returns table(account_id uuid,site_id uuid,site_name text,website_url text,endpoint_url text,username text,password text,checkin_path text,account_label text)
language sql security definer set search_path='' as $$
 select a.id,a.site_id,s.name,s.website_url,s.endpoint_url,a.username,v.decrypted_secret,a.checkin_path,a.account_label
 from public.api_site_checkin_accounts a
 join public.api_sites s on s.id=a.site_id
 join vault.decrypted_secrets v on v.id=a.secret_id
 where a.enabled=true and auth.role()='service_role'
 order by s.name,a.account_label
$$;
revoke all on function public.get_api_site_checkin_credentials() from public,anon,authenticated;
grant execute on function public.get_api_site_checkin_credentials() to service_role;

alter table public.api_site_checkin_runs drop constraint if exists api_site_checkin_runs_status_check;
alter table public.api_site_checkin_runs add constraint api_site_checkin_runs_status_check
check(status in ('success','unverified','failed','skipped','already','auth_failed','need_verification','unsupported','skipped_disabled'));
