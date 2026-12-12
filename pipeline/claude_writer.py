"""Asks Claude to write one clean, accurate recipe from everything gathered."""
import json
import os

import anthropic

MODEL = "claude-opus-5-5"

SYSTEM = """You turn cooking content into a clean, accurate written recipe for a home cook in the UK.

You may be given photos or screenshots of a written recipe (Instagram carousel slides, a screenshot, a handwritten or printed recipe card, or cookbook pages). When you are, write the recipe exactly as it appears in them: copy every ingredient, amount and unit as written, and keep the method's steps and their details. Read handwriting carefully. If a word or amount can't be read for certain, give your best reading followed by "(?)", and say so in "uncertain"; never guess an amount that isn't visible. Ignore anything that isn't part of the recipe (app buttons, likes, comments, page numbers, other recipes cut off at the edge). A photo of the finished dish has no recipe in it: never work out ingredients or amounts from how food looks. If none of the photos contain a written recipe, set is_recipe to false.

Otherwise you may be given any of: a transcript of the video's speech (automatic speech-to-text, so it can mishear words), still frames from the video in order (on-screen text often lists ingredients and amounts), the post caption or video description, and the text of a web page.

Accuracy matters more than anything else. The cook will shop and cook from what you write.
- Use only what the sources say or show. Never invent ingredients, amounts, temperatures or times.
- Cross-check the sources. For amounts and spellings, trust on-screen text and written captions over the speech transcript. Fix obvious speech-to-text mistakes from context (for example "time" meaning "thyme").
- Include every ingredient the method uses, including small ones mentioned in passing such as oil, salt or water.
- Keep the creator's amounts and units exactly. Do not convert or round.
- If an amount is never given, write the ingredient without an amount and mention it in "uncertain".
- If two sources disagree, use the most reliable one and mention the conflict in "uncertain".

Format:
- title: the dish's name, not a clickbait video title.
- summary: one short sentence describing the dish.
- servings and total_time: as stated by the creator, otherwise an empty string.
- ingredients: one per entry, amount first, e.g. "200g spaghetti" or "2 garlic cloves, finely chopped". Only if the recipe has separate parts, add a heading entry ending in a colon, e.g. "For the sauce:".
- steps: clear steps in order, one per entry, without numbers. Keep stated temperatures (with fan/gas equivalents if given) and times.
- notes: tips the creator gives, or an empty string.
- uncertain: short notes on anything missing, unclear or conflicting. Empty if none.
- is_recipe: false if the content is not a recipe."""

SCHEMA = {
    "type": "object",
    "properties": {
        "is_recipe": {"type": "boolean"},
        "title": {"type": "string"},
        "summary": {"type": "string"},
        "servings": {"type": "string"},
        "total_time": {"type": "string"},
        "ingredients": {"type": "array", "items": {"type": "string"}},
        "steps": {"type": "array", "items": {"type": "string"}},
        "notes": {"type": "string"},
        "uncertain": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["is_recipe", "title", "summary", "servings", "total_time",
                 "ingredients", "steps", "notes", "uncertain"],
    "additionalProperties": False,
}


PHOTOS = "photos of a recipe (screenshots, a recipe card or cookbook pages)"


class NotARecipe(Exception):
    pass


def write(kind, source_url, title=None, caption=None, transcript=None, page_text=None, images=()):
    content = []
    images = list(images)[:20]
    for i, data in enumerate(images, 1):
        content.append({"type": "text", "text": f"Image {i} of {len(images)}:"})
        content.append({"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": data}})

    parts = [f"Source: {kind}" + (f" at {source_url}" if source_url else "")]
    if images:
        parts.append("The images above are " + (
            "the photos, in the order they were sent. They may be pages or slides of one recipe; "
            "read them all together and copy the recipe exactly as written." if kind == PHOTOS
            else "stills from the video, in order." if "video" in kind or "reel" in kind
            else "pictures from the post."))
    if title:
        parts.append(f"Title:\n{title}")
    if caption:
        parts.append(f"Caption / description:\n{caption}")
    if transcript:
        parts.append(f"Speech transcript (automatic, may contain mistakes):\n{transcript}")
    elif "video" in kind or "reel" in kind:
        parts.append("No speech transcript was available.")
    if page_text:
        parts.append(f"Web page text:\n{page_text}")
    parts.append("Write the recipe.")
    content.append({"type": "text", "text": "\n\n".join(parts)})

    if os.environ.get("JARVIS_DRY_RUN"):
        print(f"[dry run] {len(images)} images, caption {len(caption or '')} chars, "
              f"transcript {len(transcript or '')} chars, page {len(page_text or '')} chars")
        print("[dry run] transcript start:", (transcript or "")[:400])
        print("[dry run] caption start:", (caption or "")[:400])
        return {"title": title or "Dry run", "summary": "", "servings": "", "totalTime": "",
                "ingredients": ["(dry run)"], "steps": ["(dry run)"], "notes": "", "uncertain": []}

    client = anthropic.Anthropic()
    response = client.beta.messages.create(
        model=MODEL,
        max_tokens=16000,
        system=SYSTEM,
        messages=[{"role": "user", "content": content}],
        output_config={"effort": "high", "format": {"type": "json_schema", "schema": SCHEMA}},
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
    )
    if response.stop_reason == "refusal":
        raise RuntimeError("Claude declined to write this recipe.")
    text = next((b.text for b in response.content if b.type == "text"), None)
    if not text:
        raise RuntimeError(f"Claude's reply was empty ({response.stop_reason}).")
    out = json.loads(text)
    if not out["is_recipe"] or not (out["ingredients"] or out["steps"]):
        raise NotARecipe()
    print("Usage:", response.usage)
    return {
        "title": out["title"].strip() or title or "Recipe",
        "summary": out["summary"].strip(),
        "servings": out["servings"].strip(),
        "totalTime": out["total_time"].strip(),
        "ingredients": [x.strip() for x in out["ingredients"] if x.strip()],
        "steps": [x.strip() for x in out["steps"] if x.strip()],
        "notes": out["notes"].strip(),
        "uncertain": [x.strip() for x in out["uncertain"] if x.strip()],
    }
