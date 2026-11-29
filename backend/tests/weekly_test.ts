// deno test backend/tests/weekly_test.ts
import { buildEmail, inSendWindow } from "../supabase/functions/send-weekly-pdf/lib.ts";
const eq = (a: unknown, b: unknown, m: string) => { if (a !== b) throw new Error(`${m}: got ${a}, want ${b}`); };

Deno.test("send window is Monday 08:xx Pacific (PST and PDT)", () => {
  eq(inSendWindow(new Date("2026-11-30T16:05:00Z")), true, "Mon 08:05 PST");
  eq(inSendWindow(new Date("2026-11-30T15:05:00Z")), false, "Mon 07:05 PST");
  eq(inSendWindow(new Date("2026-11-30T17:05:00Z")), false, "Mon 09:05 PST");
  eq(inSendWindow(new Date("2026-12-01T16:05:00Z")), false, "Tue 08:05 PST");
  eq(inSendWindow(new Date("2026-06-15T15:30:00Z")), true, "Mon 08:30 PDT");
  eq(inSendWindow(new Date("2026-06-15T16:30:00Z")), false, "Mon 09:30 PDT");
  eq(inSendWindow(new Date("2026-12-01T03:00:00Z"), true), true, "force");
});

Deno.test("email has link, unsubscribe, headers URL, escapes names", () => {
  const m = buildEmail({ send_id: "s", token: "11111111-1111-1111-1111-111111111111", guide_slug: "t1", title: "A <b>Guide</b>", email: "x@y.z", first_name: "<Rory>", unsubscribe_token: "22222222-2222-2222-2222-222222222222" },
    "https://example.com/", "https://p.supabase.co/functions/v1/");
  eq(m.html.includes("https://example.com/members.html?pdf=11111111-1111-1111-1111-111111111111"), true, "link");
  eq(m.unsub, "https://p.supabase.co/functions/v1/unsubscribe?t=22222222-2222-2222-2222-222222222222", "unsub");
  eq(m.html.includes("<Rory>") || m.html.includes("<b>Guide"), false, "escaped");
  eq(m.text.includes("members.html?pdf="), true, "text link");
  eq(/pdf"|attachment/i.test(m.html), false, "no attachment");
});

import { buildDropEmail } from "../supabase/functions/send-drop-email/lib.ts";
Deno.test("drop email: paid gets a direct PDF link, free gets a notice + weekly-pick link", () => {
  const g = { slug: "t60-new-guide", title: "New <Guide>" };
  const base = { send_id: "s", token: "11111111-1111-1111-1111-111111111111", email: "x@y.z", first_name: "Rory", unsubscribe_token: "22222222-2222-2222-2222-222222222222" };
  const paid = buildDropEmail({ ...base, kind: "direct" }, g, "https://example.com/", "https://p.supabase.co/functions/v1");
  eq(paid.link, "https://example.com/members.html?pdf=11111111-1111-1111-1111-111111111111", "direct link");
  eq(paid.html.includes("Download the PDF"), true, "paid CTA");
  const free = buildDropEmail({ ...base, kind: "notice" }, g, "https://example.com/", "https://p.supabase.co/functions/v1");
  eq(free.link, "https://example.com/members.html?pick=t60-new-guide#guide-t60-new-guide", "pick link");
  eq(free.html.includes("11111111-1111"), false, "free notice has no PDF token");
  eq(free.html.includes("weekly pick"), true, "free CTA");
  eq(free.html.includes("New <Guide>"), false, "title escaped");
  eq(paid.unsub, "https://p.supabase.co/functions/v1/unsubscribe?t=22222222-2222-2222-2222-222222222222", "unsubscribe link");
  eq(/attachment/i.test(paid.html + free.html), false, "never an attachment");
});
