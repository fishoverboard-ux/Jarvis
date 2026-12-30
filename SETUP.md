# Setting up Jarvis

About 20 minutes, once. You'll need your iPhone and a computer with a web browser,
plus a Mac for the Siri and Share-menu Shortcuts (they have to be signed on a Mac).
"Your username" below means your **personal** GitHub username.

## 1. GitHub (on the computer)

1. **Make the app repo public.** Open github.com/YOUR-USERNAME/jarvis → **Settings** → scroll to the bottom → **Change visibility** → **Public**. (Only the app's code is in here. Your data stays private.)
2. **Turn on the website.** Same repo → **Settings** → **Pages** → under *Build and deployment*, set **Source** to **GitHub Actions**. Then tell Claude, who will publish it. Your app will live at `https://YOUR-USERNAME.github.io/Jarvis/`.
3. **Make the private data repo.** On github.com → **+** → **New repository**. Name it `jarvis-data`, choose **Private**, and create it.
   Then copy everything inside this repo's `data-repo` folder into it, including the hidden `.github` folder
   (it holds the workflows), and commit to the **main** branch. (Claude can do this step for you.)
4. **Add your Claude key to the data repo.**
   - On console.anthropic.com (sign up if needed, separate from the Claude chat app): **Billing** → add £5 of credit. Then **API Keys** → **Create Key** → name it *Jarvis* → copy it.
   - Open github.com/YOUR-USERNAME/jarvis-data → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**.
   - Name: `ANTHROPIC_API_KEY`. Secret: paste the key. Click **Add secret**.
5. **Make a token for your phone.** Go to github.com/settings/personal-access-tokens/new
   - Token name: *Jarvis iPhone*. Expiration: the longest option offered.
   - Repository access: **Only select repositories** → choose **jarvis-data**.
   - Permissions → Repository permissions: **Contents → Read and write**, **Actions → Read and write**.
   - Click **Generate token** and copy it. (Paste it into Notes for a minute; you'll need it on the phone.)

## 2. Put Jarvis on your iPhone

1. In **Safari** on the iPhone, open `https://YOUR-USERNAME.github.io/Jarvis/` (with a capital J: the address is case-sensitive).
2. Tap **Share** (the square with an arrow) → **Add to Home Screen** → **Add**.
3. Open Jarvis from the home screen. Tap **Connect Jarvis**, paste the token, check your username, and tap **Save and connect**.

## 3. Shortcuts (Siri and the Share menu)

"Add to Jarvis" (Siri), "Save to Jarvis" (Share menu, recipes), "Jarvis remind me" and "Jarvis done" (reminders) and
"Get me Jarvis" (optional) come ready-made, so there's nothing to build by hand.
They're made by `shortcuts/make_shortcuts.py` and have to be signed on a Mac before an iPhone will add them:

1. On the Mac, get the `shortcuts` folder from this repo (clone or download it) and, inside it, run
   `python3 make_shortcuts.py YOUR-USERNAME` (add your data repo's name after it if it isn't `jarvis-data`). Then sign them
   (`shortcuts sign` won't take the text version of the file, so convert it first):
   ```
   for n in "Save to Jarvis" "Add to Jarvis" "Jarvis remind me" "Jarvis done" "Get me Jarvis"; do
     plutil -convert binary1 -o "$n.wflow" "$n.plist"
     shortcuts sign --mode anyone --input "$n.wflow" --output "$n.shortcut"
   done
   ```
2. On the iPhone, delete any older Shortcut with the same name. In Jarvis → **Settings** (the cog at the top of Shopping), tap **Authorization value** to copy your key.
3. AirDrop the `.shortcut` files to the iPhone, tap **Add Shortcut**, and paste the key when asked.

Now say **"Hey Siri, Add to Jarvis"**, then the items, e.g. *"eggs, bread and bin bags"*. It shows up in Jarvis within about 30 seconds.
With no signal, Siri shows an "offline" error, but what you said is kept (in *Jarvis waiting.txt* in the Shortcuts folder of iCloud Drive) and goes up the next time you use "Add to Jarvis" with signal (not by itself). This needs iCloud Drive turned on for Shortcuts.

In Instagram: **Share** (paper plane) → **More** / **Share to…** → **Save to Jarvis**. It finds the link in whatever is shared
(falling back to a copied link), and the recipe appears in Jarvis in 2 to 4 minutes. If anything goes wrong it shows what GitHub said.

### Reminders ("Jarvis remind me" and "Jarvis done")

Once, first: in Apple's **Reminders** app, tap **Add List** and make a list called exactly **Jarvis**.

On a web page: **Share → Jarvis remind me** (or just say **"Hey Siri, Jarvis remind me"**). Say what it's for and pick the day.
You get one main reminder in the Jarvis list (flagged, with the link), with nudges tucked under it: 2 days before and the day
before at 9 AM, on the day at 9 AM, 1 PM and 4 PM, then every day at midday for two weeks. It also shows in Jarvis's **Reminders** tab.

When it's done, say **"Hey Siri, Jarvis done"** and pick it, or tap **Done** in the Reminders tab (that opens the Shortcuts app
for a moment). Either way every nudge for it stops. The alerts come from the Reminders app: a home-screen web app can't send its own.

### Urgent reminders

Tick **Urgent** when you add something to a shopping list or to Apartment (or later: ✎ on a shopping item, or open the job), and
**Needs doing today** if it can't wait. Then tap **Turn on reminders** once, in the home-screen Jarvis, and allow notifications.
A hello from Jarvis arrives within a minute or two to show it works. These come from Jarvis itself, not Apple's Reminders:

- **Urgent:** about 9 AM and 7:30 PM, every day until it's ticked off.
- **Urgent today:** about 9 AM, 12:30, 4 PM and 7:30 PM. If it isn't done that day, it carries on as urgent.

Everything urgent comes in one notification. GitHub sends them, and it can run up to half an hour or so early or late. Settings (the cog) has a test button and an off switch.

**Already set up before urgent reminders existed?** Copy `data-repo/.github/workflows/urgent-alerts.yml` into the same folder of your data repo.

### Calendar

Links Jarvis to one Google Calendar, so it can show your events, add new ones, and mention weekend plans and trips.
Do this once, on a computer, signed in to the Google account whose calendar you want:

1. Open [script.google.com](https://script.google.com/) and check the account picture (top right) is the right account. Click **New project**.
2. Delete what's in the box, paste in everything from [google/jarvis-calendar.gs](google/jarvis-calendar.gs), and click the **Save** icon.
3. Click **Deploy** → **New deployment** → the cog next to *Select type* → **Web app**. Set *Execute as* to **Me** and *Who has access* to **Anyone**, then click **Deploy**.
4. Click **Authorize access** and pick the same account. Google warns that it hasn't checked this app, because it's your own private one: click **Advanced**, then **Go to Untitled project**, then **Allow**.
5. Copy the **Web app** address (it ends in `/exec`). Treat it like a password: it can read your calendar and add to it.
6. In your data repo on GitHub: **Settings** → **Secrets and variables** → **Actions** → **New repository secret**. Name: `GOOGLE_CALENDAR_LINK`. Secret: paste the address. Click **Add secret**.
7. In your data repo: **Actions** → **Calendar** → **Run workflow**. A minute later the Calendar tab fills in. The bottom of that page says which account it's linked to.

Jarvis checks Google when you open it (at most once an hour) and four times a day. An event added in Jarvis reaches Google in a minute or two.
It can't change or delete events: do that in Google Calendar. To unlink it, delete the project at script.google.com.

**Already set up before the calendar existed?** Copy `data-repo/.github/workflows/calendar.yml` into the same folder of your data repo.

### "Get me Jarvis" (optional)

Siri can't open a home-screen web app, so "Hey Siri, get me Jarvis" opens Jarvis in **Safari** instead. Connect that Safari copy
once: in the home-screen Jarvis go to **Settings** (the cog at the top of Shopping) and tap **Authorization value** to copy your key, then in Safari tap
**Connect Jarvis**, paste it into **GitHub token** and tap **Save and connect**. It shows the same lists.
Safari may forget the key if you don't open Jarvis there for about a week; just paste it again.

**Already set up before reminders existed?** Copy `data-repo/.github/workflows/reminders.yml` into the same folder of your
data repo, or "Jarvis remind me" will say it didn't reach the Jarvis app.

**YouTube:** YouTube blocks GitHub's computers, so YouTube links usually fail. For now, screen-record the video (or the part with the recipe) and use "Send video to Jarvis".

### "Send video to Jarvis" (Share menu, for saved videos)

Use this when Instagram won't let Jarvis download a reel: save the reel first (Share → **Download**, or screen-record it), then share the video from Photos.
Keep it short: trim the video to the recipe part. GitHub won't take an upload over 100 MB, which means a video of about 70 MB at most, and a long video can make the Shortcut run out of memory.

Build this one by hand: open **Shortcuts** → **+** → rename it, then add the actions below.

1. Tap **ⓘ** → **Show in Share Sheet**. Share Sheet Types: **Media** and **Files** only.
2. **Base64 Encode** (input: Shortcut Input). Tap ▸ and set Line Breaks to **None**.
3. **Format Date** (Current Date). Date Format: **Custom**, format string `yyyyMMdd-HHmmss`.
4. **Get Contents of URL**. URL: the *Send video to Jarvis address*, followed by `video-`, then the **Formatted Date** variable, then `.mp4`.
   Tap ▸. Method: **PUT**. Headers: `Authorization` = *(Jarvis → Settings → Authorization value)* and `Accept` = `application/vnd.github+json`.
   Request Body: **JSON**, with:
   - `message` (Text) = `Video from iPhone`
   - `content` (Text) = **Base64 Encoded**
5. **Get Dictionary Value**: Value for `content` in **Contents of URL**.
6. **If** Dictionary Value **has any value**: **Show Notification** *Jarvis is reading the recipe*. **Otherwise**: **Show Result** **Contents of URL** (that's GitHub explaining what went wrong).

## 4. Tesco

In Jarvis, open the list you want (say **Big shop**), tap **Copy list for Claude**, paste it into Claude on your Mac, and ask: *"Add these to my Tesco basket."*

## 5. Import your Instagram saved posts (once)

1. In Instagram: profile → ☰ → **Accounts Center** → **Your information and permissions** → **Download your information** → **Download or transfer information** → your account → **Some of your information** → tick only **Saved** → **Download to device**, with **Format: JSON** and **Date range: All time**.
2. When Instagram emails you, download the zip and give it to Claude in the Jarvis project.
3. Claude counts the saved posts (by collection), tells you roughly what the import will cost, and starts it once you say go.

Jarvis then reads about 25 posts an hour. A quick, very cheap check skips posts that aren't recipes; the rest land in the **Instagram** group in Recipes. If Instagram starts refusing, Jarvis waits a few hours and carries on by itself.

(Behind the scenes: `pipeline/instagram_export.py` turns the export into `data/instagram-import.json` in jarvis-data, and the **Import Instagram saved posts** action works through it, then switches itself off. To start it again, open that action in jarvis-data's Actions tab and tap **Enable workflow**.)

Reading a reel uses about 2 to 4 minutes of GitHub's free monthly allowance, so a few hundred reels can use most of a month's 2,000 minutes. Claude will tell you the likely total before starting.

## Costs

- GitHub: free. Transcribing a reel takes about 2 to 4 minutes of GitHub's free monthly allowance (2,000 minutes).
- Claude: about 5 to 10p per recipe from a video. Recipe websites with a recipe card are free.
