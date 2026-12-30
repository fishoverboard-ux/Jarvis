"""Sends phone notifications about urgent shopping items and apartment jobs.

Run a few times a day by urgent-alerts.yml. Everything urgent goes in one notification:

  "urgent": "soon"        morning and evening, until it's done
  "urgent": "2027-01-06"  has to be done that day: at every time in SLOTS. Afterwards it counts as "soon"

data/alerts.json lists the phones, each with its own key (made by web/urgent.js), and the last
reminder sent, so a late or repeated run never sends the same one twice.

  TEST=true   sends a hello instead
"""
import json
import os
import sys
import time
from datetime import datetime
from zoneinfo import ZoneInfo

import datastore

HOME = ZoneInfo("Europe/London")
# When each reminder may first go (the workflow's times), and whether "soon" things are in it.
SLOTS = [("08:35", True), ("12:05", False), ("15:35", False), ("19:05", True)]
QUIET_FROM = "21:30"  # a run that starts later than this keeps quiet
KEEP_TRYING_FOR = 3 * 60 * 60  # seconds, if the phone is off
CONTACT = "mailto:jarvis@users.noreply.github.com"  # Apple insists on one
MOST_NAMES = 6


def slot_at(now, last_soon=None):
    """The reminder due at this moment as (its name, the "soon" reminder to send with it if any), or None.

    If GitHub missed the morning run, or the send failed, "soon" things go with the next one instead."""
    clock = now.strftime("%H:%M")
    if clock >= QUIET_FROM:
        return None
    due = [s for s in SLOTS if s[0] <= clock]
    if not due:
        return None
    soon = max(f"{now:%Y-%m-%d} {start}" for start, with_soon in due if with_soon)
    return f"{now:%Y-%m-%d} {due[-1][0]}", soon if soon != last_soon else None


def is_today(thing, today):
    return thing["urgent"] != "soon" and thing["urgent"] >= today


def urgent_things(shopping, apartment, today, with_soon):
    """[(name, needs doing today, page to open, list it's on)], today's first."""
    lists = {entry["id"]: entry["name"] for entry in shopping.get("lists") or []} or datastore.STARTING_LISTS
    found = []
    for item in shopping["items"]:
        if item.get("urgent") and not item.get("done"):
            on = item.get("list") if item.get("list") in lists else datastore.MAIN_LIST
            found.append((item["name"], is_today(item, today), f"#/shopping/{on}", lists.get(on, "Big shop")))
    for job in apartment["jobs"]:
        if job.get("urgent") and not job.get("done"):
            found.append((job["title"], is_today(job, today), f"#/job/{job['id']}", None))
    found = [f for f in found if f[1] or with_soon]
    return sorted(found, key=lambda f: not f[1])


def _names(things):
    names = [t[0][:80] for t in things[:MOST_NAMES]]
    more = len(things) - len(names)
    return ", ".join(names) + (f" and {more} more" if more else "")


def message(things):
    name, today, page, on = things[0]
    if len(things) == 1:
        where = f"It's on {on}. " if on else ""
        return {"title": f"Urgent{' today' if today else ''}: {name[:80]}",
                "body": f"{where}Tick it off when it's done and I'll stop reminding you.", "go": page}
    now, soon = [t for t in things if t[1]], [t for t in things if not t[1]]
    lines = [f"Today: {_names(now)}"] if now else []
    if soon:
        lines.append(f"Soon: {_names(soon)}" if now else _names(soon))
    return {"title": f"{len(things)} urgent things to do", "body": "\n".join(lines), "go": page}


def send(device, payload):
    """True if sent, False if this phone has stopped listening. Raises if it couldn't be sent."""
    from pywebpush import WebPushException, webpush
    for attempt in range(4):
        try:
            webpush({"endpoint": device["endpoint"], "keys": device["keys"]}, json.dumps(payload),
                    vapid_private_key=device["privateKey"], vapid_claims={"sub": CONTACT},
                    ttl=KEEP_TRYING_FOR, headers={"Urgency": "high", "Topic": "urgent"}, timeout=20)
            return True
        except (WebPushException, OSError) as err:  # OSError covers every kind of lost connection
            status = getattr(getattr(err, "response", None), "status_code", None)
            if status in (404, 410):
                return False
            if attempt == 3 or status and status < 500 and status != 429:
                raise
            time.sleep(5 * (attempt + 1))


def send_to_all(devices, payload):
    """Returns (how many got it, ids of phones to forget, how many failed)."""
    sent, gone, failed = 0, [], 0
    for device in devices:
        try:
            if send(device, payload):
                sent += 1
            else:
                gone.append(device["id"])
        except Exception as err:  # one phone's trouble mustn't stop the others
            failed += 1
            # The address is private, so only the kind of problem is printed.
            response = getattr(err, "response", None)
            print("Couldn't reach a phone:", type(err).__name__, getattr(response, "status_code", ""), (getattr(response, "text", "") or "")[:200])
    return sent, gone, failed


def main():
    test = os.environ.get("TEST") == "true"
    datastore.refresh()  # the run may have waited behind another
    alerts = datastore.load("alerts.json")
    if not alerts["devices"]:
        print("No phone has reminders turned on")
        return
    slot = soon = None
    if test:
        payload = {"title": "Hello from Jarvis!", "body": "Urgent reminders will pop up here, just like this.", "go": "#/shopping"}
    else:
        now = datetime.now(HOME)
        due = slot_at(now, alerts.get("lastSoon"))
        if not due or alerts.get("lastSent") == due[0]:
            print("Nothing due now")
            return
        slot, soon = due
        things = urgent_things(datastore.load("shopping.json"), datastore.load("apartment.json"), f"{now:%Y-%m-%d}", bool(soon))
        if not things:
            print("Nothing urgent")
            return
        payload = message(things)
    sent, gone, failed = send_to_all(alerts["devices"], payload)

    def note(data):
        data["devices"] = [d for d in data["devices"] if d["id"] not in gone]
        if slot and sent:
            data["lastSent"] = slot
            if soon:
                data["lastSoon"] = soon

    if gone or slot and sent:
        datastore.update("alerts.json", note, "Urgent reminder sent" if sent else "Forget a phone that stopped listening")
    print(f"Sent to {sent}, stopped listening {len(gone)}, failed {failed}")
    if failed:
        sys.exit(1)


if __name__ == "__main__":
    main()
