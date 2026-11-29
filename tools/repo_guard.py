"""Shared git helpers for the Open World Ops site tools.

Commits only public preview files, never member PDFs or full-size cheat-sheet JPGs.
On main/master, a successful commit is pushed to origin unless --no-push was set.
Other branches are committed locally and are not pushed (the stale cheatsheets
branch still has full-size JPGs in history and must not be pushed).
"""
from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ALLOWED_JPG = {"assets/og-image.jpg"}
FORBIDDEN_SUFFIXES = {".pdf"}


def git(root: Path, *args: str) -> subprocess.CompletedProcess:
    return subprocess.run(["git", *args], cwd=root, capture_output=True, text=True)


def branch(root: Path) -> str:
    return git(root, "rev-parse", "--abbrev-ref", "HEAD").stdout.strip()


def require_named_branch(root: Path) -> str:
    b = branch(root)
    if b in ("HEAD", ""):
        sys.exit("Refusing to run on a detached HEAD. Check out main (or another named branch) first.")
    return b


def is_main(b: str) -> bool:
    return b in ("main", "master")


def rel(root: Path, p: Path | str) -> str:
    return str(Path(p).resolve().relative_to(root.resolve())).replace("\\", "/")


def is_forbidden(rel_path: str) -> str | None:
    low = rel_path.lower()
    if low.endswith(".pdf") or Path(rel_path).suffix.lower() in FORBIDDEN_SUFFIXES:
        return "member/source PDFs must stay out of the public repo"
    if rel_path == "assets/cheatsheets" or rel_path.startswith("assets/cheatsheets/"):
        return "full-size cheat sheets must not be in assets/cheatsheets/"
    if "owo-private" in rel_path.split("/"):
        return "private storage is outside the public repo"
    if low.endswith((".jpg", ".jpeg")) and rel_path not in ALLOWED_JPG:
        return "full-size JPGs are not committed (previews are WebP; only assets/og-image.jpg is allowed)"
    return None


def assert_public(root: Path, paths: list[str]) -> None:
    bad = []
    for p in paths:
        reason = is_forbidden(p)
        if reason:
            bad.append(f"  {p}: {reason}")
    if bad:
        sys.exit("Refusing to stage files that must not be public:\n" + "\n".join(bad))


def staged_names(root: Path) -> list[str]:
    out = git(root, "diff", "--cached", "--name-only", "-z").stdout
    return [p for p in out.split("\0") if p]


def ident(root: Path) -> list[str]:
    if git(root, "config", "user.name").stdout.strip():
        return []
    return ["-c", "user.name=Grok Bot", "-c", "user.email=bot@localhost"]


def commit_public(root: Path, paths: list[str], msg: str) -> str:
    """Stage only `paths`, refuse forbidden files, commit if there is a diff.

    Returns 'committed', 'nothing', or exits on failure.
    """
    b = require_named_branch(root)
    assert_public(root, paths)
    existing = [p for p in paths if (root / p).exists()]
    if not existing:
        print("nothing to commit")
        return "nothing"
    r = git(root, "add", "--", *existing)
    if r.returncode != 0:
        sys.exit((r.stderr or r.stdout or "git add failed").strip())
    staged = staged_names(root)
    assert_public(root, staged)
    if not staged:
        print("nothing to commit")
        return "nothing"
    r = git(root, *ident(root), "commit", "-m", msg, "--", *staged)
    if r.returncode != 0:
        sys.exit((r.stderr or r.stdout or "git commit failed").strip())
    print(f"committed on {b}: {msg}")
    return "committed"


def push_main(root: Path, *, enabled: bool) -> str:
    """Push origin/<branch> only when on main/master and enabled.

    Returns 'pushed', 'skipped', or exits on failure.
    """
    b = require_named_branch(root)
    if not enabled:
        print("not pushing (--no-push)")
        return "skipped"
    if not is_main(b):
        print(f"not pushing: branch is {b} (auto-push is only for main)")
        return "skipped"
    r = git(root, "push", "origin", b)
    if r.returncode != 0:
        sys.exit((r.stderr or r.stdout or "git push failed").strip())
    print(f"pushed origin/{b}")
    return "pushed"


def would_push(root: Path, *, enabled: bool) -> bool:
    return bool(enabled and is_main(branch(root)))
