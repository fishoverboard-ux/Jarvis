"""Works through the Instagram saved-posts import queue, a few posts per run.

Run every hour by the import-queue GitHub Action:
  IMPORT_BATCH=25 python import_queue.py

The queue lives in data/instagram-import.json (made by instagram_export.py).
For each pending post it reads the caption from Instagram's link preview, asks
a small, cheap model whether the post is a recipe, and only then reads it
properly (save_recipe.run_job). Recipes land in the "Instagram" group.
If Instagram starts refusing, the queue pauses for a few hours.
"""
import json
import os
import sys
import time
from datetime import datetime, timedelta, timezone

import requests

import datastore
import html_tools
import instagram_export
import media
import save_recipe

QUEUE = "instagram-import.json"
GROUP = "Instagram"
CHECK_MODEL = "claude-haiku-5-5"
REFUSALS_BEFORE_PAUSE = 3
PAUSE_HOURS = 3
MAX_TRIES = 3              # a post Instagram refuses this many times is given up on
TIME_BUDGET_S = 75 * 60    # stop starting new posts after this long (job timeout is 120 min)

CHECK_SYSTEM = """You sort saved Instagram posts for a home cook. Decide whether a post is probably a food or drink recipe, judging from its caption and title.

Answer is_recipe true if the post is likely to show how to make a dish, bake, drink or sauce, even when the caption only hints at it (for example "you have to try this", "dinner in 15 minutes", a list of ingredients, "recipe in comments", "full recipe on my blog") and the details are in the video.
Answer false only when it is clearly about something else: fashion, travel, fitness without food, memes, home decor, restaurant reviews with no cooking, product adverts, and so on.
When unsure, answer true."""

CHECK_SCHEMA = {
    "type": "object",
    "properties": {"is_recipe": {"type": "boolean"}, "reason": {"type": "string"}},
    "required": ["is_recipe", "reason"],
    "additionalProperties": False,
}


class Refused(Exception):
    """Instagram wouldn't show the post (rate limit or login wall)."""


class Gone(Exception):
    """The post no longer exists."""


def _parse(ts):
    try:
        return datetime.fromisoformat(ts.replace("Z", "+00:00")) if ts else None
    except ValueError:
        return None


def _now():
    return datetime.now(timezone.utc)


def preview(url):
    """(title, caption) from the link preview Instagram gives to message apps."""
    try:
        res = requests.get(url, headers={"User-Agent": media.PREVIEW_UA, "Accept-Language": "en-GB,en;q=0.9"},
                           timeout=30)
    except requests.RequestException as exc:
        raise Refused(str(exc))
    if res.status_code == 404:
        raise Gone()
    if res.status_code != 200:
        raise Refused(f"HTTP {res.status_code}")
    if any("/accounts/login" in (r.headers.get("Location") or "") for r in res.history) or "/accounts/login" in res.url:
        raise Refused("login page")
    page = res.text
    title = html_tools.meta("og:title", page) or ""
    description = html_tools.meta("og:description", page) or ""
    og_url = html_tools.meta("og:url", page) or ""
    code = instagram_export.post_link(url)[0]
    # Instagram's login and "page isn't available" screens still answer 200, with generic tags.
    if (og_url and code not in og_url) or (not og_url and title.strip() in ("", "Instagram")):
        raise Refused("no preview (login page?)")
    if not description or description.lower().startswith(("create an account or log in", "log in")):
        raise Refused("no preview (login page?)")
    return title, save_recipe.instagram_caption(page)


def looks_like_recipe(title, caption):
    """(bool, reason). Costs a fraction of a penny per post."""
    if os.environ.get("JARVIS_DRY_RUN"):
        return True, "dry run"
    import anthropic
    response = anthropic.Anthropic().messages.create(
        model=CHECK_MODEL,
        max_tokens=4096,
        system=CHECK_SYSTEM,
        messages=[{"role": "user", "content": f"Title:\n{title[:500]}\n\nCaption:\n{caption[:4000] or '(no caption)'}"}],
        output_config={"effort": "low", "format": {"type": "json_schema", "schema": CHECK_SCHEMA}},
    )
    text = next((b.text for b in response.content if b.type == "text"), None)
    try:
        out = json.loads(text) if response.stop_reason == "end_turn" and text else None
    except ValueError:
        out = None
    if not out:
        return True, f"check unclear ({response.stop_reason}); reading it anyway"
    return bool(out["is_recipe"]), out.get("reason", "")[:200]


def is_fatal(exc):
    """API errors that will hit every post (bad key, no credit): stop the run instead."""
    status = getattr(exc, "status_code", None)
    return status in (401, 403) or (status == 400 and "credit" in str(exc).lower())


# ---------------------------------------------------------------- saving

def set_item(code, queue=None, **fields):
    """Updates one post (and optionally the queue's own fields) in a single commit."""
    def change(q):
        q.update(queue or {})
        for item in q["items"]:
            if item["shortcode"] == code:
                item.update(fields, updatedAt=datastore.now())
                return
    datastore.update(QUEUE, change, f"Instagram import: {code} {fields.get('status', '')}".strip())


def set_queue(**fields):
    datastore.update(QUEUE, lambda q: q.update(fields), "Instagram import: " + ", ".join(fields))


def remove_recipe(recipe_id):
    def change(data):
        data["recipes"] = [r for r in data["recipes"] if r["id"] != recipe_id]
    datastore.update("recipes.json", change, "Remove a post that wasn't a recipe")


def known_shortcodes():
    codes = set()
    for r in datastore.load("recipes.json")["recipes"]:
        link = instagram_export.post_link(r.get("sourceUrl") or "")
        if link:
            codes.add(link[0])
    return codes


# ---------------------------------------------------------------- the run

class Run:
    """What this run has seen so far."""
    def __init__(self, refused_codes):
        # Posts refused one after another (carried over between runs), charged a try each.
        self.refused_codes = list(refused_codes)
        self.video_refusals = 0       # video downloads refused in a row, this run
        self.other_failures = 0       # unexpected failures in a row, this run

    @property
    def refusals(self):
        return len(self.refused_codes)


def process(item, run):
    """Handles one post and records its result."""
    code, url, tries = item["shortcode"], item["url"], item.get("tries", 0)

    def ok(**fields):
        run.refused_codes, run.video_refusals, run.other_failures = [], 0, 0
        set_item(code, queue={"refusedInRow": []}, **fields)

    def refused(why):
        print(f"  Instagram refused ({why})")
        run.video_refusals = 0
        if code not in run.refused_codes:  # one stubborn post alone mustn't pause the queue
            run.refused_codes.append(code)
        n = tries + 1
        set_item(code, queue={"refusedInRow": run.refused_codes}, tries=n,
                 status="pending" if n < MAX_TRIES else "refused", error=why)

    def failed(why, **fields):
        print(f"  failed: {why}")
        run.other_failures += 1
        run.video_refusals = 0
        run.refused_codes = []
        set_item(code, queue={"refusedInRow": []}, error=why, tries=tries + 1, **fields)

    try:
        title, caption = preview(url)
    except Gone:
        print("  post no longer exists")
        return ok(status="gone")
    except Refused as exc:
        return refused(str(exc))

    try:
        is_recipe, reason = looks_like_recipe(title, caption)
    except Exception as exc:
        if is_fatal(exc):
            raise
        # Leave it waiting; it goes to the back because its tries went up.
        return failed(f"recipe check: {exc}", status="pending" if tries + 1 < MAX_TRIES else "failed")
    print(f"  recipe check: {is_recipe} ({reason})")
    if not is_recipe:
        return ok(status="notrecipe", reason=reason)

    recipe_id = datastore.new_id()
    # Noted before reading, so a crash part-way can't lead to the post being read (and paid for) twice.
    set_item(code, status="reading", recipeId=recipe_id, reason=reason)
    outcome, message = save_recipe.run_job(recipe_id, url=url, groups=[GROUP])
    if outcome == "ready":
        return ok(status="imported")
    if outcome == "dropped":
        return ok(status="removed")  # removed or retried in the app while it was being read
    if message == save_recipe.NOT_A_RECIPE:
        remove_recipe(recipe_id)
        return ok(status="notrecipe", reason="read in full: no recipe")
    if message == save_recipe.INSTAGRAM_REFUSED:
        # Claude has usually been paid to look at the caption by now, so it isn't retried automatically.
        # The card stays in the book with Try again and the screen-record tip.
        print("  video download refused; leaving the card for Try again")
        run.video_refusals += 1
        run.refused_codes, run.other_failures = [], 0
        set_item(code, queue={"refusedInRow": []}, status="failed", error=message, tries=tries + 1)
        return
    # Anything else stays in the recipe book as "Couldn't read this recipe", with Try again.
    return failed(message, status="failed")


def recover_interrupted(q):
    """Posts left "reading" by a run that stopped part-way: settle them from the recipe book."""
    stuck = [i for i in q["items"] if i.get("status") == "reading"]
    if not stuck:
        return
    recipes = {r["id"]: r for r in datastore.load("recipes.json")["recipes"]}
    for item in stuck:
        r = recipes.get(item.get("recipeId"))
        status = "imported" if r and r.get("status") == "ready" else "failed" if r else "removed"
        print(f"Settling {item['url']} left part-way: {status}")
        # A card still showing "Reading…" gets Try again in the app once it's been stuck a while.
        set_item(item["shortcode"], status=status)


def pause(run, refund=True):
    until = (_now() + timedelta(hours=PAUSE_HOURS)).isoformat(timespec="seconds").replace("+00:00", "Z")
    print(f"Instagram is refusing; pausing until {until}")
    # The refusals were about Instagram, not these posts, so give their tries back, but only once
    # per post: a post that keeps getting refused (deleted, or a private account) must run out.
    codes = set(run.refused_codes) if refund else set()

    def change(q):
        q.update(pausedUntil=until, refusedInRow=[])
        for item in q["items"]:
            if item["shortcode"] in codes and item.get("tries") and not item.get("refunded"):
                item["tries"] -= 1
                item["refunded"] = True
                if item.get("status") == "refused":
                    item["status"] = "pending"
    datastore.update(QUEUE, change, "Instagram import: pause")


def main():
    batch = int(os.environ.get("IMPORT_BATCH") or 25)
    started = time.monotonic()
    datastore.refresh()
    recover_interrupted(datastore.load(QUEUE))
    q = datastore.load(QUEUE)
    # Posts that failed before go last, so one stubborn post can't hold up the queue.
    pending = sorted((i for i in q["items"] if i.get("status") == "pending"), key=lambda i: i.get("tries", 0))
    if not pending:
        print("Nothing waiting to import")
        return
    paused = _parse(q.get("pausedUntil"))
    if paused and paused > _now():
        print(f"Paused until {q['pausedUntil']} (Instagram was refusing)")
        return

    have = known_shortcodes()
    run = Run(q.get("refusedInRow") or [])
    done = 0
    for item in pending:
        if done >= batch or time.monotonic() - started > TIME_BUDGET_S:
            break
        if item["shortcode"] in have:
            print(f"Already in the recipe book: {item['url']}")
            set_item(item["shortcode"], status="duplicate")
            continue
        done += 1
        print(f"[{done}/{min(batch, len(pending))}] {item['url']}")
        process(item, run)
        if run.refusals >= REFUSALS_BEFORE_PAUSE:
            return pause(run)
        if run.video_refusals >= REFUSALS_BEFORE_PAUSE:
            return pause(run, refund=False)
        if run.other_failures >= 3:
            print("Three posts in a row failed unexpectedly; stopping this run")
            sys.exit(1)
    left = sum(1 for i in datastore.load(QUEUE)["items"] if i.get("status") == "pending")
    print(f"Done for this run. {left} posts still waiting.")


if __name__ == "__main__":
    main()
