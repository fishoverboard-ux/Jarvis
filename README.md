# Jarvis

Tizzy's personal assistant: a shopping list, a recipe book that writes
recipes from Instagram reels, YouTube videos and recipe websites, and a
meal planner. It runs as a home-screen web app on the iPhone.

**Setting it up:** follow [SETUP.md](SETUP.md).

## How it fits together

```
iPhone home screen ──► Jarvis web app (GitHub Pages, this repo's web/ folder)
                          │ reads and writes
                          ▼
                   private jarvis-data repo (shopping.json, recipes.json, plan.json)
                          ▲
 Siri / Share-menu Shortcuts ──► GitHub Actions in jarvis-data
                                   └─ pipeline/ (this repo): download reel → Whisper
                                      transcript + video frames → Claude → recipe
```

- `web/`: the web app. No build step; plain HTML, CSS and JavaScript.
- `pipeline/`: the recipe reader run by GitHub Actions.
- `data-repo/`: the starting files for the private `jarvis-data` repo.
- `ios/`: an earlier native iPhone version, kept for reference.

## Accuracy

- Recipe websites: the site's own recipe card (schema.org) is copied word for word. No AI involved.
- Videos and reels: the speech is transcribed with Whisper, about 6 to 20 frames are taken to read on-screen
  ingredient lists, and the caption is included. Claude is told to use only what the creator says or shows,
  never to guess amounts, and to list anything unclear under "Worth checking".
