
create table if not exists public.api_site_checkin_configs (
  site_id uuid primary key references public.api_sites(id) on delete cascade,
  enabled boolean not null default false,
  request_url text not null,
  http_method text not null default 'GET' check (http_method in ('GET','POST')),
  request_headers jsonb not null default '{}'::jsonb check (jsonb_typeof(request_headers) = 'object'),
  request_body text,
  success_contains text,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

create table if not exists public.api_site_checkin_runs (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references public.api_sites(id) on delete cascade,
  status text not null check (status in ('success','unverified','failed','skipped')),
  http_status integer,
  response_excerpt text,
  duration_ms integer,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists api_site_checkin_runs_site_created_idx
  on public.api_site_checkin_runs(site_id, created_at desc);

alter table public.api_site_checkin_configs enable row level security;
alter table public.api_site_checkin_runs enable row level security;

drop policy if exists "Admins manage API site check-in configs" on public.api_site_checkin_configs;
create policy "Admins manage API site check-in configs"
  on public.api_site_checkin_configs
  for all to authenticated
  using (exists (select 1 from public.site_admins sa where sa.user_id = (select auth.uid())))
  with check (exists (select 1 from public.site_admins sa where sa.user_id = (select auth.uid())));

drop policy if exists "Admins read API site check-in runs" on public.api_site_checkin_runs;
create policy "Admins read API site check-in runs"
  on public.api_site_checkin_runs
  for select to authenticated
  using (exists (select 1 from public.site_admins sa where sa.user_id = (select auth.uid())));

grant select, insert, update, delete on public.api_site_checkin_configs to authenticated;
grant select on public.api_site_checkin_runs to authenticated;
