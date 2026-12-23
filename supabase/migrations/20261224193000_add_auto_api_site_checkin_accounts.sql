create table if not exists public.api_site_checkin_accounts (
 id uuid primary key default gen_random_uuid(),
 site_id uuid not null references public.api_sites(id) on delete cascade,
 account_label text not null default '默认账号',
 username text not null,
 secret_id uuid not null,
 checkin_path text not null default '/api/user/checkin',
 enabled boolean not null default true,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(site_id,username)
);
alter table public.api_site_checkin_accounts enable row level security;
drop policy if exists "Admins manage API site check-in accounts" on public.api_site_checkin_accounts;
create policy "Admins manage API site check-in accounts" on public.api_site_checkin_accounts
 for all to authenticated
 using(exists(select 1 from public.site_admins sa where sa.user_id=(select auth.uid())))
 with check(exists(select 1 from public.site_admins sa where sa.user_id=(select auth.uid())));
grant select,delete on public.api_site_checkin_accounts to authenticated;

create or replace function public.admin_save_api_site_checkin_account(
 p_site_id uuid,p_username text,p_password text,p_account_label text default '默认账号'
) returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid; v_secret_id uuid; v_name text;
begin
 if auth.uid() is null or not exists(select 1 from public.site_admins where user_id=auth.uid()) then raise exception '仅管理员可操作'; end if;
 if length(trim(coalesce(p_username,'')))=0 or length(coalesce(p_password,''))=0 then raise exception '账号和密码不能为空'; end if;
 if length(p_password)>512 then raise exception '密码长度超出限制'; end if;
 select name into v_name from public.api_sites where id=p_site_id and status='published';
 if v_name is null then raise exception '站子不存在或未发布'; end if;
 select id into v_id from public.api_site_checkin_accounts where site_id=p_site_id and username=trim(p_username);
 v_secret_id:=vault.create_secret(p_password,'api-checkin-'||p_site_id::text||'-'||md5(trim(p_username))||'-'||extract(epoch from clock_timestamp())::bigint::text,'API site check-in credential');
 if v_id is null then
  insert into public.api_site_checkin_accounts(site_id,username,account_label,secret_id)
  values(p_site_id,trim(p_username),coalesce(nullif(trim(p_account_label),''),'默认账号'),v_secret_id) returning id into v_id;
 else
  update public.api_site_checkin_accounts set secret_id=v_secret_id,account_label=coalesce(nullif(trim(p_account_label),''),'默认账号'),updated_at=now() where id=v_id;
 end if;
 return v_id;
end $$;
revoke all on function public.admin_save_api_site_checkin_account(uuid,text,text,text) from public,anon;
grant execute on function public.admin_save_api_site_checkin_account(uuid,text,text,text) to authenticated;

create or replace function public.get_api_site_checkin_credentials()
returns table(account_id uuid,site_id uuid,site_name text,website_url text,username text,password text,checkin_path text,account_label text)
language sql security definer set search_path='' as $$
 select a.id,a.site_id,s.name,s.website_url,a.username,v.decrypted_secret,a.checkin_path,a.account_label
 from public.api_site_checkin_accounts a
 join public.api_sites s on s.id=a.site_id
 join vault.decrypted_secrets v on v.id=a.secret_id
 where a.enabled=true and auth.role()='service_role'
 order by s.name,a.account_label
$$;
revoke all on function public.get_api_site_checkin_credentials() from public,anon,authenticated;
grant execute on function public.get_api_site_checkin_credentials() to service_role;
