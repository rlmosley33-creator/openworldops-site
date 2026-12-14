// Pure helpers for the "new PDF just dropped" email (unit-tested in backend/tests/weekly_test.ts).
export type DropSend = {
  send_id: string; kind: "direct" | "notice"; token: string; email: string; first_name: string; unsubscribe_token: string;
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

/** Paid members: a direct link to the PDF. Free members: a notice + a link that lets them make it their weekly pick. */
export function buildDropEmail(s: DropSend, guide: { slug: string; title: string }, site: string, fnBase: string) {
  const base = site.replace(/\/$/, "");
  const unsub = `${fnBase.replace(/\/$/, "")}/unsubscribe?t=${s.unsubscribe_token}`;
  const name = (s.first_name || "").trim();
  const hi = name ? `Hey ${esc(name)},` : "Hey,";
  const direct = s.kind === "direct";
  const link = direct ? `${base}/members.html?pdf=${s.token}` : `${base}/members.html?pick=${encodeURIComponent(guide.slug)}#guide-${guide.slug}`;
  const subject = direct ? `New field guide just dropped: ${guide.title}` : `New field guide just dropped: ${guide.title} (make it your weekly pick)`;
  const intro = direct
    ? `a new in-depth field guide just dropped, and as a member it's yours now.`
    : `a new in-depth field guide just dropped. Members can download it right away. On your free account you can download 5 guides a week on the site, and you got a random guide by email when you signed up, and you can make this one next week's.`;
  const cta = direct ? "Download the PDF" : "Make it my weekly pick";
  const foot = direct
    ? "The link works for 7 days. You can also log in and download any guide from the members page, any time."
    : "No pick needed: if you don't choose, Monday's email is the newest guide you haven't had yet. Want every guide right away? Members get unlimited downloads for $4.99/mo.";
  const html = `<!doctype html><html><body style="margin:0;background:#0b0b14;font-family:Arial,Helvetica,sans-serif;color:#eaeaf2">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:16px 10px">
<table role="presentation" width="100%" style="max-width:560px;width:100%;background:#14141f;border-radius:14px;padding:22px">
<tr><td><p style="margin:0 0 6px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#ff4fa3">Open World Ops · new PDF just dropped</p>
<h1 style="margin:0 0 14px;font-size:22px;line-height:1.25">${esc(guide.title)}</h1>
<p style="margin:0 0 20px;font-size:16px;line-height:1.5">${hi} ${intro}</p>
<p style="margin:0 0 24px"><a href="${link}" style="display:inline-block;background:#ff4fa3;color:#0b0b14;font-weight:700;text-decoration:none;padding:14px 22px;border-radius:10px">${cta}</a></p>
<p style="margin:0 0 8px;font-size:14px;line-height:1.5;color:#b9b9cc">${foot}</p>
<p style="margin:18px 0 0;font-size:12px;line-height:1.5;color:#8a8aa0">You get this because you opted in to Open World Ops emails. <a href="${unsub}" style="color:#8a8aa0">Unsubscribe in one click</a>.</p>
</td></tr></table></td></tr></table></body></html>`;
  const text = `${hi} ${intro}\n\n${guide.title}\n\n${cta}: ${link}\n\n${foot}\n\nUnsubscribe in one click: ${unsub}\n`;
  return { subject, html, text, unsub, link };
}
