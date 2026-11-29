// Pure helpers for the weekly free guide email (unit-tested in backend/tests/weekly_test.ts).
export type Send = {
  send_id: string; token: string; guide_slug: string; title: string;
  email: string; first_name: string; unsubscribe_token: string;
};

/** True during Monday 08:00-08:59 America/Los_Angeles (the cron fires hourly on Mondays UTC). */
export function inSendWindow(now: Date, force = false): boolean {
  if (force) return true;
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", weekday: "short", hour: "numeric", hourCycle: "h23" })
    .formatToParts(now);
  const wd = parts.find((p) => p.type === "weekday")?.value;
  const hr = Number(parts.find((p) => p.type === "hour")?.value);
  return wd === "Mon" && hr === 8;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

export function buildEmail(s: Send, site: string, fnBase: string) {
  const base = site.replace(/\/$/, "");
  const link = `${base}/members.html?pdf=${s.token}`;
  const unsub = `${fnBase.replace(/\/$/, "")}/unsubscribe?t=${s.unsubscribe_token}`;
  const name = (s.first_name || "").trim();
  const hi = name ? `Hey ${esc(name)},` : "Hey,";
  const subject = `Your free Open World Ops guide this week: ${s.title}`;
  const html = `<!doctype html><html><body style="margin:0;background:#0b0b14;font-family:Arial,Helvetica,sans-serif;color:#eaeaf2">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:16px 10px">
<table role="presentation" width="100%" style="max-width:560px;width:100%;background:#14141f;border-radius:14px;padding:22px">
<tr><td><p style="margin:0 0 6px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#ff4fa3">Open World Ops · weekly free guide</p>
<h1 style="margin:0 0 14px;font-size:22px;line-height:1.25">${esc(s.title)}</h1>
<p style="margin:0 0 20px;font-size:16px;line-height:1.5">${hi} here's this week's in-depth field guide PDF. It's yours to keep.</p>
<p style="margin:0 0 24px"><a href="${link}" style="display:inline-block;background:#ff4fa3;color:#0b0b14;font-weight:700;text-decoration:none;padding:14px 22px;border-radius:10px">Download the PDF</a></p>
<p style="margin:0 0 8px;font-size:14px;line-height:1.5;color:#b9b9cc">The link works for 7 days. Want to choose next week's guide? Log in and pick one on the members page. Members get every guide, any time.</p>
<p style="margin:18px 0 0;font-size:12px;line-height:1.5;color:#8a8aa0">You get this because you opted in to the weekly guide email on openworldops. <a href="${unsub}" style="color:#8a8aa0">Unsubscribe in one click</a>.</p>
</td></tr></table></td></tr></table></body></html>`;
  const text = `${hi}\n\nThis week's free Open World Ops field guide: ${s.title}\n\nDownload (link works for 7 days): ${link}\n\nPick next week's guide on the members page: ${base}/members.html\n\nUnsubscribe in one click: ${unsub}\n`;
  return { subject, html, text, unsub };
}
