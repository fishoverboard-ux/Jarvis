"""Small helpers for reading web pages (no third-party parser needed)."""
import html as htmllib
import json
import re


def meta(key, page):
    for tag in re.findall(r"<meta\b[^>]*>", page, re.I):
        attrs = {m[0].lower(): m[2] if m[1] == '"' else m[3]
                 for m in re.findall(r"([a-zA-Z_:-]+)\s*=\s*(?:(\")([^\"]*)\"|'([^']*)')", tag)}
        name = (attrs.get("property") or attrs.get("name") or attrs.get("itemprop") or "").lower()
        if name == key.lower() and attrs.get("content"):
            return htmllib.unescape(attrs["content"])
    return None


def title(page):
    m = re.search(r"<title[^>]*>(.*?)</title>", page, re.I | re.S)
    return clean(m.group(1)) if m else None


def clean(text):
    t = re.sub(r"<br\s*/?>", "\n", text, flags=re.I)
    t = re.sub(r"<[^>]+>", "", t)
    t = htmllib.unescape(t)
    t = re.sub(r"[ \t ]+", " ", t)
    return t.strip()


def page_text(page, limit=60000):
    t = page
    for tag in ["script", "style", "noscript", "svg", "nav", "header", "footer", "form", "iframe"]:
        t = re.sub(rf"<{tag}\b[^>]*>.*?</{tag}>", " ", t, flags=re.I | re.S)
    t = re.sub(r"<(br|/p|/li|/h[1-6]|/div|/tr)\b[^>]*>", "\n", t, flags=re.I)
    t = clean(t)
    t = re.sub(r"\n\s*\n+", "\n", t)
    return t[:limit]


def links(text):
    return re.findall(r"https?://[^\s\"'<>)\]]+", text or "")


# ---------- schema.org Recipe (the "recipe card" most blogs include) ----------

def jsonld_recipe(page):
    for block in re.findall(r"<script[^>]*application/ld\+json[^>]*>(.*?)</script>", page, re.I | re.S):
        try:
            data = json.loads(block.strip(), strict=False)
        except ValueError:
            continue
        node = _find_recipe(data)
        if node:
            return _recipe_from(node)
    return None


def _is_recipe(t):
    if isinstance(t, str):
        return t.lower().endswith("recipe")
    if isinstance(t, list):
        return any(_is_recipe(x) for x in t)
    return False


def _find_recipe(obj):
    if isinstance(obj, dict):
        if _is_recipe(obj.get("@type")):
            return obj
        for key in ("@graph", "mainEntity", "mainEntityOfPage", "itemListElement"):
            if key in obj:
                found = _find_recipe(obj[key])
                if found:
                    return found
    elif isinstance(obj, list):
        for item in obj:
            found = _find_recipe(item)
            if found:
                return found
    return None


def _text(v):
    if isinstance(v, str):
        return clean(v) or None
    if isinstance(v, (int, float)):
        return str(v)
    if isinstance(v, list):
        for x in v:
            t = _text(x)
            if t:
                return t
    if isinstance(v, dict):
        return _text(v.get("text") or v.get("name") or v.get("@value"))
    return None


def _strings(v):
    if isinstance(v, list):
        return [t for t in (_text(x) for x in v) if t]
    t = _text(v)
    return [line.strip() for line in t.split("\n") if line.strip()] if t else []


def _steps(v):
    if isinstance(v, str):
        return [line.strip() for line in clean(v).split("\n") if line.strip()]
    if isinstance(v, list):
        out = []
        for x in v:
            out += _steps(x)
        return out
    if isinstance(v, dict):
        if "itemListElement" in v:
            heading = _text(v.get("name"))
            return ([f"{heading}:"] if heading else []) + _steps(v["itemListElement"])
        t = _text(v.get("text")) or _text(v.get("name"))
        return [t] if t else []
    return []


def _image(v):
    if isinstance(v, str):
        return v
    if isinstance(v, list):
        for x in v:
            i = _image(x)
            if i:
                return i
    if isinstance(v, dict):
        return _image(v.get("url") or v.get("contentUrl"))
    return None


def _minutes(iso):
    if not iso or not str(iso).upper().startswith("P"):
        return 0
    total = 0
    for n, unit in re.findall(r"(\d+)\s*([DHM])", str(iso).upper()):
        total += int(n) * {"D": 1440, "H": 60, "M": 1}[unit]
    return total


def _fmt(mins):
    if not mins:
        return ""
    h, m = divmod(mins, 60)
    if not h:
        return f"{m} mins"
    if not m:
        return "1 hr" if h == 1 else f"{h} hrs"
    return f"{h} hr {m} mins"


def _servings(v):
    if isinstance(v, list):
        opts = [t for t in (_text(x) for x in v) if t]
        return max(opts, key=len) if opts else ""
    return _text(v) or ""


def _recipe_from(node):
    total = _minutes(_text(node.get("totalTime"))) or (_minutes(_text(node.get("prepTime"))) + _minutes(_text(node.get("cookTime"))))
    return {
        "title": _text(node.get("name")) or "Untitled recipe",
        "summary": _text(node.get("description")) or "",
        "servings": _servings(node.get("recipeYield")),
        "totalTime": _fmt(total),
        "ingredients": _strings(node.get("recipeIngredient") or node.get("ingredients")),
        "steps": _steps(node.get("recipeInstructions")),
        "notes": "",
        "uncertain": [],
        "imageUrl": _image(node.get("image")),
    }
