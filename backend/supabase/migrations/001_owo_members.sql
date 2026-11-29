-- Open World Ops website members. Run ONLY in the dedicated OWO Supabase project
-- (never in btc-website-signups or before-they-crash-nclex).
-- ACCESS MODEL (Rory, Nov 29 2026)
--   * Cheat sheets: previews are public on the site; the FULL-SIZE file needs a free (email-confirmed) account.
--   * In-depth field guide PDFs: PAID members only on the site (membership = 'unlimited', $4.99/mo via Stripe,
--     set only by the stripe-webhook edge function), as many downloads as they like.
--   * FREE members get ONE field guide PDF by EMAIL each week (Monday ~8 AM Pacific): their pick, else the newest
--     guide they haven't been sent. Sent by the send-weekly-pdf edge function (Resend), one-click unsubscribe.


-- 1. Member profiles (one row per confirmed Auth user). Passwords live only in Supabase Auth.
create table if not exists public.members (
  id uuid primary key references auth.users(id) on delete cascade,
  first_name text not null default '',
  last_name text not null default '',
  email text not null,
  newsletter_opt_in boolean not null default true,   -- also the consent for the free weekly guide email
  weekly_pick text,                                  -- guide slug the member picked for their next free weekly email
  unsubscribe_token uuid not null default gen_random_uuid(),
  opted_in_at timestamptz,
  terms_accepted_at timestamptz,
  terms_version text,
  membership text not null default 'free' check (membership in ('free','unlimited')),
  stripe_customer_id text unique,
  stripe_subscription_id text,
  stripe_subscription_status text,
  cancel_at_period_end boolean not null default false,
  paid_until timestamptz,
  billing_flag text check (billing_flag is null or billing_flag in ('refunded','disputed')),
  stripe_last_event_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.members enable row level security;
revoke all on table public.members from public, anon, authenticated;
grant select on table public.members to authenticated;
drop policy if exists members_select_own on public.members;
create policy members_select_own on public.members for select to authenticated
  using ((select auth.uid()) = id);
-- Browsers can read their own row but never write it (membership can't be self-upgraded).
-- Profile edits a member may make (newsletter toggle) go through set_newsletter_opt_in().

-- 2. Guide catalog (seeded by tools/add_member_guides.py). storage_path is in the private bucket.
create table if not exists public.guides (
  slug text primary key,
  title text not null,
  storage_path text not null,
  sort_order int not null default 0,
  active boolean not null default true,
  added_at timestamptz not null default now(),
  announced_at timestamptz                        -- set once the "new PDF just dropped" emails for this guide finished
);
alter table public.guides enable row level security;
revoke all on table public.guides from public, anon, authenticated;

-- 3. Download log (analytics only; there is no download limit any more).
create table if not exists public.guide_downloads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  guide_slug text not null references public.guides(slug),
  downloaded_at timestamptz not null default now()
);
create index if not exists guide_downloads_user_time_idx on public.guide_downloads (user_id, downloaded_at desc);
alter table public.guide_downloads enable row level security;
revoke all on table public.guide_downloads from public, anon, authenticated;

-- 4. Stripe webhook idempotency.
create table if not exists public.stripe_events (
  id text primary key,
  type text not null,
  received_at timestamptz not null default now()
);
alter table public.stripe_events enable row level security;
revoke all on table public.stripe_events from public, anon, authenticated;

-- 4b. Cheat sheet catalog (seeded by tools/add_cheatsheet.py -> seed_cheat_sheets.sql). Full-size JPGs live in the
--     PRIVATE bucket "cheat-sheets-full"; the site only ever ships small public previews.
create table if not exists public.cheat_sheets (
  slug text primary key,
  title text not null,
  storage_path text not null,
  sort_order int not null default 0,
  active boolean not null default true,
  added_at timestamptz not null default now()
);
alter table public.cheat_sheets enable row level security;
revoke all on table public.cheat_sheets from public, anon, authenticated;

create table if not exists public.cheat_sheet_downloads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  sheet_slug text not null references public.cheat_sheets(slug),
  downloaded_at timestamptz not null default now()
);
create index if not exists cheat_sheet_downloads_user_idx on public.cheat_sheet_downloads (user_id, downloaded_at desc);
alter table public.cheat_sheet_downloads enable row level security;
revoke all on table public.cheat_sheet_downloads from public, anon, authenticated;

-- 4c. Weekly free guide emails: one row per member per week (idempotent: unique (user_id, week_start)).
create table if not exists public.weekly_sends (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  week_start timestamptz not null,
  guide_slug text not null references public.guides(slug),
  token uuid not null unique default gen_random_uuid(),   -- the secret in the email link
  status text not null default 'pending' check (status in ('pending','sent','failed')),
  provider_id text,
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  expires_at timestamptz not null,
  opened_at timestamptz,
  unique (user_id, week_start)
);
alter table public.weekly_sends enable row level security;
revoke all on table public.weekly_sends from public, anon, authenticated;

-- 4d. "New PDF just dropped" emails: one row per guide per member (unique), so a guide is never announced twice to anyone.
--     kind 'direct' (paid members): link straight to the PDF. kind 'notice' (free members): heads-up + "make it my weekly pick".
create table if not exists public.drop_sends (
  id uuid primary key default gen_random_uuid(),
  guide_slug text not null references public.guides(slug) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('direct','notice')),
  token uuid not null unique default gen_random_uuid(),   -- the secret in a 'direct' link
  status text not null default 'pending' check (status in ('pending','sent','failed')),
  provider_id text,
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  expires_at timestamptz not null,
  opened_at timestamptz,
  unique (guide_slug, user_id)
);
alter table public.drop_sends enable row level security;
revoke all on table public.drop_sends from public, anon, authenticated;

-- Week starts Monday 00:00 Pacific.
create or replace function public.week_start_pt(ts timestamptz default now())
returns timestamptz language sql stable set search_path = public as $$
  select date_trunc('week', timezone('America/Los_Angeles', ts)) at time zone 'America/Los_Angeles';
$$;

-- Next Monday 08:00 Pacific (when the next free weekly email goes out).
create or replace function public.next_weekly_send(ts timestamptz default now())
returns timestamptz language sql stable set search_path = public as $$
  select (case when timezone('America/Los_Angeles', ts) >= date_trunc('week', timezone('America/Los_Angeles', ts)) + interval '8 hours'
               then date_trunc('week', timezone('America/Los_Angeles', ts)) + interval '7 days 8 hours'
               else date_trunc('week', timezone('America/Los_Angeles', ts)) + interval '8 hours' end)
         at time zone 'America/Los_Angeles';
$$;

-- Newest guide first = highest clip number in the slug (t53-... before t52-...).
create or replace function public.guide_num(p_slug text) returns int language sql immutable as $$
  select coalesce(nullif(substring(p_slug from '^t(\d+)'), '')::int, 0);
$$;

-- Status for the signed-in member (browser calls this with their JWT).
create or replace function public.get_download_status()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := (select auth.uid());
  m public.members%rowtype;
  last_send public.weekly_sends%rowtype;
begin
  if uid is null then
    return jsonb_build_object('ok', false, 'code', 'auth');
  end if;
  select * into m from public.members where id = uid;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_profile');
  end if;
  select * into last_send from public.weekly_sends where user_id = uid and status = 'sent' order by week_start desc limit 1;
  return jsonb_build_object(
    'ok', true,
    'first_name', m.first_name,
    'membership', m.membership,
    'can_download_sheets', true,                                  -- any confirmed free account
    'can_download_guides', m.membership = 'unlimited',            -- PDFs on the site are for paid members
    'weekly_email', m.newsletter_opt_in and m.membership <> 'unlimited',
    'weekly_pick', m.weekly_pick,
    'next_weekly_at', public.next_weekly_send(now()),
    'last_weekly_slug', last_send.guide_slug,
    'cancel_at_period_end', m.cancel_at_period_end,
    'renews_or_ends_at', m.paid_until,
    'has_billing', m.stripe_customer_id is not null,
    'newsletter_opt_in', m.newsletter_opt_in
  );
end; $$;
revoke all on function public.get_download_status() from public, anon;
grant execute on function public.get_download_status() to authenticated;

-- Called ONLY by the get-guide-url edge function (service role) after it verifies the JWT. Paid members only.
create or replace function public.request_guide_download(p_user uuid, p_slug text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  m public.members%rowtype;
  g public.guides%rowtype;
begin
  select * into m from public.members where id = p_user;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_profile', 'message', 'Your account isn''t ready yet. Log out and back in.');
  end if;
  select * into g from public.guides where slug = p_slug and active;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'That guide isn''t available.');
  end if;
  if m.membership <> 'unlimited' then
    return jsonb_build_object('ok', false, 'code', 'members_only',
      'message', 'Field guide PDFs on the site are for members. Free accounts get one guide by email every week.');
  end if;
  insert into public.guide_downloads (user_id, guide_slug) values (p_user, p_slug);
  return jsonb_build_object('ok', true, 'storage_path', g.storage_path, 'title', g.title, 'membership', m.membership);
end; $$;
revoke all on function public.request_guide_download(uuid, text) from public, anon, authenticated;
grant execute on function public.request_guide_download(uuid, text) to service_role;

-- Full-size cheat sheet: any confirmed account (a members row exists only after email confirmation).
create or replace function public.request_cheat_sheet_download(p_user uuid, p_slug text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  c public.cheat_sheets%rowtype;
begin
  if not exists (select 1 from public.members where id = p_user) then
    return jsonb_build_object('ok', false, 'code', 'no_profile', 'message', 'Please confirm your email first, then log in.');
  end if;
  select * into c from public.cheat_sheets where slug = p_slug and active;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'That cheat sheet isn''t available.');
  end if;
  insert into public.cheat_sheet_downloads (user_id, sheet_slug) values (p_user, p_slug);
  return jsonb_build_object('ok', true, 'storage_path', c.storage_path, 'title', c.title);
end; $$;
revoke all on function public.request_cheat_sheet_download(uuid, text) from public, anon, authenticated;
grant execute on function public.request_cheat_sheet_download(uuid, text) to service_role;

-- A free member picks which guide comes in their next weekly email (null = back to "newest I haven't had").
create or replace function public.set_weekly_pick(p_slug text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then return jsonb_build_object('ok', false, 'code', 'auth'); end if;
  if p_slug is not null and not exists (select 1 from public.guides where slug = p_slug and active) then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'That guide isn''t available.');
  end if;
  update public.members set weekly_pick = p_slug where id = uid;
  if not found then return jsonb_build_object('ok', false, 'code', 'no_profile'); end if;
  return jsonb_build_object('ok', true, 'weekly_pick', p_slug);
end; $$;
revoke all on function public.set_weekly_pick(text) from public, anon;
grant execute on function public.set_weekly_pick(text) to authenticated;

-- Which guide a member gets next: their pick (if they haven't been sent it), else the newest guide they haven't been sent.
create or replace function public.choose_weekly_guide(p_user uuid)
returns text language plpgsql stable security definer set search_path = public as $$
declare pick text; chosen text;
begin
  select weekly_pick into pick from public.members where id = p_user;
  if pick is not null and exists (select 1 from public.guides g where g.slug = pick and g.active)
     and not exists (select 1 from public.weekly_sends w where w.user_id = p_user and w.guide_slug = pick) then
    return pick;
  end if;
  select g.slug into chosen from public.guides g
   where g.active and not exists (select 1 from public.weekly_sends w where w.user_id = p_user and w.guide_slug = g.slug)
   order by public.guide_num(g.slug) desc, g.added_at desc limit 1;
  return chosen;   -- null when they've been sent everything
end; $$;
revoke all on function public.choose_weekly_guide(uuid) from public, anon, authenticated;

-- The weekly job (send-weekly-pdf edge function, service role). p_dry = true only previews, writes nothing.
-- Eligible: free members (not paid) who have email consent, one row per week. Failed/pending sends from this week are retried.
create or replace function public.plan_weekly_sends(p_dry boolean default false, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  ws timestamptz := public.week_start_pt(p_now);
  m record; slug text; out jsonb := '[]'::jsonb; skipped int := 0; r record;
begin
  for m in select * from public.members
            where membership <> 'unlimited' and newsletter_opt_in
              and not exists (select 1 from public.weekly_sends w where w.user_id = members.id and w.week_start = ws)
  loop
    slug := public.choose_weekly_guide(m.id);
    if slug is null then skipped := skipped + 1; continue; end if;
    if p_dry then
      out := out || jsonb_build_object('user_id', m.id, 'email', m.email, 'guide_slug', slug, 'dry', true);
    else
      insert into public.weekly_sends (user_id, week_start, guide_slug, expires_at) values (m.id, ws, slug, p_now + interval '7 days');
      if m.weekly_pick = slug then update public.members set weekly_pick = null where id = m.id; end if;
    end if;
  end loop;
  if not p_dry then
    for r in select w.id, w.token, w.guide_slug, g.title, m2.email, m2.first_name, m2.unsubscribe_token
               from public.weekly_sends w join public.guides g on g.slug = w.guide_slug join public.members m2 on m2.id = w.user_id
              where w.week_start = ws and w.status <> 'sent' and m2.newsletter_opt_in and m2.membership <> 'unlimited'
    loop
      out := out || jsonb_build_object('send_id', r.id, 'token', r.token, 'guide_slug', r.guide_slug, 'title', r.title,
                                       'email', r.email, 'first_name', r.first_name, 'unsubscribe_token', r.unsubscribe_token);
    end loop;
  end if;
  return jsonb_build_object('week_start', ws, 'sends', out, 'skipped_no_guide_left', skipped);
end; $$;
revoke all on function public.plan_weekly_sends(boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.plan_weekly_sends(boolean, timestamptz) to service_role;

create or replace function public.mark_weekly_send(p_id uuid, p_ok boolean, p_provider_id text default null, p_error text default null)
returns void language sql security definer set search_path = public as $$
  update public.weekly_sends set status = case when p_ok then 'sent' else 'failed' end,
    provider_id = p_provider_id, error = left(p_error, 500), sent_at = case when p_ok then now() else sent_at end
  where id = p_id;
$$;
revoke all on function public.mark_weekly_send(uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function public.mark_weekly_send(uuid, boolean, text, text) to service_role;

-- The link in the email -> a short-lived signed URL (made by redeem-weekly-pdf). Valid 7 days after the send.
create or replace function public.redeem_weekly_pdf(p_token uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare w public.weekly_sends%rowtype; d public.drop_sends%rowtype; g public.guides%rowtype; uid uuid; gslug text; exp timestamptz;
begin
  select * into w from public.weekly_sends where token = p_token and status = 'sent';
  if found then uid := w.user_id; gslug := w.guide_slug; exp := w.expires_at;
  else
    select * into d from public.drop_sends where token = p_token and status = 'sent' and kind = 'direct';
    if not found then return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'That link isn''t valid.'); end if;
    uid := d.user_id; gslug := d.guide_slug; exp := d.expires_at;
  end if;
  if exp < now() then
    return jsonb_build_object('ok', false, 'code', 'expired', 'message', 'That link has expired. Log in to see the guide, or become a member to download any guide.');
  end if;
  select * into g from public.guides where public.guides.slug = gslug;
  if w.id is not null then update public.weekly_sends set opened_at = coalesce(opened_at, now()) where id = w.id;
  else update public.drop_sends set opened_at = coalesce(opened_at, now()) where id = d.id; end if;
  insert into public.guide_downloads (user_id, guide_slug) values (uid, g.slug);
  return jsonb_build_object('ok', true, 'storage_path', g.storage_path, 'title', g.title);
end; $$;
revoke all on function public.redeem_weekly_pdf(uuid) from public, anon, authenticated;
grant execute on function public.redeem_weekly_pdf(uuid) to service_role;

-- "New PDF just dropped": plan the emails for ONE guide (send-drop-email edge function, service role). Eligible: members with
-- email consent. Paid -> 'direct' link; free -> 'notice'. Already-sent rows are skipped (never twice); failed/pending are retried.
create or replace function public.plan_drop_sends(p_slug text, p_dry boolean default false, p_now timestamptz default now())
returns jsonb language plpgsql security definer set search_path = public as $$
declare g public.guides%rowtype; m record; out jsonb := '[]'::jsonb; r record; k text;
begin
  select * into g from public.guides where slug = p_slug and active;
  if not found then return jsonb_build_object('ok', false, 'code', 'not_found'); end if;
  for m in select * from public.members where newsletter_opt_in
            and not exists (select 1 from public.drop_sends d where d.guide_slug = p_slug and d.user_id = members.id)
  loop
    k := case when m.membership = 'unlimited' then 'direct' else 'notice' end;
    if p_dry then out := out || jsonb_build_object('email', m.email, 'kind', k, 'dry', true);
    else insert into public.drop_sends (guide_slug, user_id, kind, expires_at) values (p_slug, m.id, k, p_now + interval '7 days'); end if;
  end loop;
  if not p_dry then
    for r in select d.id, d.kind, d.token, m2.email, m2.first_name, m2.unsubscribe_token
               from public.drop_sends d join public.members m2 on m2.id = d.user_id
              where d.guide_slug = p_slug and d.status <> 'sent' and m2.newsletter_opt_in
    loop
      out := out || jsonb_build_object('send_id', r.id, 'kind', r.kind, 'token', r.token, 'email', r.email,
                                       'first_name', r.first_name, 'unsubscribe_token', r.unsubscribe_token);
    end loop;
  end if;
  return jsonb_build_object('ok', true, 'slug', g.slug, 'title', g.title, 'sends', out, 'already_announced', g.announced_at is not null);
end; $$;
revoke all on function public.plan_drop_sends(text, boolean, timestamptz) from public, anon, authenticated;
grant execute on function public.plan_drop_sends(text, boolean, timestamptz) to service_role;

create or replace function public.mark_drop_send(p_id uuid, p_ok boolean, p_provider_id text default null, p_error text default null)
returns void language sql security definer set search_path = public as $$
  update public.drop_sends set status = case when p_ok then 'sent' else 'failed' end,
    provider_id = p_provider_id, error = left(p_error, 500), sent_at = case when p_ok then now() else sent_at end
  where id = p_id;
$$;
revoke all on function public.mark_drop_send(uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function public.mark_drop_send(uuid, boolean, text, text) to service_role;

create or replace function public.finish_drop(p_slug text)
returns void language sql security definer set search_path = public as $$
  update public.guides set announced_at = coalesce(announced_at, now()) where slug = p_slug
    and not exists (select 1 from public.drop_sends where guide_slug = p_slug and status <> 'sent');
$$;
revoke all on function public.finish_drop(text) from public, anon, authenticated;
grant execute on function public.finish_drop(text) to service_role;

-- One-click unsubscribe (link in every weekly email + List-Unsubscribe header).
create or replace function public.unsubscribe_by_token(p_token uuid)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  update public.members set newsletter_opt_in = false, opted_in_at = null where unsubscribe_token = p_token;
  return found;
end; $$;
revoke all on function public.unsubscribe_by_token(uuid) from public, anon, authenticated;
grant execute on function public.unsubscribe_by_token(uuid) to service_role;

create or replace function public.set_newsletter_opt_in(p_opt_in boolean)
returns void language sql security definer set search_path = public as $$
  update public.members set newsletter_opt_in = p_opt_in,
    opted_in_at = case when p_opt_in then coalesce(opted_in_at, now()) else null end
  where id = (select auth.uid());
$$;
revoke all on function public.set_newsletter_opt_in(boolean) from public, anon;
grant execute on function public.set_newsletter_opt_in(boolean) to authenticated;

-- Create the members row once the email is confirmed (or immediately if "Confirm email" is off,
-- because Supabase then sets email_confirmed_at at signup).
create or replace function public.handle_confirmed_owo_member()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  opt_in boolean;
  terms_at timestamptz;
begin
  if new.email_confirmed_at is null then return new; end if;
  if tg_op = 'UPDATE' and old.email_confirmed_at is not null then return new; end if;
  opt_in := lower(coalesce(meta->>'newsletter_opt_in', 'false')) in ('true','t','1','yes');
  begin terms_at := nullif(meta->>'terms_accepted_at','')::timestamptz;
  exception when others then terms_at := null; end;
  insert into public.members (id, first_name, last_name, email, newsletter_opt_in, opted_in_at, terms_accepted_at, terms_version)
  values (new.id,
          left(trim(coalesce(meta->>'first_name','')), 60),
          left(trim(coalesce(meta->>'last_name','')), 60),
          new.email, opt_in,
          case when opt_in then new.email_confirmed_at end,
          coalesce(terms_at, case when meta ? 'terms_version' then new.email_confirmed_at end),
          nullif(meta->>'terms_version',''))
  on conflict (id) do nothing;
  return new;
end; $$;
revoke all on function public.handle_confirmed_owo_member() from public, anon, authenticated;
drop trigger if exists on_auth_user_confirmed_owo on auth.users;
create trigger on_auth_user_confirmed_owo
  after insert or update of email_confirmed_at on auth.users
  for each row execute function public.handle_confirmed_owo_member();

-- 5. Private storage buckets (no public URL; signed URLs only, made by the edge functions).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('member-guides', 'member-guides', false, 52428800, array['application/pdf'])
on conflict (id) do update set public = false;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cheat-sheets-full', 'cheat-sheets-full', false, 10485760, array['image/jpeg'])
on conflict (id) do update set public = false;
-- No storage.objects policies for anon/authenticated: only the service role can read the bucket.
