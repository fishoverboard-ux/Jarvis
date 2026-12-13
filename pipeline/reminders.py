"""Keeps Jarvis's copy of reminders made by the "Jarvis remind me" Shortcut.

The real alerts live in Apple's Reminders app; this copy is what the Reminders tab shows.

  ACTION=add  TITLE=... DATE=yyyy-mm-dd [URL=...]   adds one
  ACTION=done TITLE=...                             ticks off every open one with that title
"""
import os
import re
import sys

import datastore


def _key(title):
    return " ".join((title or "").split()).casefold()


def _date(text):
    text = (text or "").strip()
    return text if re.fullmatch(r"\d{4}-\d{2}-\d{2}", text) else None


def add(data, title, date, url):
    """Adds a reminder. A second identical request (same title, date and link, still open) is ignored."""
    for r in data["reminders"]:
        if not r.get("done") and _key(r.get("title")) == _key(title) and r.get("date") == date and (r.get("url") or None) == url:
            return False
    data["reminders"].append({"id": datastore.new_id(), "title": title, "date": date, "url": url,
                              "done": False, "addedAt": datastore.now(), "doneAt": None})
    return True


def done(data, title):
    n = 0
    for r in data["reminders"]:
        if not r.get("done") and _key(r.get("title")) == _key(title):
            r["done"], r["doneAt"] = True, datastore.now()
            n += 1
    return n


def main():
    action = (os.environ.get("ACTION") or "add").strip().lower()
    title = " ".join((os.environ.get("TITLE") or "").split())[:200]
    if not title:
        sys.exit("No title given")
    if action == "add":
        date = _date(os.environ.get("DATE"))
        if not date:
            sys.exit(f"Date should look like 2027-01-06, got {os.environ.get('DATE')!r}")
        url = (os.environ.get("URL") or "").strip()
        url = url if re.match(r"https?://", url) else None
        datastore.update("reminders.json", lambda d: add(d, title, date, url), f"Remind me: {title}")
        print("Added reminder:", title, date, url or "")
    elif action == "done":
        result = {}
        datastore.update("reminders.json", lambda d: result.update(n=done(d, title)), f"Done: {title}")
        print(f"Ticked off {result.get('n', 0)} reminder(s) called {title!r}")
    else:
        sys.exit(f"Unknown action {action!r}")


if __name__ == "__main__":
    main()
