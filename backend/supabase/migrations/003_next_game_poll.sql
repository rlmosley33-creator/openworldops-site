-- Open World Ops: members vote on which game is featured next on the channel.
-- GTA 6 stays the current mission. Results are public aggregates (counts only).
-- One vote per confirmed account (free or paid); a member may change their vote
-- while the poll is open. There is no vote-count threshold.
-- Run ONLY in the dedicated OWO Supabase project wspwdyyimjijxlygmcpk.

create table if not exists public.game_polls (
  id text primary key,
  question text not null,
  status text not null default 'open' check (status in ('open', 'closed')),
  created_at timestamptz not null default now()
);

create table if not exists public.game_poll_options (
  id text primary key,
  poll_id text not null references public.game_polls(id) on delete cascade,
  label text not null,
  subtitle text not null default '',
  sort_order int not null default 0,
  unique (poll_id, id)
);
create index if not exists game_poll_options_poll_idx on public.game_poll_options (poll_id, sort_order);

create table if not exists public.game_poll_votes (
  poll_id text not null references public.game_polls(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  option_id text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (poll_id, user_id),
  foreign key (poll_id, option_id) references public.game_poll_options (poll_id, id)
);
create index if not exists game_poll_votes_option_idx on public.game_poll_votes (poll_id, option_id);

-- RLS on, no direct grants: browsers only talk to the RPCs below.
alter table public.game_polls enable row level security;
alter table public.game_poll_options enable row level security;
alter table public.game_poll_votes enable row level security;
revoke all on table public.game_polls from public, anon, authenticated;
revoke all on table public.game_poll_options from public, anon, authenticated;
revoke all on table public.game_poll_votes from public, anon, authenticated;

insert into public.game_polls (id, question, status)
values ('next-featured-game', 'Which game should Open World Ops feature next?', 'open')
on conflict (id) do update set question = excluded.question;

insert into public.game_poll_options (id, poll_id, label, subtitle, sort_order) values
  ('rdr2',         'next-featured-game', 'Red Dead Redemption 2',        'New Hanover · The Heartlands', 1),
  ('gtav',         'next-featured-game', 'Grand Theft Auto V',           'Los Santos · San Andreas',     2),
  ('cyberpunk',    'next-featured-game', 'Cyberpunk 2077',               'Night City',                   3),
  ('spiderman2',   'next-featured-game', 'Marvel''s Spider-Man 2',       'New York',                     4),
  ('ghostsushima', 'next-featured-game', 'Ghost of Tsushima',            'Izuhara · Tsushima',           5),
  ('totk',         'next-featured-game', 'Zelda: Tears of the Kingdom',  'Hyrule · The Depths',          6)
on conflict (id) do update
  set poll_id = excluded.poll_id,
      label = excluded.label,
      subtitle = excluded.subtitle,
      sort_order = excluded.sort_order;

-- Public results (counts only; never user ids). my_vote is set only for the caller.
create or replace function public.get_next_game_poll(p_poll_id text default 'next-featured-game')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := (select auth.uid());
  p public.game_polls%rowtype;
  my_vote text;
  total int;
  options jsonb;
begin
  select * into p from public.game_polls where id = p_poll_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found');
  end if;
  select count(*)::int into total from public.game_poll_votes where poll_id = p.id;
  select v.option_id into my_vote from public.game_poll_votes v
    where v.poll_id = p.id and uid is not null and v.user_id = uid;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id,
           'label', x.label,
           'subtitle', x.subtitle,
           'sort_order', x.sort_order,
           'votes', x.votes
         ) order by x.sort_order), '[]'::jsonb)
    into options
    from (
      select o.id, o.label, o.subtitle, o.sort_order, count(v.user_id)::int as votes
      from public.game_poll_options o
      left join public.game_poll_votes v
        on v.poll_id = o.poll_id and v.option_id = o.id
      where o.poll_id = p.id
      group by o.id, o.label, o.subtitle, o.sort_order
    ) x;
  return jsonb_build_object(
    'ok', true,
    'id', p.id,
    'question', p.question,
    'status', p.status,
    'total_votes', total,
    'my_vote', my_vote,
    'options', options
  );
end; $$;
revoke all on function public.get_next_game_poll(text) from public;
grant execute on function public.get_next_game_poll(text) to anon, authenticated;

-- One vote per confirmed account. Upsert so a member can change their vote while open.
create or replace function public.cast_next_game_vote(p_option_id text, p_poll_id text default 'next-featured-game')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := (select auth.uid());
  p public.game_polls%rowtype;
begin
  if uid is null then
    return jsonb_build_object('ok', false, 'code', 'auth', 'message', 'Sign in with a free account to vote.');
  end if;
  if not exists (select 1 from public.members where id = uid) then
    return jsonb_build_object('ok', false, 'code', 'no_profile', 'message', 'Please confirm your email first, then try again.');
  end if;
  select * into p from public.game_polls where id = p_poll_id;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'not_found', 'message', 'That poll isn''t available.');
  end if;
  if p.status is distinct from 'open' then
    return jsonb_build_object('ok', false, 'code', 'closed', 'message', 'This poll is closed.');
  end if;
  if not exists (select 1 from public.game_poll_options where id = p_option_id and poll_id = p.id) then
    return jsonb_build_object('ok', false, 'code', 'bad_option', 'message', 'That isn''t a valid choice.');
  end if;
  insert into public.game_poll_votes (poll_id, user_id, option_id)
  values (p.id, uid, p_option_id)
  on conflict (poll_id, user_id) do update
    set option_id = excluded.option_id, updated_at = now();
  return public.get_next_game_poll(p.id);
end; $$;
revoke all on function public.cast_next_game_vote(text, text) from public, anon;
grant execute on function public.cast_next_game_vote(text, text) to authenticated;
