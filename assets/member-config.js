// Open World Ops members config. PUBLIC values only: the publishable (anon) key is safe in the browser.
// Never put a service-role key or any Stripe secret here.
window.OWO_MEMBERS = {
  supabaseUrl: "https://wspwdyyimjijxlygmcpk.supabase.co",
  supabaseKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndzcHdkeXlpbWppanhseWdtY3BrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU5NDE4MjgsImV4cCI6MjExMTUxNzgyOH0.5qnn21M_8F98_VDln03PO7kRZu4Dr5jeOAocKD7Pe0M",
  enabled: true,           // true now that launch is approved
  unlimitedCheckout: true, // true = Become a member opens Stripe Checkout
  termsVersion: "2026-11-29.2",
  redirectUrl: "https://openworldops.com/members.html",
  weeklyEmail: true,        // free members get 1 field guide PDF emailed each week (plus 5 guide downloads a week on the site) (needs the Resend + sending-domain setup, see backend/README.md)
  price: "$4.99/mo"
};
