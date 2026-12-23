-- Site-level ratings and public feedback threads.
create table if not exists public.api_site_ratings (
 id uuid primary key default gen_random_uuid(),
 site_id uuid not null references public.api_sites(id) on delete cascade,
 visitor_key_hash text not null,
 rating_10 smallint not null check (rating_10 between 1 and 10),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(site_id, visitor_key_hash)
);
create index if not exists api_site_ratings_site_idx on public.api_site_ratings(site_id);
alter table public.api_site_ratings enable row level security;
drop policy if exists "Public can read site rating scores" on public.api_site_ratings;
create policy "Public can read site rating scores" on public.api_site_ratings for select to anon, authenticated using (true);
revoke all on public.api_site_ratings from anon, authenticated;
grant select (id, site_id, rating_10, created_at, updated_at) on public.api_site_ratings to anon, authenticated;

create table if not exists public.api_site_feedback (
 id uuid primary key default gen_random_uuid(),
 site_id uuid not null references public.api_sites(id) on delete cascade,
 parent_id uuid references public.api_site_feedback(id) on delete cascade,
 visitor_key_hash text not null,
 nickname text not null,
 feedback_type text not null check (feedback_type in ('review','question','answer')),
 content text not null check (char_length(btrim(content)) between 1 and 2000),
 created_at timestamptz not null default now()
);
create index if not exists api_site_feedback_site_created_idx on public.api_site_feedback(site_id, created_at desc);
create index if not exists api_site_feedback_parent_idx on public.api_site_feedback(parent_id, created_at asc);
alter table public.api_site_feedback enable row level security;
drop policy if exists "Public can read published site feedback" on public.api_site_feedback;
create policy "Public can read published site feedback" on public.api_site_feedback for select to anon, authenticated using (
 exists (select 1 from public.api_sites s where s.id = site_id and s.status = 'published')
);
revoke all on public.api_site_feedback from anon, authenticated;
grant select (id, site_id, parent_id, nickname, feedback_type, content, created_at) on public.api_site_feedback to anon, authenticated;

create or replace function public.visitor_site_rate(p_token text, p_site_id uuid, p_rating_10 integer)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, extensions
as $$
declare v_hash text; v_nickname text;
begin
 if p_token is null or length(p_token) < 40 or length(p_token) > 200 then raise exception '访客身份无效，请刷新页面后重试'; end if;
 if p_rating_10 is null or p_rating_10 < 1 or p_rating_10 > 10 then raise exception '评分须为 1 至 10 分'; end if;
 v_hash := encode(extensions.digest(p_token, 'sha256'), 'hex');
 select nickname into v_nickname from public.site_mail_public_nicknames where visitor_key_hash = v_hash;
 if v_nickname is null then raise exception '请先设置游客昵称，再提交评分'; end if;
 if not exists(select 1 from public.api_sites where id=p_site_id and status='published') then raise exception '站点不存在或暂不可评价'; end if;
 insert into public.api_site_ratings(site_id,visitor_key_hash,rating_10)
 values(p_site_id,v_hash,p_rating_10)
 on conflict(site_id,visitor_key_hash) do update set rating_10=excluded.rating_10,updated_at=now();
 return jsonb_build_object('ok',true);
end $$;

create or replace function public.visitor_site_feedback(p_token text, p_site_id uuid, p_feedback_type text, p_content text, p_parent_id uuid default null)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, extensions
as $$
declare v_hash text; v_nickname text; v_id uuid;
begin
 if p_token is null or length(p_token) < 40 or length(p_token) > 200 then raise exception '访客身份无效，请刷新页面后重试'; end if;
 if p_feedback_type not in ('review','question','answer') then raise exception '留言类型无效'; end if;
 if p_content is null or char_length(btrim(p_content)) < 1 or char_length(btrim(p_content)) > 2000 then raise exception '内容须为 1 至 2000 个字符'; end if;
 v_hash := encode(extensions.digest(p_token, 'sha256'), 'hex');
 select nickname into v_nickname from public.site_mail_public_nicknames where visitor_key_hash = v_hash;
 if v_nickname is null then raise exception '请先设置游客昵称，再发布内容'; end if;
 if not exists(select 1 from public.api_sites where id=p_site_id and status='published') then raise exception '站点不存在或暂不可留言'; end if;
 if p_feedback_type = 'answer' then
   if p_parent_id is null or not exists(select 1 from public.api_site_feedback f where f.id=p_parent_id and f.site_id=p_site_id and f.feedback_type in ('question','answer')) then raise exception '回复目标不存在或不属于该站点'; end if;
 elsif p_parent_id is not null then raise exception '提问或评价不能指定回复对象'; end if;
 insert into public.api_site_feedback(site_id,parent_id,visitor_key_hash,nickname,feedback_type,content)
 values(p_site_id,p_parent_id,v_hash,v_nickname,p_feedback_type,btrim(p_content))
 returning id into v_id;
 return jsonb_build_object('ok',true,'id',v_id);
end $$;

revoke all on function public.visitor_site_rate(text,uuid,integer) from public;
revoke all on function public.visitor_site_feedback(text,uuid,text,text,uuid) from public;
grant execute on function public.visitor_site_rate(text,uuid,integer) to anon, authenticated;
grant execute on function public.visitor_site_feedback(text,uuid,text,text,uuid) to anon, authenticated;

create or replace function public.sync_site_feedback_nickname()
returns trigger language plpgsql security definer set search_path = pg_catalog, public
as $$
begin
 if new.nickname is distinct from old.nickname then
   update public.api_site_feedback set nickname=new.nickname where visitor_key_hash=new.visitor_key_hash;
 end if;
 return new;
end $$;
revoke all on function public.sync_site_feedback_nickname() from public;
drop trigger if exists sync_site_feedback_nickname_after_update on public.site_mail_public_nicknames;
create trigger sync_site_feedback_nickname_after_update after update of nickname on public.site_mail_public_nicknames
for each row execute function public.sync_site_feedback_nickname();

create or replace view public.api_site_rating_summary with (security_invoker = true) as
select site_id, round(avg(rating_10)::numeric, 2) as average_10, count(*)::bigint as rating_count
from public.api_site_ratings group by site_id;
revoke all on public.api_site_rating_summary from public;
grant select on public.api_site_rating_summary to anon, authenticated;

-- First-time nickname registration writes a null old_nickname audit value.
alter table public.site_mail_nickname_audit alter column old_nickname drop not null;
