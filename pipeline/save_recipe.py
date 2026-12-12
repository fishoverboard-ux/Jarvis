"""Turns a link or a video file into a recipe in recipes.json.

Run by the save-recipe GitHub Action:
  URL=<link> RECIPE_ID=<optional id> python save_recipe.py
  python save_recipe.py --inbox      (process videos uploaded to inbox/)
"""
import base64
import glob
import json
import os
import re
import shutil
import sys
import tempfile
import traceback

import claude_writer
import datastore
import html_tools
import media

SOCIAL = ("youtube.com", "youtu.be", "instagram.com", "tiktok.com", "facebook.com", "fb.watch",
          "twitter.com", "x.com", "pinterest.", "patreon.com", "amazon.", "amzn.", "linktr.ee",
          "spotify.com", "apple.com", "threads.net", "snapchat.com")
VIDEO_EXT = (".mp4", ".mov", ".m4v", ".webm")
NOT_A_RECIPE = "This doesn't seem to contain a recipe."
INSTAGRAM_REFUSED = ("Instagram wouldn't let Jarvis download this reel. In Instagram tap Share → Download "
                     "(or screen-record it), then share the video with “Send video to Jarvis”.")


class Friendly(Exception):
    """An error message written for Tizzy, shown in the app."""


# ---------------------------------------------------------------- helpers

# Each run marks the recipe with its own attempt id when it starts. Its final
# result is only written if the recipe still exists (it wasn't removed while
# being read) and no newer attempt (a Try again) has started since.
ATTEMPT = (f'{os.environ["GITHUB_RUN_ID"]}-{os.environ.get("GITHUB_RUN_ATTEMPT", "1")}'
           if os.environ.get("GITHUB_RUN_ID") else datastore.new_id())


def start(recipe_id, url, groups=None):
    def change(data):
        fields = {"status": "working", "sourceUrl": url or "", "error": None, "title": "Reading recipe…",
                  "attempt": ATTEMPT, "startedAt": datastore.now(), "finishedAt": None}
        for r in data["recipes"]:
            if r["id"] == recipe_id:
                r.update(fields)
                return
        new = {"id": recipe_id, "createdAt": datastore.now(), **fields}
        if groups:
            new["groups"] = list(groups)
        data["recipes"].insert(0, new)
    return change


def finish(recipe_id, fields):
    def change(data):
        change.applied = False
        for r in data["recipes"]:
            if r["id"] == recipe_id:
                if r.get("attempt") not in (None, ATTEMPT):
                    print("A newer attempt has started; leaving the recipe to it")
                    return
                r.update(fields, finishedAt=datastore.now())
                change.applied = True
                return
        print("The recipe was removed while it was being read; not adding it back")
    change.applied = False
    return change


def linked_written_recipe(text):
    for link in html_tools.links(text)[:3]:
        host = re.sub(r"^https?://", "", link).split("/")[0].lower()
        if any(s in host for s in SOCIAL):
            continue
        try:
            page = media.fetch(link).text
        except Exception:
            continue
        recipe = html_tools.jsonld_recipe(page)
        if recipe and recipe["ingredients"] and recipe["steps"]:
            recipe["notes"] = f"Written recipe: {link}"
            return recipe
    return None


def instagram_caption(page):
    caption = html_tools.meta("og:description", page) or html_tools.meta("description", page) or ""
    for marker in (': "', ": “"):
        if marker in caption:
            caption = caption.split(marker, 1)[1].rstrip(' ".”')
            break
    return caption


def thumbnail_jpeg(images_b64=None, image_url=None):
    if images_b64:
        return base64.b64decode(images_b64[0])
    if image_url:
        data = media.image_b64(image_url)
        return base64.b64decode(data) if data else None
    return None


# ---------------------------------------------------------------- sources

def from_website(url):
    try:
        page = media.fetch(url).text
    except Exception:
        raise Friendly("Jarvis couldn't open that page. Check the link and try again.")
    exact = html_tools.jsonld_recipe(page)
    image_url = html_tools.meta("og:image", page)
    if exact and exact["ingredients"] and exact["steps"]:
        exact["imageUrl"] = exact.get("imageUrl") or image_url
        return exact, None
    # No recipe card, or one missing its ingredients or method: read the whole page instead.
    recipe = claude_writer.write("recipe website", url,
                                 title=((exact or {}).get("title") if exact and exact.get("title") != "Untitled recipe" else None) or html_tools.meta("og:title", page) or html_tools.title(page),
                                 page_text=html_tools.page_text(page))
    recipe["imageUrl"] = image_url
    return recipe, None


def from_video_source(url, kind, workdir):
    youtube = "youtu" in url
    video, info, subs = media.download_with_ytdlp(url, workdir, youtube=youtube)
    title = info.get("title")
    caption = info.get("description") or ""
    thumb_url = info.get("thumbnail")

    if youtube and not video and not caption:
        # YouTube often blocks downloads from GitHub's computers; the page itself may still load.
        try:
            page = media.fetch(url, cookies="SOCS=CAI; CONSENT=YES+1").text
            m = re.search(r'"shortDescription":"((?:[^"\\]|\\.)*)"', page)
            if m:
                caption = json.loads(f'"{m.group(1)}"')
            title = title or html_tools.meta("og:title", page)
            thumb_url = thumb_url or html_tools.meta("og:image", page)
        except Exception as exc:
            print("YouTube page fetch failed:", exc)

    if not youtube and not video:
        # Second try: the link preview that Instagram gives to message apps.
        try:
            page = media.fetch(url, ua=media.PREVIEW_UA).text
            caption = caption or instagram_caption(page)
            thumb_url = thumb_url or html_tools.meta("og:image", page)
            video_url = html_tools.meta("og:video:secure_url", page) or html_tools.meta("og:video", page)
            if video_url:
                video = media.download_file(video_url, os.path.join(workdir, "preview.mp4"))
        except Exception as exc:
            print("Preview fetch failed:", exc)

    exact = linked_written_recipe(caption)
    if exact:
        exact["imageUrl"] = exact.get("imageUrl")
        return exact, thumbnail_jpeg(image_url=thumb_url) if not exact.get("imageUrl") else None

    if not video and not caption:
        if youtube:
            raise Friendly("YouTube wouldn't let Jarvis read this video right now. Try again later, "
                           "or screen-record it and send the video to Jarvis.")
        raise Friendly(INSTAGRAM_REFUSED)

    images = media.frames(video) if video else []
    if not images and thumb_url:
        one = media.image_b64(thumb_url)
        images = [one] if one else []
    transcript = subs or (media.transcribe(video) if video else None)
    try:
        recipe = claude_writer.write(kind, url, title=title, caption=caption, transcript=transcript, images=images)
    except claude_writer.NotARecipe:
        # Only the caption to go on because the video wouldn't download: the recipe may well be in
        # the video, so say so rather than call it "not a recipe".
        if not video and not youtube and ("reel" in kind or "video" in kind):
            raise Friendly(INSTAGRAM_REFUSED)
        raise
    return recipe, thumbnail_jpeg(images_b64=images, image_url=thumb_url)


def from_video_file(path):
    images = media.frames(path)
    transcript = media.transcribe(path)
    if not images and not transcript:
        raise Friendly("Jarvis couldn't read that video file.")
    recipe = claude_writer.write("video", "", transcript=transcript, images=images)
    return recipe, thumbnail_jpeg(images_b64=images)


def kind_for(url):
    host = re.sub(r"^https?://", "", url).split("/")[0].lower()
    if "youtu" in host:
        return "YouTube video"
    if "instagram.com" in host:
        return "Instagram reel (video)" if re.search(r"/(reel|reels|tv)/", url) else "Instagram post"
    if any(s in host for s in ("tiktok.com", "facebook.com", "fb.watch")):
        return "social media video"
    return None


# ---------------------------------------------------------------- jobs

def run_job(recipe_id, url=None, file_path=None, remove_after=None, groups=None):
    """Reads one recipe. Returns ("ready", None), ("failed", message), or ("dropped", None) when
    the recipe was removed (or retried) in the app while it was being read."""
    datastore.update("recipes.json", start(recipe_id, url, groups), "Start reading a recipe")
    workdir = tempfile.mkdtemp()
    try:
        if file_path:
            recipe, thumb = from_video_file(file_path)
        else:
            kind = kind_for(url)
            recipe, thumb = from_video_source(url, kind, workdir) if kind else from_website(url)
        files, fields = {}, dict(recipe, status="ready", error=None, sourceUrl=url or "")
        if thumb:
            rel = f"images/{recipe_id}.jpg"
            files[rel] = thumb
            fields["image"] = rel
        done = finish(recipe_id, fields)
        datastore.update("recipes.json", done, f"Save recipe: {recipe['title']}",
                         extra_paths_to_remove=[remove_after] if remove_after else (), files=files)
        if not done.applied:
            return "dropped", None
        print("Saved:", recipe["title"])
        return "ready", None
    except Exception as exc:
        traceback.print_exc()
        if isinstance(exc, Friendly):
            message = str(exc)
        elif isinstance(exc, claude_writer.NotARecipe):
            message = NOT_A_RECIPE
        else:
            message = f"Something went wrong: {exc}"
        # A video that couldn't be read is kept (moved to failed/) rather than deleted.
        files = {}
        if remove_after:
            with open(file_path, "rb") as fh:
                files["failed/" + os.path.basename(remove_after)] = fh.read()
        datastore.update("recipes.json", finish(recipe_id, {"status": "failed", "error": message,
                                                            "title": "Couldn't read this recipe"}),
                         "Recipe failed", extra_paths_to_remove=[remove_after] if remove_after else (), files=files)
        return "failed", message
    finally:
        shutil.rmtree(workdir, ignore_errors=True)


def main():
    if "--inbox" in sys.argv:
        root = datastore.DATA_DIR
        # Start from the newest copy, not the commit that started this run: an earlier
        # run may have read (and removed) some of these videos while this one waited.
        datastore.refresh()
        videos = [p for p in glob.glob(os.path.join(root, "inbox", "*")) if p.lower().endswith(VIDEO_EXT)]
        for path in videos:
            if not os.path.exists(path):  # saving the last one fetched the newest copy again
                continue
            local = os.path.join(tempfile.mkdtemp(), os.path.basename(path))
            shutil.copy(path, local)  # the data checkout gets reset while saving
            run_job(datastore.new_id(), file_path=local, remove_after=os.path.relpath(path, root))
        return
    url = (os.environ.get("URL") or "").strip()
    links = html_tools.links(url)
    if not links:
        print("No link given")
        return
    run_job(os.environ.get("RECIPE_ID") or datastore.new_id(), url=links[0])


if __name__ == "__main__":
    main()
