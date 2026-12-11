# Setting up Jarvis

About 20 minutes, once. You'll need your iPhone and a computer with a web browser.
"Your username" below means your **personal** GitHub username.

## 1. GitHub (on the computer)

1. **Make the app repo public.** Open github.com/YOUR-USERNAME/jarvis → **Settings** → scroll to the bottom → **Change visibility** → **Public**. (Only the app's code is in here. Your data stays private.)
2. **Turn on the website.** Same repo → **Settings** → **Pages** → under *Build and deployment*, set **Source** to **GitHub Actions**. Then tell Claude, who will publish it. Your app will live at `https://YOUR-USERNAME.github.io/Jarvis/`.
3. **Add your Claude key to the data repo.**
   - On console.anthropic.com (sign up if needed, separate from the Claude chat app): **Billing** → add £5 of credit. Then **API Keys** → **Create Key** → name it *Jarvis* → copy it.
   - Open github.com/YOUR-USERNAME/jarvis-data → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**.
   - Name: `ANTHROPIC_API_KEY`. Secret: paste the key. Click **Add secret**.
4. **Make a token for your phone.** Go to github.com/settings/personal-access-tokens/new
   - Token name: *Jarvis iPhone*. Expiration: the longest option offered.
   - Repository access: **Only select repositories** → choose **jarvis-data**.
   - Permissions → Repository permissions: **Contents → Read and write**, **Actions → Read and write**.
   - Click **Generate token** and copy it. (Paste it into Notes for a minute; you'll need it on the phone.)

## 2. Put Jarvis on your iPhone

1. In **Safari** on the iPhone, open `https://YOUR-USERNAME.github.io/Jarvis/` (with a capital J: the address is case-sensitive).
2. Tap **Share** (the square with an arrow) → **Add to Home Screen** → **Add**.
3. Open Jarvis from the home screen. Tap **Connect Jarvis**, paste the token, check your username, and tap **Save and connect**.

## 3. Shortcuts (Siri and the Share menu)

For each one: open the **Shortcuts** app → **+** → tap the name at the top to rename it → add the actions below.
In Jarvis → **Settings**, the "For your Shortcuts" buttons copy each address and the Authorization value for you.

For every **Get Contents of URL** action below: tap the arrow (▸) to show more, set **Method** as stated, then under **Headers** add
`Authorization` = *(paste the Authorization value)* and `Accept` = `application/vnd.github+json`,
and set **Request Body** to **JSON**.

### "Add to Jarvis" (Siri)

1. **Ask for Input**. Prompt: *What would you like to add?*
2. **Get Contents of URL**. URL: the *Add to Jarvis address*. Method: **POST**. JSON body:
   - `ref` (Text) = `main`
   - `inputs` (Dictionary) → inside it add `items` (Text) = **Provided Input** (choose it from the variables above the keyboard)
3. **Show Result** or **Speak Text**: *Added*.

Now say **"Hey Siri, Add to Jarvis"**, then the items, e.g. *"eggs, bread and bin bags"*. It shows up in Jarvis within about 30 seconds.

### "Save to Jarvis" (Share menu, for links)

1. Tap **ⓘ** at the bottom → turn on **Show in Share Sheet**. Tap **Share Sheet Types** and select only **URLs** and **Text**.
2. **Get URLs from Input** (input: Shortcut Input).
3. **Get Contents of URL**. URL: the *Save to Jarvis address*. Method: **POST**. JSON body:
   - `ref` (Text) = `main`
   - `inputs` (Dictionary) → `url` (Text) = **URLs** (the result of step 2)
4. **Show Notification**: *Jarvis is reading the recipe*.

In Instagram or Safari: **Share → Save to Jarvis**. The recipe appears in Jarvis in 2 to 4 minutes.

**YouTube:** YouTube blocks GitHub's computers, so YouTube links usually fail. For now, screen-record the video (or the part with the recipe) and use "Send video to Jarvis".

### "Send video to Jarvis" (Share menu, for saved videos)

Use this when Instagram won't let Jarvis download a reel: save the reel first (Share → **Download**, or screen-record it), then share the video from Photos.

1. Tap **ⓘ** → **Show in Share Sheet**. Share Sheet Types: **Media** and **Files** only.
2. **Base64 Encode** (input: Shortcut Input). Tap ▸ and set Line Breaks to **None**.
3. **Format Date** (Current Date). Date Format: **Custom**, format string `yyyyMMdd-HHmmss`.
4. **Get Contents of URL**. URL: the *Send video to Jarvis address*, followed by `video-`, then the **Formatted Date** variable, then `.mp4`. Method: **PUT**. JSON body:
   - `message` (Text) = `Video from iPhone`
   - `content` (Text) = **Base64 Encoded**
5. **Show Notification**: *Jarvis is reading the recipe*.

## 4. Tesco

In Jarvis, tap **Copy list for Claude**, paste it into Claude on your Mac, and ask: *"Add these to my Tesco basket."*

## Costs

- GitHub: free. Transcribing a reel takes about 2 to 4 minutes of GitHub's free monthly allowance (2,000 minutes).
- Claude: about 5 to 10p per recipe from a video. Recipe websites with a recipe card are free.
