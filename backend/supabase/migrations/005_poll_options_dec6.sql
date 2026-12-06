-- Dec 6, 2026 (applied live): drop GTA V (GTA 6 is already covered), add Elden Ring,
-- Genshin Impact and two upcoming open-world games (Fable, Ananta). Existing votes kept.
insert into public.game_poll_options (id, poll_id, label, subtitle, sort_order) values
  ('rdr2','next-featured-game','Red Dead Redemption 2','New Hanover · The Heartlands',1),
  ('cyberpunk','next-featured-game','Cyberpunk 2077','Night City',2),
  ('eldenring','next-featured-game','Elden Ring','The Lands Between',3),
  ('genshin','next-featured-game','Genshin Impact','Teyvat',4),
  ('spiderman2','next-featured-game','Marvel''s Spider-Man 2','New York',5),
  ('ghostsushima','next-featured-game','Ghost of Tsushima','Izuhara · Tsushima',6),
  ('totk','next-featured-game','Zelda: Tears of the Kingdom','Hyrule · The Depths',7),
  ('fable','next-featured-game','Fable','Albion · Coming Feb 23, 2027',8),
  ('ananta','next-featured-game','Ananta','Urban open world · Coming Jan 15, 2027',9)
on conflict (id) do update set label=excluded.label, subtitle=excluded.subtitle, sort_order=excluded.sort_order;
delete from public.game_poll_options where id = 'gtav'
  and not exists (select 1 from public.game_poll_votes where option_id = 'gtav');
