-- Dec 14 2026 (Rory, 9:58 AM PT):
--   * Cheat sheets: full-size downloads are free and unlimited for everyone, including signed-out visitors.
--   * Field guides: free accounts 5 downloads a week (unchanged from earlier today); paid unlimited.
--   * New free members get ONE random guide PDF emailed right after they confirm their email (the sign-up gift).
--     The gift (and the Monday email) never counts toward the 5.

-- 1. Download log: remember where each guide download came from.
alter table public.guide_downloads add column if not exists source text not null default 'site';

-- 2. Cheat sheets for everyone.
alter table public.cheat_sheet_downloads alter column user_id drop not null;

create or replace function public.request_cheat_sheet_download(p_user uuid, p_slug text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  c public.cheat_sheets%rowtype;
begin
  -- No account needed: anyone can download any full-size cheat sheet, as often as they like.
  select * into c from public.cheat_sheets where slug = p_slug and active;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'That cheat sheet isn''t available.');
  end if;
  insert into public.cheat_sheet_downloads (user_id, sheet_slug)
    values (case when exists (select 1 from auth.users u where u.id = p_user) then p_user end, p_slug);
  return jsonb_build_object('ok', true, 'storage_path', c.storage_path, 'title', c.title);
end; $function$;

-- 3. Sign-up gift: one row per new member, ever.
create table if not exists public.signup_guide_sends (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  guide_slug text not null references public.guides(slug),
  token uuid not null unique default gen_random_uuid(),
  status text not null default 'pending' check (status in ('pending','sent','failed')),
  provider_id text,
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  expires_at timestamptz not null default now() + interval '7 days',
  opened_at timestamptz
);
alter table public.signup_guide_sends enable row level security;
revoke all on table public.signup_guide_sends from public, anon, authenticated;

-- Called by the send-signup-guide edge function. p_user null = every pending/failed gift (retry sweep).
create or replace function public.plan_signup_guide_send(p_user uuid default null, p_dry boolean default false)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare m record; gslug text; out jsonb := '[]'::jsonb;
begin
  if not p_dry then
    for m in select mm.id from public.members mm
              where mm.membership <> 'unlimited'
                and (p_user is null or mm.id = p_user)
                and mm.created_at >= timestamptz '2026-12-14 10:00:00-08'   -- only members who joined after this feature
                and not exists (select 1 from public.signup_guide_sends s where s.user_id = mm.id)
    loop
      select g.slug into gslug from public.guides g where g.active order by random() limit 1;
      if gslug is not null then
        insert into public.signup_guide_sends (user_id, guide_slug) values (m.id, gslug) on conflict (user_id) do nothing;
      end if;
    end loop;
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('send_id', s.id, 'token', s.token, 'guide_slug', s.guide_slug, 'title', g.title,
           'email', mm.email, 'first_name', mm.first_name, 'unsubscribe_token', mm.unsubscribe_token, 'dry', p_dry)), '[]'::jsonb)
    into out
    from public.signup_guide_sends s join public.guides g on g.slug = s.guide_slug join public.members mm on mm.id = s.user_id
   where s.status <> 'sent' and (p_user is null or s.user_id = p_user);
  if p_dry then
    -- preview which new members would get a gift, without writing anything
    select out || coalesce(jsonb_agg(jsonb_build_object('user_id', mm.id, 'would_pick', 'random active guide', 'dry', true)), '[]'::jsonb)
      into out
      from public.members mm
     where mm.membership <> 'unlimited' and (p_user is null or mm.id = p_user)
       and mm.created_at >= timestamptz '2026-12-14 10:00:00-08'
       and not exists (select 1 from public.signup_guide_sends s where s.user_id = mm.id);
  end if;
  return jsonb_build_object('sends', out);
end; $function$;
revoke all on function public.plan_signup_guide_send(uuid, boolean) from public, anon, authenticated;
grant execute on function public.plan_signup_guide_send(uuid, boolean) to service_role;

create or replace function public.mark_signup_guide_send(p_id uuid, p_ok boolean, p_provider_id text default null, p_error text default null)
 returns void
 language sql
 security definer
 set search_path to 'public'
as $function$
  update public.signup_guide_sends
     set status = case when p_ok then 'sent' else 'failed' end,
         provider_id = coalesce(p_provider_id, provider_id),
         error = case when p_ok then null else left(p_error, 500) end,
         sent_at = case when p_ok then now() else sent_at end
   where id = p_id;
$function$;
revoke all on function public.mark_signup_guide_send(uuid, boolean, text, text) from public, anon, authenticated;
grant execute on function public.mark_signup_guide_send(uuid, boolean, text, text) to service_role;

-- After the member profile is created (email confirmed), ask send-signup-guide to email the gift. Never blocks sign-up.
create or replace function public.queue_signup_guide_email()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  begin
    if new.membership = 'free' then
      perform net.http_post(
        url := (select decrypted_secret from vault.decrypted_secrets where name = 'owo_project_url') || '/functions/v1/send-signup-guide',
        headers := jsonb_build_object('Content-Type', 'application/json',
                                      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'owo_cron_secret')),
        body := jsonb_build_object('user_id', new.id),
        timeout_milliseconds := 20000
      );
    end if;
  exception when others then
    raise warning 'queue_signup_guide_email: %', sqlerrm;
  end;
  return new;
end; $function$;
revoke all on function public.queue_signup_guide_email() from public, anon, authenticated;

drop trigger if exists owo_signup_guide_email on public.members;
create trigger owo_signup_guide_email after insert on public.members
  for each row execute function public.queue_signup_guide_email();

-- Retry sweep: any gift still pending/failed (e.g. email provider hiccup) is retried every 15 minutes.
select cron.schedule(
  'owo-signup-guide-email-retry',
  '*/15 * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'owo_project_url') || '/functions/v1/send-signup-guide?sweep=1',
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'owo_cron_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 20000
  )
  where exists (select 1 from public.signup_guide_sends s where s.status <> 'sent');
  $$
);

-- 4. Email links: also redeem sign-up gift links, and tag email downloads so they don't count toward the 5.
create or replace function public.redeem_weekly_pdf(p_token uuid)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare w public.weekly_sends%rowtype; d public.drop_sends%rowtype; sg public.signup_guide_sends%rowtype;
        g public.guides%rowtype; uid uuid; gslug text; exp timestamptz; src text;
begin
  select * into w from public.weekly_sends where token = p_token and status = 'sent';
  if found then uid := w.user_id; gslug := w.guide_slug; exp := w.expires_at; src := 'weekly_email';
  else
    select * into d from public.drop_sends where token = p_token and status = 'sent' and kind = 'direct';
    if found then uid := d.user_id; gslug := d.guide_slug; exp := d.expires_at; src := 'drop_email';
    else
      select * into sg from public.signup_guide_sends where token = p_token and status = 'sent';
      if not found then return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'That link isn''t valid.'); end if;
      uid := sg.user_id; gslug := sg.guide_slug; exp := sg.expires_at; src := 'signup_email';
    end if;
  end if;
  if exp < now() then
    return jsonb_build_object('ok', false, 'code', 'expired', 'message', 'That link has expired. Log in to see the guide, or become a member to download any guide.');
  end if;
  select * into g from public.guides where public.guides.slug = gslug;
  if src = 'weekly_email' then update public.weekly_sends set opened_at = coalesce(opened_at, now()) where id = w.id;
  elsif src = 'drop_email' then update public.drop_sends set opened_at = coalesce(opened_at, now()) where id = d.id;
  else update public.signup_guide_sends set opened_at = coalesce(opened_at, now()) where id = sg.id; end if;
  insert into public.guide_downloads (user_id, guide_slug, source) values (uid, g.slug, src);
  return jsonb_build_object('ok', true, 'storage_path', g.storage_path, 'title', g.title);
end; $function$;

-- 5. The 5-a-week count only looks at downloads made on the site.
create or replace function public.request_guide_download(p_user uuid, p_slug text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  m public.members%rowtype;
  g public.guides%rowtype;
  ws timestamptz := public.week_start_pt(now());
  used int;
  lim constant int := 5;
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
    perform pg_advisory_xact_lock(hashtext('owo_guide_dl:' || p_user::text));
    select count(*)::int into used from public.guide_downloads d
     where d.user_id = p_user and d.downloaded_at >= ws and d.source = 'site';
    if used >= lim then
      return jsonb_build_object('ok', false, 'code', 'limit',
        'message', 'You''ve used all 5 free guide downloads for this week. They reset Monday. Become a member for $4.99/mo to download any guide, any time.',
        'used', used, 'remaining', 0, 'limit', lim, 'membership', m.membership, 'resets_at', ws + interval '7 days');
    end if;
  end if;
  insert into public.guide_downloads (user_id, guide_slug, source) values (p_user, p_slug, 'site');
  if m.membership <> 'unlimited' then used := used + 1; end if;
  return jsonb_build_object('ok', true, 'storage_path', g.storage_path, 'title', g.title, 'membership', m.membership,
    'used', case when m.membership = 'unlimited' then null else used end,
    'remaining', case when m.membership = 'unlimited' then null else greatest(lim - used, 0) end,
    'limit', case when m.membership = 'unlimited' then null else lim end,
    'resets_at', case when m.membership = 'unlimited' then null else ws + interval '7 days' end);
end; $function$;

create or replace function public.get_download_status()
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  uid uuid := (select auth.uid());
  m public.members%rowtype;
  last_send public.weekly_sends%rowtype;
  ws timestamptz := public.week_start_pt(now());
  used int;
  lim constant int := 5;
begin
  if uid is null then
    return jsonb_build_object('ok', false, 'code', 'auth');
  end if;
  select * into m from public.members where id = uid;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'no_profile');
  end if;
  select * into last_send from public.weekly_sends where user_id = uid and status = 'sent' order by week_start desc limit 1;
  select count(*)::int into used from public.guide_downloads d
   where d.user_id = uid and d.downloaded_at >= ws and d.source = 'site';
  return jsonb_build_object(
    'ok', true,
    'first_name', m.first_name,
    'membership', m.membership,
    'can_download_sheets', true,
    'can_download_guides', m.membership = 'unlimited' or used < lim,
    'free_guide_limit', lim,
    'free_guides_used', case when m.membership = 'unlimited' then null else used end,
    'free_guides_remaining', case when m.membership = 'unlimited' then null else greatest(lim - used, 0) end,
    'free_guides_reset_at', ws + interval '7 days',
    'weekly_email', m.newsletter_opt_in and m.membership <> 'unlimited',
    'weekly_pick', m.weekly_pick,
    'next_weekly_at', public.next_weekly_send(now()),
    'last_weekly_slug', last_send.guide_slug,
    'cancel_at_period_end', m.cancel_at_period_end,
    'renews_or_ends_at', m.paid_until,
    'has_billing', m.stripe_customer_id is not null,
    'newsletter_opt_in', m.newsletter_opt_in
  );
end; $function$;
