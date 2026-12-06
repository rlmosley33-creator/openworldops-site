"""Open World Ops Supabase access for the site tools.

Resolves the project URL and service-role key without printing either.
The service-role key may already be in OWO_SUPABASE_SERVICE_ROLE_KEY; otherwise
it is fetched from the Management API with SUPABASE_ACCESS_TOKEN_OWO (never printed,
never written to git). Used to upload private files and to upsert + verify live
catalog rows in public.cheat_sheets and public.guides.
"""
from __future__ import annotations

import json, os, sys, urllib.error, urllib.request

PROJECT_REF = "wspwdyyimjijxlygmcpk"
DEFAULT_URL = f"https://{PROJECT_REF}.supabase.co"
FORBIDDEN_REFS = ("aukrpzgmprmuqlehrmwq", "bmjxpbyhcydwhkdzsado")  # Before They Crash projects
_CACHED = None  # (url, key) for this process only


def credentials():
    """Return (url, service_role_key). Never print the key."""
    global _CACHED
    if _CACHED:
        return _CACHED
    url = (os.environ.get("OWO_SUPABASE_URL") or DEFAULT_URL).rstrip("/")
    if any(r in url for r in FORBIDDEN_REFS):
        sys.exit("Refusing: that URL is a Before They Crash project. Use the Open World Ops project.")
    if PROJECT_REF not in url:
        sys.exit("Refusing: OWO_SUPABASE_URL must be the Open World Ops project.")
    key = (os.environ.get("OWO_SUPABASE_SERVICE_ROLE_KEY") or "").strip()
    if not key:
        token = (os.environ.get("SUPABASE_ACCESS_TOKEN_OWO") or "").strip()
        if not token:
            sys.exit("Set OWO_SUPABASE_SERVICE_ROLE_KEY, or SUPABASE_ACCESS_TOKEN_OWO so the service role key can be fetched (never printed).")
        key = _service_role_from_mgmt(token)
    _CACHED = (url, key)
    return _CACHED


def _service_role_from_mgmt(token):
    req = urllib.request.Request(
        f"https://api.supabase.com/v1/projects/{PROJECT_REF}/api-keys?reveal=true",
        headers={"Authorization": f"Bearer {token}", "Accept": "application/json"},
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            data = json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        sys.exit(f"Could not fetch the Open World Ops service role key from the Management API (HTTP {e.code}).")
    except Exception:
        sys.exit("Could not fetch the Open World Ops service role key from the Management API.")
    items = data if isinstance(data, list) else (data.get("api_keys") or data.get("keys") or data.get("data") or [])
    for k in items:
        if not isinstance(k, dict):
            continue
        typ = (k.get("name") or k.get("type") or "").lower()
        if typ == "service_role" or typ == "service_role_key" or typ == "service" or "service" in typ:
            val = k.get("api_key") or k.get("key") or k.get("secret")
            if val:
                return val
    sys.exit("Management API returned no service role key for the Open World Ops project.")


def _headers(key, extra=None):
    h = {"Authorization": f"Bearer {key}", "apikey": key, "Accept": "application/json"}
    if extra:
        h.update(extra)
    return h


def _open(req, timeout=60):
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def upsert_rows(table, rows):
    """Upsert catalog rows into public.{table} (slug is the primary key). Does not print secrets."""
    if table not in ("cheat_sheets", "guides"):
        sys.exit(f"Refusing to write public.{table}")
    if not rows:
        return
    url, key = credentials()
    body = json.dumps(rows).encode()
    req = urllib.request.Request(
        f"{url}/rest/v1/{table}?on_conflict=slug",
        data=body,
        method="POST",
        headers=_headers(key, {"Content-Type": "application/json",
                               "Prefer": "resolution=merge-duplicates,return=representation"}),
    )
    status, raw = _open(req)
    if status not in (200, 201):
        sys.exit(f"catalog upsert into public.{table} failed: HTTP {status}")
    print(f"upserted {len(rows)} row(s) into public.{table}")


def verify_rows(table, rows):
    """GET each row back from the live database and exit if any is missing or disagrees."""
    if table not in ("cheat_sheets", "guides"):
        sys.exit(f"Refusing to read public.{table}")
    if not rows:
        return
    url, key = credentials()
    slugs = [r["slug"] for r in rows]
    # slugs are tNN-lowercase-hyphens only, safe in an in.() list
    listed = ",".join(slugs)
    req = urllib.request.Request(
        f"{url}/rest/v1/{table}?select=slug,title,storage_path,sort_order,active&slug=in.({listed})",
        headers=_headers(key),
    )
    status, raw = _open(req)
    if status != 200:
        sys.exit(f"could not read public.{table} after upsert: HTTP {status}")
    try:
        got = {r["slug"]: r for r in json.loads(raw.decode())}
    except Exception:
        sys.exit(f"could not parse public.{table} response")
    missing, mismatch = [], []
    for want in rows:
        have = got.get(want["slug"])
        if not have:
            missing.append(want["slug"])
            continue
        if have.get("storage_path") != want["storage_path"] or have.get("active") is not True:
            mismatch.append(want["slug"])
        elif want.get("title") is not None and have.get("title") != want["title"]:
            mismatch.append(want["slug"])
        elif want.get("sort_order") is not None and have.get("sort_order") != want["sort_order"]:
            mismatch.append(want["slug"])
    if missing or mismatch:
        sys.exit(
            f"public.{table} check failed: missing={missing or 'none'} mismatch={mismatch or 'none'}"
        )
    print(f"verified {len(rows)} row(s) in public.{table}: " + ", ".join(slugs))


def upsert_and_verify(table, rows):
    upsert_rows(table, rows)
    verify_rows(table, rows)
