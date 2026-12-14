-- Dec 14 2026: free accounts can download up to 5 field guide PDFs per week on the site (resets Monday 00:00 PT).
-- Paid members (membership = 'unlimited') stay unlimited. Guides already sent/opened via the weekly email this week
-- do not count against the 5.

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
     where d.user_id = p_user and d.downloaded_at >= ws
       and not exists (select 1 from public.weekly_sends w
                        where w.user_id = p_user and w.guide_slug = d.guide_slug
                          and w.opened_at is not null and w.opened_at = d.downloaded_at);
    if used >= lim then
      return jsonb_build_object('ok', false, 'code', 'limit',
        'message', 'You''ve used all 5 free guide downloads for this week. They reset Monday. Become a member for $4.99/mo to download any guide, any time.',
        'used', used, 'remaining', 0, 'limit', lim, 'membership', m.membership, 'resets_at', ws + interval '7 days');
    end if;
  end if;
  insert into public.guide_downloads (user_id, guide_slug) values (p_user, p_slug);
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
   where d.user_id = uid and d.downloaded_at >= ws
     and not exists (select 1 from public.weekly_sends w
                      where w.user_id = uid and w.guide_slug = d.guide_slug
                        and w.opened_at is not null and w.opened_at = d.downloaded_at);
  return jsonb_build_object(
    'ok', true,
    'first_name', m.first_name,
    'membership', m.membership,
    'can_download_sheets', true,                                  -- any confirmed free account
    'can_download_guides', m.membership = 'unlimited' or used < lim, -- paid: unlimited; free: up to 5 a week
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
