"""Keeps Jarvis in step with the linked Google Calendar.

Sends events added in Jarvis (waiting in data/calendar-choices.json) to Google, then copies
the calendar into data/calendar.json. It talks to google/jarvis-calendar.gs, which runs in
the calendar owner's own Google account and can only read events and add new ones.

CALENDAR_LINK is that script's web address. Anyone holding it can read the calendar,
so it is never printed or saved.
"""
import http.client
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

import datastore

DAYS_BACK, DAYS_AHEAD = 45, 400  # web/calendar.js offers dates inside this
TRIES = 5
WHEN = re.compile(r"\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d+)?Z)?")


class LinkProblem(Exception):
    """The link itself is wrong or no longer allowed, so trying again won't help."""


def script_url(text):
    # A browser signed in to several accounts shows the address with /u/1/ in it, which only works there.
    m = re.fullmatch(r"https://script\.google\.com/macros/(?:u/\d+/)?s/([\w-]+)/exec/?", (text or "").strip())
    if not m:
        raise LinkProblem("the saved address isn't a Google script address ending in /exec")
    return f"https://script.google.com/macros/s/{m[1]}/exec"


def ask_google(url, add):
    now = datetime.now(timezone.utc)
    body = json.dumps({"from": (now - timedelta(days=DAYS_BACK)).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
                       "to": (now + timedelta(days=DAYS_AHEAD)).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
                       "add": add}).encode()
    reason, odd_pages = "", 0
    for attempt in range(3):
        if attempt:
            time.sleep(5 * attempt)
        try:
            req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json", "User-Agent": "Jarvis"})
            with urllib.request.urlopen(req, timeout=60) as res:
                reply = json.loads(res.read())
        except urllib.error.HTTPError as err:
            if err.code in (401, 403, 404, 410):
                raise LinkProblem(f"Google refused the saved address ({err.code})") from None
            reason = f"Google answered {err.code}"
        except ValueError:
            # A web page instead of data: a passing Google error, or (if it keeps happening)
            # its sign-in page, because access isn't set to "Anyone".
            reason, odd_pages = "Google sent a page instead of the calendar", odd_pages + 1
        except (OSError, http.client.HTTPException) as err:
            reason = type(err).__name__
        else:
            if not isinstance(reply, dict) or reply.get("jarvis") != 1:
                raise LinkProblem("the saved address isn't the Jarvis script")
            if not reply.get("error"):
                return reply
            reason = "the Google script had a problem"
    if odd_pages == 3:
        raise LinkProblem(reason)
    raise ConnectionError(reason)


def tidy(events):
    out = {}
    for e in events:
        start, end = str(e.get("start") or ""), str(e.get("end") or "")
        if not WHEN.fullmatch(start) or not WHEN.fullmatch(end):
            continue
        start, end = (re.sub(r"\.\d+Z$", "Z", t) for t in (start, end))
        key = str(e.get("id") or start)
        out[key] = {"id": key, "title": " ".join(str(e.get("title") or "").split())[:200] or "Busy",
                             "start": start, "end": max(start, end),
                             "place": " ".join(str(e.get("place") or "").split())[:200] or None}
    return sorted(out.values(), key=lambda e: (e["start"], e["end"], e["id"]))


def _older_than(iso, hours):
    try:
        then = datetime.fromisoformat((iso or "").replace("Z", "+00:00"))
    except ValueError:
        return True
    return datetime.now(timezone.utc) - then > timedelta(hours=hours)


def save(data, events, calendar):
    """Saves only when something changed, or once a day so the app knows the link still works."""
    if (data.get("events") == events and data.get("calendar") == calendar and not data.get("problem")
            and not _older_than(data.get("updatedAt"), 24)):
        return
    data.update(events=events, calendar=calendar, updatedAt=datastore.now(), problem=None)


def settle(data, results):
    """Forgets events Google now has, and marks ones it wouldn't take."""
    keep = []
    for item in data.get("add", []):
        result = results.get(item["id"])
        if result == "ok":
            continue
        if result:
            item["tries"] = item.get("tries", 0) + 1
            if result != "retry" or item["tries"] >= TRIES:
                item["error"] = "Google wouldn't add this one"
        keep.append(item)
    data["add"] = keep


def main():
    if not (os.environ.get("CALENDAR_LINK") or "").strip():
        print("No calendar is linked yet.")
        return
    datastore.refresh()
    new = [i for i in datastore.load("calendar-choices.json").get("add", []) if not i.get("error")]
    waiting = [i for i in new if i.get("title") and WHEN.fullmatch(i.get("start") or "") and WHEN.fullmatch(i.get("end") or "")]
    results = {i["id"]: "unreadable" for i in new if i not in waiting}
    try:
        reply = ask_google(script_url(os.environ["CALENDAR_LINK"]), waiting)
    except LinkProblem as err:
        known = datastore.load("calendar.json").get("problem")
        datastore.update("calendar.json", lambda d: d.update(problem="link"), "Calendar link needs attention")
        message = f"Couldn't reach the calendar: {err}"
        if not known:
            sys.exit(message)  # GitHub emails about a failed run: once is enough
        print(message)
        return
    except ConnectionError as err:
        # A passing hiccup: the next run tries again, so no failure email for it.
        print(f"Google didn't answer this time: {err}")
        return
    events = tidy(reply.get("events") or [])
    datastore.update("calendar.json", lambda d: save(d, events, reply.get("calendar")), "Update calendar")
    results.update(reply.get("added") or {})
    if results:
        datastore.update("calendar-choices.json", lambda d: settle(d, results), "Added to Google Calendar")
    print(f"Calendar has {len(events)} events in range; {len(results)} new ones handled.")


if __name__ == "__main__":
    main()
