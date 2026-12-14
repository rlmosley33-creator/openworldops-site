import { PGlite } from "@electric-sql/pglite";
import fs from "fs";
const db = new PGlite();
const q = async (s, p) => (await db.query(s, p)).rows;
const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) process.exitCode = 1; };
const denied = async (sql) => { try { await q(sql); return false; } catch { return true; } };
await db.exec(fs.readFileSync(new URL("./supabase_stubs.sql", import.meta.url), "utf8"));
await db.exec(fs.readFileSync(new URL("../supabase/migrations/001_owo_members.sql", import.meta.url), "utf8"));
ok(true, "migration 001 applies");
await db.exec(fs.readFileSync(new URL("../supabase/seed_guides.sql", import.meta.url), "utf8"));
await db.exec(fs.readFileSync(new URL("../supabase/seed_cheat_sheets.sql", import.meta.url), "utf8"));
const nGuides = +(await q("select count(*)::int n from public.guides"))[0].n;
const nSheets = +(await q("select count(*)::int n from public.cheat_sheets"))[0].n;
ok(nGuides >= 50 && nSheets >= 38, `real seeds load (${nGuides} guides, ${nSheets} cheat sheets)`);
// use small deterministic guide set for the weekly logic
await db.exec("delete from public.guides");
await db.exec("insert into public.guides(slug,title,storage_path) values ('t10-a','A','a.pdf'),('t11-b','B','b.pdf'),('t12-c','C','c.pdf')");

const meta = { first_name: "Test", last_name: "Player", newsletter_opt_in: true, terms_version: "2026-11-29.2", terms_accepted_at: new Date().toISOString() };
const [u] = await q("insert into auth.users(email, raw_user_meta_data) values ('t@example.com',$1) returning id", [meta]);
ok((await q("select * from public.members")).length === 0, "no member row before email confirm");
await q("update auth.users set email_confirmed_at=now() where id=$1", [u.id]);
const [m] = await q("select * from public.members where id=$1", [u.id]);
ok(m && m.newsletter_opt_in && m.terms_version === "2026-11-29.2" && m.membership === "free" && m.unsubscribe_token, "member row on confirm (free, weekly-email consent, terms, unsubscribe token)");
const [u2] = await q("insert into auth.users(email, raw_user_meta_data, email_confirmed_at) values ('n@example.com',$1, now()) returning id", [{ ...meta, newsletter_opt_in: false }]);

// --- cheat sheets: any confirmed account
const sh = async (id, slug) => (await q("select public.request_cheat_sheet_download($1,$2) r", [id, slug]))[0].r;
let r = await sh(u.id, "t53-druthers-state-bank"); ok(r.ok && r.storage_path === "t53-druthers-state-bank.jpg", "free account can download a full-size cheat sheet");
r = await sh(u2.id, "t53-druthers-state-bank"); ok(r.ok, "free account without email consent can still download cheat sheets");
r = await sh(u.id, "nope"); ok(!r.ok && r.code === "not_found", "unknown cheat sheet rejected");
// Dec 14 2026: full-size cheat sheets are free and unlimited for everyone (migration 007)
await db.exec(`create schema if not exists vault; create table if not exists vault.decrypted_secrets(name text, decrypted_secret text);
  create schema if not exists net; create table if not exists net.calls(url text, body jsonb);
  create function net.http_post(url text, headers jsonb default '{}', body jsonb default '{}', timeout_milliseconds int default 5000) returns bigint language sql as $$ insert into net.calls values (url, body) returning 1::bigint $$;
  create schema if not exists cron; create table if not exists cron.jobs(name text, sched text, cmd text);
  create function cron.schedule(a text, b text, c text) returns bigint language sql as $$ insert into cron.jobs values (a,b,c) returning 1::bigint $$;`);
await db.exec(fs.readFileSync(new URL("../supabase/migrations/006_free_5_guide_downloads_per_week.sql", import.meta.url), "utf8"));
await db.exec(fs.readFileSync(new URL("../supabase/migrations/007_public_cheat_sheets_signup_gift.sql", import.meta.url), "utf8"));
ok(true, "migrations 006 + 007 apply");
r = await sh(null, "t53-druthers-state-bank"); ok(r.ok, "signed out (no user) can download a full-size cheat sheet");
r = await sh("00000000-0000-0000-0000-000000000000", "t53-druthers-state-bank"); ok(r.ok, "unknown user id -> still gets the sheet, logged anonymously");
for (let i = 0; i < 8; i++) r = await sh(null, "t53-druthers-state-bank");
ok(r.ok, "cheat sheets: unlimited repeat downloads");
ok((await q("select count(*)::int n from public.cheat_sheet_downloads where user_id is null"))[0].n === 10, "anonymous cheat sheet downloads logged without a user");
ok((await q("select count(*)::int n from public.cheat_sheet_downloads where user_id is not null"))[0].n === 2, "cheat sheet downloads logged");

// --- guide PDFs on the site: free = 5 a week, paid = unlimited
const dl = async (slug) => (await q("select public.request_guide_download($1,$2) r", [u.id, slug]))[0].r;
const [uNewGift] = await q("insert into auth.users(email, raw_user_meta_data, email_confirmed_at) values ('gift@example.com',$1, now()) returning id", [meta]);
const calls = await q("select body from net.calls");
ok(calls.length === 1 && calls[0].body.user_id === uNewGift.id, "sign-up gift: confirming email queues the gift email for the new member");
ok((await q("select public.plan_signup_guide_send($1,false) r", [uNewGift.id]))[0].r.sends.length === 1, "sign-up gift: new member gets one planned gift");
await q("delete from auth.users where id=$1", [uNewGift.id]);   // keep the weekly-email fixtures below unchanged
let gp = (await q("select public.plan_signup_guide_send($1,false) r", [u.id]))[0].r;
ok(gp.sends.length === 1 && gp.sends[0].token, "sign-up gift: one random guide planned with a link token");
const giftTok = gp.sends[0].token;
gp = (await q("select public.plan_signup_guide_send($1,false) r", [u.id]))[0].r;
ok(gp.sends.length === 1 && (await q("select count(*)::int n from public.signup_guide_sends where user_id=$1", [u.id]))[0].n === 1, "sign-up gift: never planned twice for the same member");
r = (await q("select public.redeem_weekly_pdf($1) r", [giftTok]))[0].r; ok(!r.ok, "sign-up gift link doesn't work before the email is marked sent");
await q("select public.mark_signup_guide_send($1,true,'re_gift',null)", [gp.sends[0].send_id]);
r = (await q("select public.redeem_weekly_pdf($1) r", [giftTok]))[0].r; ok(r.ok && r.storage_path, "sign-up gift link redeems to the PDF");
r = await dl("t10-a"); ok(r.ok && r.used === 1 && r.remaining === 4, "free member: site download 1 of 5 (the sign-up gift didn't count)");
for (const g of ["t11-b", "t12-c", "t10-a", "t11-b"]) r = await dl(g);
ok(r.ok && r.used === 5 && r.remaining === 0, "free member: 5 site downloads allowed this week");
r = await dl("t12-c"); ok(!r.ok && r.code === "limit" && r.resets_at, "free member: 6th download this week refused (limit)");
r = await dl("zzz"); ok(!r.ok && r.code === "not_found", "unknown guide rejected");
await db.exec(`update public.members set membership='unlimited' where id='${u.id}'`);
for (const s of ["t10-a", "t11-b", "t12-c", "t10-a", "t11-b"]) { r = await dl(s); if (!r.ok) break; }
ok(r.ok && (await q("select count(*)::int n from public.guide_downloads where user_id=$1 and source='site'", [u.id]))[0].n === 10, "paid member: unlimited PDF downloads (past the free 5)");
await db.exec(`update public.members set membership='free' where id='${u.id}'`);
r = await dl("t12-c"); ok(!r.ok && r.code === "limit", "after cancel (back to free): 5-a-week limit applies again");
await db.exec("delete from public.guide_downloads");

// --- weekly free email
ok(new Date((await q("select public.week_start_pt('2026-11-29 23:59:00-08'::timestamptz) a"))[0].a).toISOString() === "2026-11-23T08:00:00.000Z", "week boundary = Monday 00:00 PT");
const nx = async (t) => new Date((await q("select public.next_weekly_send($1::timestamptz) a", [t]))[0].a).toISOString();
ok(await nx("2026-11-29 12:00:00-08") === "2026-11-30T16:00:00.000Z", "next send from Sunday = Monday 08:00 PST");
ok(await nx("2026-11-30 07:00:00-08") === "2026-11-30T16:00:00.000Z" && await nx("2026-11-30 09:00:00-08") === "2026-12-07T16:00:00.000Z", "next send before/after Monday 8am");
const MON = "2026-11-30 08:05:00-08";
const dry = (await q("select public.plan_weekly_sends(true,$1::timestamptz) p", [MON]))[0].p;
ok(dry.sends.length === 1 && dry.sends[0].email === "t@example.com" && dry.sends[0].guide_slug === "t12-c", "dry run: only the opted-in free member; newest guide (t12) chosen; opted-out member skipped");
ok((await q("select count(*)::int n from public.weekly_sends"))[0].n === 0, "dry run writes nothing");
// the member picks an older guide
await db.exec(`set role authenticated; select set_config('request.jwt.sub','${u.id}',false)`);
r = (await q("select public.set_weekly_pick('t10-a') r"))[0].r; ok(r.ok && r.weekly_pick === "t10-a", "member can pick next week's guide");
ok((await q("select public.set_weekly_pick('zzz') r"))[0].r.code === "not_found", "picking an unknown guide is rejected");
await db.exec("reset role");
let p = (await q("select public.plan_weekly_sends(false,$1::timestamptz) p", [MON]))[0].p;
ok(p.sends.length === 1 && p.sends[0].guide_slug === "t10-a" && p.sends[0].token && p.sends[0].unsubscribe_token, "weekly job: the picked guide is planned with a token + unsubscribe token");
ok((await q("select weekly_pick from public.members where id=$1", [u.id]))[0].weekly_pick === null, "pick is consumed after planning");
// idempotency + retry
await q("select public.mark_weekly_send($1,false,null,'boom')", [p.sends[0].send_id]);
p = (await q("select public.plan_weekly_sends(false,$1::timestamptz) p", [MON]))[0].p;
ok(p.sends.length === 1 && (await q("select count(*)::int n from public.weekly_sends"))[0].n === 1, "re-run in the same week: failed send is retried, no duplicate row");
await q("select public.mark_weekly_send($1,true,'re_123',null)", [p.sends[0].send_id]);
p = (await q("select public.plan_weekly_sends(false,$1::timestamptz) p", [MON]))[0].p;
ok(p.sends.length === 0, "re-run after success: nothing is sent twice");
// next week: newest guide not yet sent
const MON2 = "2026-12-07 08:05:00-08";
p = (await q("select public.plan_weekly_sends(false,$1::timestamptz) p", [MON2]))[0].p;
ok(p.sends.length === 1 && p.sends[0].guide_slug === "t12-c", "next week: newest guide not yet sent (t12)");
await q("select public.mark_weekly_send($1,true,'re_124',null)", [p.sends[0].send_id]);
p = (await q("select public.plan_weekly_sends(false,$1::timestamptz) p", ["2026-12-14 08:05:00-08"]))[0].p;
ok(p.sends[0].guide_slug === "t11-b", "week 3: next newest unsent (t11)");
await q("select public.mark_weekly_send($1,true,'re_125',null)", [p.sends[0].send_id]);
p = (await q("select public.plan_weekly_sends(false,$1::timestamptz) p", ["2026-12-21 08:05:00-08"]))[0].p;
ok(p.sends.length === 0 && p.skipped_no_guide_left === 1, "all guides already sent: skipped, not repeated");
await db.exec(`insert into public.guides(slug,title,storage_path) values ('t13-d','D','d.pdf')`);
p = (await q("select public.plan_weekly_sends(false,$1::timestamptz) p", ["2026-12-21 08:06:00-08"]))[0].p;
ok(p.sends.length === 1 && p.sends[0].guide_slug === "t13-d", "a new guide added later goes out next");
await q("select public.mark_weekly_send($1,true,'re_126',null)", [p.sends[0].send_id]);
// paid members are not emailed
await db.exec(`update public.members set membership='unlimited' where id='${u.id}'`);
await db.exec(`insert into public.guides(slug,title,storage_path) values ('t14-e','E','e.pdf')`);
p = (await q("select public.plan_weekly_sends(true,$1::timestamptz) p", ["2026-12-28 08:05:00-08"]))[0].p;
ok(p.sends.length === 0, "paid members are not in the weekly free email");
await db.exec(`update public.members set membership='free' where id='${u.id}'`);
// redeem
const tok = (await q("select token, expires_at from public.weekly_sends where status='sent' order by week_start limit 1"))[0];
await db.exec("update public.weekly_sends set expires_at = now() + interval '7 days' where status='sent'");   // fixture sends are dated in the past; refresh so the link is still valid today
r = (await q("select public.redeem_weekly_pdf($1) r", [tok.token]))[0].r; ok(r.ok && r.storage_path === "a.pdf", "email link redeems to the guide's private path");
r = (await q("select public.redeem_weekly_pdf(gen_random_uuid()) r"))[0].r; ok(!r.ok && r.code === "not_found", "random token rejected");
await db.exec("update public.weekly_sends set expires_at = now() - interval '1 minute'");
r = (await q("select public.redeem_weekly_pdf($1) r", [tok.token]))[0].r; ok(!r.ok && r.code === "expired", "link expires after 7 days");
// unsubscribe
ok((await q("select public.unsubscribe_by_token($1) r", [m.unsubscribe_token]))[0].r === true && (await q("select newsletter_opt_in from public.members where id=$1", [u.id]))[0].newsletter_opt_in === false, "one-click unsubscribe turns the weekly email off");
p = (await q("select public.plan_weekly_sends(true,$1::timestamptz) p", ["2027-01-04 08:05:00-08"]))[0].p;
ok(p.sends.length === 0, "unsubscribed member is not emailed");
ok((await q("select public.unsubscribe_by_token(gen_random_uuid()) r"))[0].r === false, "unknown unsubscribe token changes nothing");

// --- RLS / grants as authenticated
await db.exec(`update public.members set newsletter_opt_in=true where id='${u.id}'`);
await db.exec(`grant usage on schema storage to authenticated`);
await db.exec(`set role authenticated; select set_config('request.jwt.sub','${u.id}',false)`);
const st = (await q("select public.get_download_status() s"))[0].s;
ok(st.ok && st.membership === "free" && st.can_download_sheets === true && st.free_guide_limit === 5 && st.weekly_email === true && st.next_weekly_at, "get_download_status: free member (sheets yes, site PDFs no, weekly email on)");
ok((await q("select id from public.members")).length === 1, "RLS: member sees only own row");
ok(await denied(`update public.members set membership='unlimited'`), "member cannot self-upgrade");
ok(await denied(`update public.members set unsubscribe_token=gen_random_uuid()`), "member cannot edit own token");
for (const f of [`request_guide_download('${u.id}','t10-a')`, `request_cheat_sheet_download('${u.id}','t53-druthers-state-bank')`, `plan_weekly_sends(true)`, `redeem_weekly_pdf(gen_random_uuid())`, `unsubscribe_by_token(gen_random_uuid())`, `mark_weekly_send(gen_random_uuid(),true)`])
  ok(await denied(`select public.${f}`), `browser cannot call ${f.split("(")[0]}`);
for (const t of ["guides", "cheat_sheets", "weekly_sends", "cheat_sheet_downloads"]) ok(await denied(`select * from public.${t}`), `browser cannot read ${t}`);
await db.exec(`reset role; set role anon; select set_config('request.jwt.sub','',false)`);
ok(await denied(`select public.get_download_status()`), "anon cannot call status");
ok(await denied(`select public.set_weekly_pick('t10-a')`), "anon cannot set weekly pick");
await db.exec("reset role");
ok((await q("select public from storage.buckets where id='member-guides'"))[0].public === false, "member-guides bucket is private");
ok((await q("select public from storage.buckets where id='cheat-sheets-full'"))[0].public === false, "cheat-sheets-full bucket is private");

// --- "new PDF just dropped" emails
await db.exec("delete from public.weekly_sends");
await db.exec(`update public.members set newsletter_opt_in=true, membership='free' where id='${u.id}'`);
const [u3] = await q("insert into auth.users(email, raw_user_meta_data, email_confirmed_at) values ('paid@example.com',$1, now()) returning id", [{ ...meta, newsletter_opt_in: true }]);
await db.exec(`update public.members set membership='unlimited' where id='${u3.id}'`);
const [u4] = await q("insert into auth.users(email, raw_user_meta_data, email_confirmed_at) values ('optout@example.com',$1, now()) returning id", [{ ...meta, newsletter_opt_in: false }]);
await db.exec(`update public.members set membership='unlimited' where id='${u4.id}'`);
await db.exec("insert into public.guides(slug,title,storage_path) values ('t60-new','NEW','new.pdf')");
let d = (await q("select public.plan_drop_sends('t60-new', true) p"))[0].p;
const kinds = Object.fromEntries(d.sends.map((x) => [x.email, x.kind]));
ok(kinds["paid@example.com"] === "direct" && kinds["t@example.com"] === "notice" && !kinds["optout@example.com"] && !kinds["n@example.com"], "drop: paid -> direct link, free -> notice, members without email consent skipped");
ok((await q("select count(*)::int n from public.drop_sends"))[0].n === 0, "drop dry run writes nothing");
d = (await q("select public.plan_drop_sends('t60-new', false) p"))[0].p;
ok(d.sends.length === 2 && d.sends.every((x) => x.token && x.unsubscribe_token), "drop: planned for 2 members with tokens + unsubscribe tokens");
await q("select public.mark_drop_send($1,true,'re_1',null)", [d.sends[0].send_id]);
await q("select public.mark_drop_send($1,false,null,'boom')", [d.sends[1].send_id]);
d = (await q("select public.plan_drop_sends('t60-new', false) p"))[0].p;
ok(d.sends.length === 1 && (await q("select count(*)::int n from public.drop_sends"))[0].n === 2, "drop: re-run retries only the failed send, no duplicate rows");
await q("select public.mark_drop_send($1,true,'re_2',null)", [d.sends[0].send_id]);
d = (await q("select public.plan_drop_sends('t60-new', false) p"))[0].p;
ok(d.sends.length === 0, "drop: never sent twice for the same PDF");
await q("select public.finish_drop('t60-new')");
ok((await q("select announced_at from public.guides where slug='t60-new'"))[0].announced_at !== null, "drop: guide marked announced");
const direct = (await q("select token from public.drop_sends where kind='direct'"))[0].token;
const notice = (await q("select token from public.drop_sends where kind='notice'"))[0].token;
r = (await q("select public.redeem_weekly_pdf($1) r", [direct]))[0].r; ok(r.ok && r.storage_path === "new.pdf", "drop: paid member's link redeems straight to the PDF");
r = (await q("select public.redeem_weekly_pdf($1) r", [notice]))[0].r; ok(!r.ok, "drop: a free member's notice carries no PDF access");
d = (await q("select public.plan_drop_sends('nope', true) p"))[0].p; ok(d.ok === false, "drop: unknown guide rejected");
await db.exec(`update public.members set newsletter_opt_in=false where id='${u3.id}'`);
await db.exec("insert into public.guides(slug,title,storage_path) values ('t61-newer','NEWER','newer.pdf')");
d = (await q("select public.plan_drop_sends('t61-newer', true) p"))[0].p;
ok(!d.sends.some((x) => x.email === "paid@example.com"), "drop: unsubscribed paid member is not emailed");
await db.exec("reset role; set role authenticated; select set_config('request.jwt.sub','" + u.id + "',false)");
for (const f of [`plan_drop_sends('t60-new', true)`, `mark_drop_send(gen_random_uuid(),true)`, `finish_drop('t60-new')`]) ok(await denied(`select public.${f}`), `browser cannot call ${f.split("(")[0]}`);
ok(await denied(`select * from public.drop_sends`), "browser cannot read drop_sends");
await db.exec("reset role");
