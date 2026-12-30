# Jarvis data

Your private Jarvis data: shopping list, recipes, meal plan and apartment jobs. The Jarvis
web app and Shortcuts read and write these files; you never need to edit
them by hand.

- `data/shopping.json`: shopping list
- `data/recipes.json`: recipe book
- `data/plan.json`: meal plan
- `data/apartment.json`: jobs around the apartment
- `data/alerts.json`: phones that get urgent reminders, with the key for sending to each. Keep it private
- `data/calendar.json`: copy of the linked Google Calendar
- `data/calendar-choices.json`: which events mean you're away, and new events on their way to Google
- `data/instagram-import.json`: Instagram saved posts waiting to be imported (if you started an import)
- `images/`: recipe pictures
- `inbox/`: videos sent from your iPhone, waiting to be turned into recipes

The GitHub Actions here do the heavy lifting: reading recipe links,
downloading reels, transcribing speech and asking Claude to write the
recipe. They need a repository secret called `ANTHROPIC_API_KEY`.
