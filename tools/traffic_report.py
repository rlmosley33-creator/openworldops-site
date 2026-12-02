#!/usr/bin/env python3
"""Print Open World Ops visitor numbers (read only).
Usage: python3 tools/traffic_report.py [--days 7]
Needs SUPABASE_ACCESS_TOKEN_OWO in the environment (never in git). Only calls the traffic_summary() function."""
import argparse, json, os, sys, urllib.request

REF = "wspwdyyimjijxlygmcpk"

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=7)
    a = ap.parse_args()
    tok = os.environ.get("SUPABASE_ACCESS_TOKEN_OWO")
    if not tok:
        sys.exit("SUPABASE_ACCESS_TOKEN_OWO is not set")
    days = max(1, min(int(a.days), 365))
    req = urllib.request.Request(
        f"https://api.supabase.com/v1/projects/{REF}/database/query",
        data=json.dumps({"query": f"select public.traffic_summary({days}) as s"}).encode(),
        headers={"Authorization": f"Bearer {tok}", "Content-Type": "application/json", "User-Agent": "owo-traffic-report/1.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        s = json.load(r)[0]["s"]
    print("Open World Ops visitors (page views, anonymous)")
    print(f"  Today {s['views_today']} | Yesterday {s['views_yesterday']} | Last 7 days {s['views_7d']} | Last 30 days {s['views_30d']} | All time {s['views_total']}")
    def block(title, rows, key):
        print(f"\n{title} (last {days} days)")
        if not rows: print("  (none yet)")
        for r in rows: print(f"  {r['views']:>5}  {r[key]}")
    block("Top pages", s["top_pages"], "path")
    block("Top referrers", s["top_referrers"], "referrer")
    block("Devices", s["devices"], "device")
    block("UTM sources", s["utm_sources"], "utm_source")
    print("\nBy day (Pacific)")
    for r in s["by_day"]: print(f"  {r['day']}  {r['views']}")

if __name__ == "__main__":
    main()
