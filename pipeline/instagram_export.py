"""Reads Instagram's "Download your information" export and lists the saved posts.

Meta changes the export's shape from time to time, so this reads it loosely:
every link to a post or reel counts, and collections are read when present.

  python instagram_export.py <export.zip or .json files> [--collection NAME ...] [--out queue.json]

Without --out it prints how many saved posts there are in each collection.
With --out it writes the import queue (data/instagram-import.json in jarvis-data).
"""
import argparse
import json
import re
import sys
import zipfile
from collections import Counter
from datetime import datetime, timezone

POST_RE = re.compile(r"https?://(?:www\.)?instagram\.com/(?:[A-Za-z0-9_.]+/)?(p|reels?|tv)/([A-Za-z0-9_-]{5,})")
NOT_POSTS = {"audio", "explore", "stories", "direct"}
NO_COLLECTION = "(not in a collection)"


def post_link(text):
    """(shortcode, clean url) for an Instagram post or reel link, else None."""
    m = next((m for m in POST_RE.finditer(text or "") if m.group(2).lower() not in NOT_POSTS), None)
    if not m:
        return None
    kind = "reel" if m.group(1).startswith("reel") or m.group(1) == "tv" else "p"
    return m.group(2), f"https://www.instagram.com/{kind}/{m.group(2)}/"


def _iso(ts):
    try:
        return datetime.fromtimestamp(int(ts), timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")
    except (TypeError, ValueError, OverflowError, OSError):
        return None


def _walk(node):
    """Every dict inside a JSON value, in document order."""
    if isinstance(node, dict):
        yield node
        for v in node.values():
            yield from _walk(v)
    elif isinstance(node, list):
        for v in node:
            yield from _walk(v)


def _links_in(entry):
    """(shortcode, url, timestamp) for each post link inside one export entry."""
    found = []
    for d in _walk(entry):
        for key in ("href", "value"):
            link = post_link(d.get(key)) if isinstance(d.get(key), str) else None
            if link:
                found.append((*link, d.get("timestamp")))
    if not found:
        # Fallback: a link anywhere in the entry's text.
        for m in POST_RE.finditer(json.dumps(entry)):
            link = post_link(m.group(0))
            if link:
                found.append((*link, None))
    ts = next((d.get("timestamp") for d in _walk(entry) if isinstance(d.get("timestamp"), (int, float))), None)
    return [(code, url, t or ts) for code, url, t in found]


def _collection_name(entry):
    """The name if this entry is a collection header (not a post), else None."""
    if not isinstance(entry, dict) or _links_in(entry):
        return None
    if any("href" in d for d in _walk(entry)):
        return None  # a member whose post is gone, not a header
    smd = entry.get("string_map_data") or {}
    name = (smd.get("Name") or {}).get("value")
    if name and (entry.get("title") in ("Collection", "Collections") or "Creation Time" in smd or "Update Time" in smd):
        return name
    labels = {lv.get("label"): lv.get("value") for lv in entry.get("label_values") or [] if isinstance(lv, dict)}
    if labels.get("Name") and (entry.get("title") in ("Collection", "Collections")
                               or {"Creation Time", "Create Time", "Update Time"} & set(labels)):
        return labels["Name"]  # newer export shape
    return None


def _entry_lists(data):
    """The top-level lists of entries in one export file."""
    if isinstance(data, list):
        return [data]
    if isinstance(data, dict):
        return [v for v in data.values() if isinstance(v, list)] or [[data]]
    return []


def parse_files(named_texts):
    """named_texts: [(file name, text)]. Returns {shortcode: post dict}, in saved order."""
    posts = {}

    def add(code, url, ts, collection=None):
        p = posts.setdefault(code, {"url": url, "shortcode": code, "savedAt": _iso(ts), "collections": []})
        if url.endswith(f"/reel/{code}/"):
            p["url"] = url  # prefer the reel form: it tells the reader to fetch the video
        if collection and collection not in p["collections"]:
            p["collections"].append(collection)
        if ts and not p["savedAt"]:
            p["savedAt"] = _iso(ts)

    for name, text in named_texts:
        is_collections = "collection" in name.lower()
        try:
            data = json.loads(text)
        except ValueError:
            # Not JSON (an HTML export, say): take every post link in it.
            for m in POST_RE.finditer(text):
                link = post_link(m.group(0))
                if link:
                    add(*link, None)
            continue
        for entries in _entry_lists(data):
            current = None
            for entry in entries:
                header = _collection_name(entry)
                if header:
                    current = header
                    continue
                for code, url, ts in _links_in(entry):
                    add(code, url, ts, current if is_collections else None)
    return posts


def read_inputs(paths):
    named = []
    for path in paths:
        if path.lower().endswith(".zip"):
            with zipfile.ZipFile(path) as z:
                for info in z.infolist():
                    low = info.filename.lower()
                    base = low.rsplit("/", 1)[-1]
                    if base.startswith(("saved_posts", "saved_collections")) and base.endswith((".json", ".html")):
                        named.append((info.filename, z.read(info).decode("utf-8", "replace")))
        else:
            with open(path, encoding="utf-8", errors="replace") as fh:
                named.append((path, fh.read()))
    return named


def summary(posts):
    counts = Counter()
    for p in posts.values():
        for c in p["collections"] or [NO_COLLECTION]:
            counts[c] += 1
    return counts


def build_queue(posts, collections=None, existing=None):
    """A new queue, keeping the progress of any post already in `existing`."""
    wanted = set(collections or [])
    queue = existing or {"version": 1, "pausedUntil": None, "refusedInRow": [], "items": []}
    known = {i["shortcode"] for i in queue["items"]}
    for p in posts.values():
        if p["shortcode"] in known or (wanted and not wanted.intersection(p["collections"] or [NO_COLLECTION])):
            continue
        queue["items"].append({**p, "status": "pending"})
    return queue


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("inputs", nargs="+")
    ap.add_argument("--collection", action="append", help="only posts in this collection (repeatable)")
    ap.add_argument("--out")
    ap.add_argument("--merge", help="existing queue file: keep its progress and add only new posts")
    args = ap.parse_args(argv)
    posts = parse_files(read_inputs(args.inputs))
    print(f"{len(posts)} saved posts")
    for name, n in summary(posts).most_common():
        print(f"  {n:5d}  {name}")
    if args.out:
        existing = None
        if args.merge:
            with open(args.merge, encoding="utf-8") as fh:
                existing = json.load(fh)
        before = len(existing["items"]) if existing else 0
        queue = build_queue(posts, args.collection, existing)
        with open(args.out, "w", encoding="utf-8") as fh:
            json.dump(queue, fh, ensure_ascii=False, indent=1)
            fh.write("\n")
        print(f"Wrote {len(queue['items'])} posts ({len(queue['items']) - before} new) to {args.out}")


if __name__ == "__main__":
    sys.exit(main())
