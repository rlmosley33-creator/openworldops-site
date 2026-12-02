-- Open World Ops: anonymous, cookie-free page-view counter.
-- Stores only: page path, referrer host, coarse device (mobile/desktop), UTM tags, time.
-- No visitor id, no cookie, no IP, no user agent. Browsers can only INSERT through log_page_view().
-- Run ONLY in the dedicated OWO Supabase project wspwdyyimjijxlygmcpk.

create table if not exists public.page_views (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  path text not null,
  referrer_host text,
  device text not null default 'desktop' check (device in ('mobile', 'desktop')),
  utm_source text,
  utm_medium text,
  utm_campaign text
);
create index if not exists page_views_created_idx on public.page_views (created_at desc);

alter table public.page_views enable row level security;
revoke all on table public.page_views from public, anon, authenticated;

create or replace function public.log_page_view(
  p_path text,
  p_referrer text default null,
  p_device text default 'desktop',
  p_utm_source text default null,
  p_utm_medium text default null,
  p_utm_campaign text default null
) returns void language plpgsql security definer set search_path = public as $$
declare
  v_path text := left(split_part(split_part(coalesce(p_path, ''), '?', 1), '#', 1), 200);
  v_host text;
begin
  if v_path !~ '^/[A-Za-z0-9._~/%-]*$' then return; end if;
  v_host := lower(substring(coalesce(p_referrer, '') from '^https?://([^/:?#]+)'));
  if v_host is not null then
    v_host := left(regexp_replace(v_host, '^www\.', ''), 100);
    if v_host in ('openworldops.com', 'openworldops-site.onrender.com') then v_host := null; end if;
  end if;
  insert into public.page_views (path, referrer_host, device, utm_source, utm_medium, utm_campaign)
  values (
    v_path,
    v_host,
    case when p_device = 'mobile' then 'mobile' else 'desktop' end,
    nullif(left(regexp_replace(coalesce(p_utm_source, ''), '[^A-Za-z0-9._ -]', '', 'g'), 40), ''),
    nullif(left(regexp_replace(coalesce(p_utm_medium, ''), '[^A-Za-z0-9._ -]', '', 'g'), 40), ''),
    nullif(left(regexp_replace(coalesce(p_utm_campaign, ''), '[^A-Za-z0-9._ -]', '', 'g'), 60), '')
  );
end; $$;
revoke all on function public.log_page_view(text, text, text, text, text, text) from public;
grant execute on function public.log_page_view(text, text, text, text, text, text) to anon, authenticated;

-- Admin summary (run through the Management API / SQL editor; not callable from browsers).
create or replace function public.traffic_summary(p_days int default 7)
returns jsonb language sql stable security definer set search_path = public as $$
  with tz as (select (now() at time zone 'America/Los_Angeles')::date as today)
  select jsonb_build_object(
    'views_today',     (select count(*) from page_views, tz where (created_at at time zone 'America/Los_Angeles')::date = tz.today),
    'views_yesterday', (select count(*) from page_views, tz where (created_at at time zone 'America/Los_Angeles')::date = tz.today - 1),
    'views_7d',        (select count(*) from page_views where created_at > now() - interval '7 days'),
    'views_30d',       (select count(*) from page_views where created_at > now() - interval '30 days'),
    'views_total',     (select count(*) from page_views),
    'top_pages',       coalesce((select jsonb_agg(t) from (select path, count(*) views from page_views where created_at > now() - make_interval(days => p_days) group by 1 order by 2 desc limit 10) t), '[]'::jsonb),
    'top_referrers',   coalesce((select jsonb_agg(t) from (select coalesce(referrer_host, '(direct / none)') referrer, count(*) views from page_views where created_at > now() - make_interval(days => p_days) group by 1 order by 2 desc limit 10) t), '[]'::jsonb),
    'devices',         coalesce((select jsonb_agg(t) from (select device, count(*) views from page_views where created_at > now() - make_interval(days => p_days) group by 1 order by 2 desc) t), '[]'::jsonb),
    'utm_sources',     coalesce((select jsonb_agg(t) from (select utm_source, count(*) views from page_views where utm_source is not null and created_at > now() - make_interval(days => p_days) group by 1 order by 2 desc limit 10) t), '[]'::jsonb),
    'by_day',          coalesce((select jsonb_agg(t order by day desc) from (select (created_at at time zone 'America/Los_Angeles')::date as day, count(*) views from page_views where created_at > now() - interval '14 days' group by 1) t), '[]'::jsonb)
  );
$$;
revoke all on function public.traffic_summary(int) from public, anon, authenticated;
