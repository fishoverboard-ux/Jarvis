# Jarvis

A personal iPhone assistant. Version 1 does three things:

- **Shopping list you can talk to.** "Hey Siri, add milk to Jarvis."
- **Recipe book.** Save recipes from recipe websites, YouTube and Instagram, then add all the ingredients to your shopping list with one tap.
- **Meal planner.** Plan the week, then "Shop for this week's meals".

It runs entirely on your iPhone. There's no account, server or subscription.

---

## Talking to Siri

Siri always needs the word **Jarvis** in the sentence. These work:

| You say | What happens |
|---|---|
| "Hey Siri, add milk to Jarvis" | Adds milk straight away |
| "Hey Siri, tell Jarvis to add eggs" | Adds eggs |
| "Hey Siri, add to Jarvis" | Siri asks "What would you like to add?" and you can say anything, e.g. "bin bags, halloumi and oat milk" |
| "Hey Siri, what's on my Jarvis list?" | Reads your list back |
| "Hey Siri, what's for dinner in Jarvis?" | Reads today's meal plan |

The one-breath version ("add **milk** to Jarvis") works for about 250 everyday UK groceries plus anything you've added before, so it gets better the more you use it. For something unusual, use "Hey Siri, add to Jarvis" and Siri will ask.

If Siri doesn't recognise the phrases straight after installing, open Jarvis once, then wait a minute.

## Getting your list into your Tesco basket

1. In Jarvis, tap the **copy** button at the top of the shopping list.
2. On your Mac, open Claude and press **⌘V** to paste. (Your iPhone and Mac share a clipboard when they're signed into the same Apple ID with Wi‑Fi and Bluetooth on.)
3. Ask Claude: *"Add these to my Tesco basket."*

You can also use the **⋯ → Share list** button to AirDrop or message the list.

## Saving recipes (no typing)

Share a recipe and Jarvis writes it up for you:

- **Recipe websites** (BBC Good Food, blogs and so on): Jarvis copies the site's own recipe card word for word. Free, and exact.
- **Instagram reels**: Jarvis downloads the reel, listens to it (the speech is transcribed on your iPhone), looks at frames for on-screen ingredient lists, reads the caption, and has Claude write one clean recipe from all of it.
- **YouTube**: Jarvis reads the description and the video's captions. If the description links to a written recipe, it uses that instead.
- **Saved videos**: pick a video from Photos (a saved reel, or a screen recording of any recipe video).

Claude is told to use only what the creator says or shows, never to guess amounts, and to list anything unclear under "Worth checking" so you can see it before saving.

### One-time setup: your Claude key (5 minutes)

Videos need Claude, which costs roughly 5 to 15p per recipe, paid from your own credit.

1. On your Mac go to **console.anthropic.com** and sign in or sign up (separate from the Claude chat app).
2. **Billing** → add credit (£5 lasts a long time).
3. **API Keys** → **Create Key**, call it Jarvis, and copy it.
4. On the iPhone: Jarvis → **Recipes** → **⚙︎** (top left) → paste the key → **Save key**.

### One-time setup: "Save to Jarvis" in the Share menu (1 minute)

1. Open the **Shortcuts** app and tap **+** (top right).
2. Tap the name at the top and call it **Save to Jarvis**.
3. Tap **Add Action**, search for **Jarvis**, and choose **Save Recipe from Link**.
4. Tap the blue **Link** word in that action and choose **Shortcut Input**.
5. Tap the **ⓘ** (or the arrow next to the name) and turn on **Show in Share Sheet**. If it asks what it receives, pick **URLs** and **Text**.
6. Tap **Done**.

Now in Instagram, YouTube or Safari tap **Share → Save to Jarvis**. Jarvis opens, works for up to a minute, then shows the recipe for you to save. (If you don't see it, scroll the row of apps to the end, tap **More / Edit Actions**, and add it.)

The first time Jarvis listens to a video, the iPhone asks for permission to use Speech Recognition. Tap **Allow**.

---

## Installing Jarvis on your iPhone

You need: your **MacBook Neo** (the 2017 MacBook Pro is stuck on macOS Ventura, which is too old for the Xcode that today's iPhones need), your iPhone and its cable, and your Apple ID. It takes about an hour the first time, most of which is downloading Xcode. Make sure the Mac has at least 40 GB free.

### 1. Install Xcode on the Mac

1. Open the **App Store** on your Mac, search for **Xcode**, and click **Get**. It's free but large (about 10 GB), so it takes a while.
   - If the App Store says your Mac is too old, check **Apple menu → System Settings → General → Software Update** first. Xcode 26 needs macOS Sequoia 15.6 or later.
2. Open Xcode once. If it asks to install extra components (including **iOS**), click **Install**.

### 2. Get the Jarvis project

1. Go to **github.com/ClientsAplenty/jarvis**, click the green **Code** button, then **Download ZIP**.
2. Double-click the ZIP in your Downloads folder to unzip it.
3. Double-click **Jarvis.xcodeproj** inside the folder. Xcode opens it.

### 3. Sign in and sign the app

1. In Xcode's menu bar: **Xcode → Settings → Accounts**, click **+**, choose **Apple ID**, and sign in.
2. Close Settings. In the left sidebar click the blue **Jarvis** icon at the very top.
3. In the middle, click **Signing & Capabilities**.
4. Next to **Team**, choose your name (it may say "Personal Team").
5. If a red error says the bundle identifier isn't available, change **Bundle Identifier** to something unique like `com.yourname.jarvis`.

### 4. Prepare your iPhone

1. Plug the iPhone into the Mac. On the iPhone tap **Trust** and enter your passcode.
2. On the iPhone: **Settings → Privacy & Security → Developer Mode** → turn it **on**. The phone restarts; confirm **Turn On** afterwards.
   (Developer Mode only appears after the phone has been plugged into a Mac with Xcode.)

### 5. Install

1. At the top of the Xcode window, click the device name next to **Jarvis** and choose **your iPhone**.
2. Click the **▶ Play** button (top left). The first build takes a few minutes.
3. The first time, the iPhone may refuse to open it. On the iPhone go to **Settings → General → VPN & Device Management**, tap your Apple ID under Developer App, and tap **Trust**.
4. Open Jarvis on your iPhone. Done.

### Good to know

- **Free Apple ID:** apps you install this way stop opening after **7 days**. Your list and recipes are kept; just plug in and press ▶ in Xcode again. A paid **Apple Developer Program** membership (£79/year) makes it last a year.
- **Updates:** when a new version of Jarvis is ready, download the ZIP again and press ▶. Your data stays on the phone.

---

## For developers

- SwiftUI + SwiftData + App Intents, iOS 17+, no third-party dependencies.
- `Jarvis/Intents/JarvisShortcuts.swift` holds the Siri phrases.
- `Jarvis/Services/RecipeImporter.swift` reads schema.org Recipe JSON-LD from web pages, YouTube descriptions and Instagram captions.
- The Xcode project is generated by `tools/generate_project.py`. After adding or removing Swift files, run `python3 tools/generate_project.py`.
- GitHub Actions builds the app for the simulator on every push.
