"""Reads and writes Jarvis's JSON files in the data repo, safely.

Every change is a small function applied to the latest copy of a file,
committed and pushed. If someone else (the web app) changed the file in
the meantime, we fetch again and re-apply, so nothing is lost.
"""
import json
import os
import subprocess
import time
import uuid
from datetime import datetime, timezone

DATA_DIR = os.environ.get("JARVIS_DATA_DIR", ".")

DEFAULTS = {
    "shopping.json": {"version": 1, "items": []},
    "recipes.json": {"version": 1, "recipes": []},
    "plan.json": {"version": 1, "meals": []},
    "reminders.json": {"version": 1, "reminders": []},
    "apartment.json": {"version": 1, "jobs": []},
    "alerts.json": {"version": 1, "devices": [], "lastSent": None},
    "calendar.json": {"version": 1, "updatedAt": None, "problem": None, "calendar": None, "events": []},
    "calendar-choices.json": {"version": 1, "away": {}, "add": []},
    "instagram-import.json": {"version": 1, "pausedUntil": None, "refusedInRow": [], "items": []},
}


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def new_id() -> str:
    return str(uuid.uuid4())


def _git(*args, check=True):
    return subprocess.run(["git", "-C", DATA_DIR, *args], check=check, capture_output=True, text=True)


def _branch():
    return os.environ.get("JARVIS_BRANCH") or _git("rev-parse", "--abbrev-ref", "HEAD").stdout.strip() or "main"


def _path(name):
    return os.path.join(DATA_DIR, "data", name)


def load(name):
    try:
        with open(_path(name), encoding="utf-8") as fh:
            return json.load(fh)
    except FileNotFoundError:
        return json.loads(json.dumps(DEFAULTS[name]))


def _save(name, data):
    os.makedirs(os.path.dirname(_path(name)), exist_ok=True)
    with open(_path(name), "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=1)
        fh.write("\n")


def refresh():
    """Bring the data folder up to date with the newest copy on GitHub."""
    branch = _branch()
    _git("fetch", "--quiet", "origin", branch)
    _git("reset", "--quiet", "--hard", "FETCH_HEAD")


def update(name, change, message, extra_paths_to_remove=(), files=None):
    """Apply change(data) to the latest file and push. Retries on conflicts.

    files: optional {path in repo: bytes} to write in the same commit.
    """
    branch = _branch()
    for attempt in range(8):
        _git("fetch", "--quiet", "origin", branch)
        _git("reset", "--quiet", "--hard", "FETCH_HEAD")
        data = load(name)
        change(data)
        _save(name, data)
        _git("add", os.path.join("data", name))
        for rel, blob in (files or {}).items():
            full = os.path.join(DATA_DIR, rel)
            os.makedirs(os.path.dirname(full), exist_ok=True)
            with open(full, "wb") as fh:
                fh.write(blob)
            _git("add", rel)
        for path in extra_paths_to_remove:
            _git("rm", "--quiet", "-r", "--ignore-unmatch", path)
        if _git("diff", "--cached", "--quiet", check=False).returncode == 0:
            return data  # nothing changed
        _git("-c", "user.name=Jarvis", "-c", "user.email=jarvis@users.noreply.github.com",
             "commit", "--quiet", "-m", message)
        if _git("push", "--quiet", "origin", f"HEAD:{branch}", check=False).returncode == 0:
            return data
        time.sleep(1 + attempt)
    raise RuntimeError(f"Could not save {name} after several tries")


# ---------- Shopping list helpers (same rules as the web app) ----------

def split_spoken(text):
    t = text.strip()
    for sep in [" and ", " plus ", " & ", "&", ";", "\n"]:
        t = _replace_ci(t, sep, ",")
    return [clean(p) for p in t.split(",") if clean(p)]


def _replace_ci(text, old, new):
    lower, old_l = text.lower(), old.lower()
    out, i = [], 0
    while True:
        j = lower.find(old_l, i)
        if j < 0:
            out.append(text[i:])
            return "".join(out)
        out.append(text[i:j] + new)
        i = j + len(old)


def clean(name):
    t = name.strip().strip(".,;:!?").strip()
    for prefix in ("some ", "a few ", "more "):
        if t.lower().startswith(prefix):
            t = t[len(prefix):]
    return t[:1].upper() + t[1:] if t else ""


def _recent(iso, minutes):
    try:
        t = datetime.fromisoformat(iso.replace("Z", "+00:00"))
    except (AttributeError, ValueError):
        return False
    return (datetime.now(timezone.utc) - t).total_seconds() < minutes * 60


MAIN_LIST = "big"
STARTING_LISTS = {"big": "Big shop", "little": "Little shop", "toiletries": "Toiletries"}


def _on_main_list(data, item):
    """Same rule as the web app: no list, or one that has been removed, means the main list."""
    listed = item.get("list") or MAIN_LIST
    known = {entry["id"] for entry in data.get("lists") or []}
    return listed == MAIN_LIST or bool(known and listed not in known)


def add_items(data, names, note=None):
    """Adds to the main list. The other lists (e.g. toiletries) are left alone."""
    # Skip names already on that list, and ones added in the last hour even if ticked off since:
    # the Siri Shortcut re-sends anything it couldn't confirm, so the same words can arrive twice.
    # Siri's own recent items count even if they have been moved to another list since.
    have = {i["name"].strip().lower() for i in data["items"]
            if _on_main_list(data, i) and (not i.get("done") or _recent(i.get("addedAt"), 60))
            or i.get("via") == "siri" and _recent(i.get("addedAt"), 60)}
    added = []
    for raw in names:
        name = clean(raw)
        if not name or name.lower() in have:
            continue
        have.add(name.lower())
        data["items"].append({"id": new_id(), "name": name, "note": note, "list": MAIN_LIST, "via": "siri", "done": False,
                              "addedAt": now(), "doneAt": None})
        added.append(name)
    return added
