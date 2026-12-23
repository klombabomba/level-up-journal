# Level Up: a journal where your life is the game

A pixel character (your "Buddy") represents you. Write what you did today; it gets parsed into activities,
turned into XP, and the character changes pose and face to match. Skip a day and you lose XP.

Changing the code, or an AI helping with it? Start with [CLAUDE.md](CLAUDE.md).

## Run it

**Option A: just open it.** Double-click `index.html`. Everything works with the built-in rule parser.
Data is saved in your browser (localStorage).

**Option B: local server (needed for Qwen).** Requires Node 18+.

```powershell
node server.js
```

Open http://localhost:5173.

**With Qwen via OpenRouter (easiest):** get a key at https://openrouter.ai/keys, copy `.env.example` to `.env`,
paste the key after `OPENROUTER_API_KEY=`, then run `node server.js`. Change `QWEN_MODEL` to any Qwen id listed at
https://openrouter.ai/models?q=qwen. The server never serves `.env` to the browser.

**With Qwen via Alibaba Cloud Model Studio / DashScope:**

```powershell
$env:QWEN_API_KEY = "sk-your-key"; node server.js
```

Optional: `$env:QWEN_MODEL = "qwen-plus"`, and `$env:QWEN_BASE_URL` (default is the international endpoint
`https://dashscope-intl.aliyuncs.com/compatible-mode/v1`; mainland China accounts use
`https://dashscope.aliyuncs.com/compatible-mode/v1`). The key stays on the server; the browser only calls
`/api/qwen`. If Qwen fails, the app falls back to the rule parser automatically.

## Public version (anyone, any phone or laptop)

`PUBLIC=1 node server.js` runs the app for the internet:
- The page only sends the journal text; the server writes the AI prompt (`ai-prompt.txt`), so strangers can't use
  your key as a free chatbot.
- Caps on AI replies: 5 per device, 20 per internet connection, 2000 for the whole app per day (all set with env
  vars). After that, entries still count; the offline reader replies instead.
- Journals stay in each user's own browser. Entries are sent to the AI for a reply and never stored or logged.
- Only the app's pages, `sw.js`, `css/`, `js/`, `icons/`, `scenes/` and `ui/` are served.

**Host it on Render (free plan):**
1. Put this folder in a GitHub repository (`.gitignore` keeps `.env` and build output out).
2. On render.com: **New + → Blueprint →** pick the repo. `render.yaml` sets everything up.
3. When asked, paste your OpenRouter key as `OPENROUTER_API_KEY`.
4. On openrouter.ai, set a **credit limit** on that key. It is the hard cap on what you can ever spend.
5. Share the `https://….onrender.com` link. People open it and use **Add to Home Screen** (iPhone/Android) or
   **Install app** (Chrome/Edge on laptops).

Notes: Render's free plan sleeps after ~15 minutes idle (first visit then takes ~1 minute), and the in-memory
counters reset when it restarts, which is why the OpenRouter credit limit matters.

## iPhone (no App Store)

1. Double-click `Start for iPhone.bat` (or run `node server.js --lan`). Allow Node.js on **Private** networks if
   Windows Firewall asks.
2. On the iPhone, on the same Wi-Fi, open the `http://192.168.x.x:5173` address it prints, in **Safari**.
3. Tap **Share → Add to Home Screen**. Buddy's icon appears and opens full screen like a normal app.

The PC must be on with the server running. The phone keeps its own journal (separate from the PC's).
Anyone on the same Wi-Fi could open the page and use your AI credit, so only use `--lan` on your home network.

## Desktop app (Visual Studio)

`desktop/LevelUp.slnx` is a C# WinForms + WebView2 app (.NET 10) that wraps the same game. No Node server
needed: C# serves the files and talks to Qwen itself.

- **Open in Visual Studio:** double-click `desktop/LevelUp.slnx`, press **F5**.
- **Ready-made exe:** `desktop/publish/LevelUp.exe` (needs the .NET 10 Desktop Runtime and Edge WebView2, both
  already on this PC).
- **Rebuild the exe:**
  `dotnet publish desktop/LevelUp.Desktop -c Release -r win-x64 --self-contained false -p:PublishSingleFile=true -o desktop/publish`
- **Qwen key:** the app reads `.env` from `%APPDATA%\LevelUp\.env`, or from the exe folder or any parent folder
  (so the project's own `.env` works). If you move the exe somewhere else, copy `.env` to `%APPDATA%\LevelUp\`.
- Edits to `index.html`, `css/` or `js/` are copied in on every build.
- The desktop app keeps its own journal data in `%LOCALAPPDATA%\LevelUp\WebView2`, separate from the browser version.

## Files

| File | What it does |
|---|---|
| `js/config.js` | **All tunable numbers**: XP multipliers, level curve, penalty, character rules, default XP table |
| `js/parser.js` | Rule-based entry parser (keywords + durations + feelings); how it works is in the header comment |
| `js/game.js` | XP formula, levels, missed-day penalties, which pose/face the character shows |
| `js/sprite.js` | Pixel character parts, rig, 6 poses, 7 faces, scene, particles |
| `js/skills-pack.js` | 32 more skills, each with its own animation and place |
| `js/hd-scenes.js` | Scene pictures (files in `scenes/`), day and night |
| `js/notebook.js` | The diary as a pixel notebook with two hands |
| `js/economy.js`, `js/chests.js`, `js/rewards.js` | Coins and diamonds; item rarity and chests; clothes won by levelling up |
| `js/sfx.js` | Sounds and music |
| `js/qwen.js` | Optional AI parsing (validated JSON, timeouts, failure types) |
| `js/net.js` | Connection monitor: online / slow / waking / offline / no AI |
| `js/cloud.js` | Optional account (Google, email or username + password) and cloud sync through Supabase |
| `js/app.js` | UI rendering and events, local-first submit, offline outbox, drafts, account screen |
| `sw.js` | Offline app cache (stamped with a build hash by `server.js`) |
| `server.js` | Static server + AI proxy, no dependencies |
| `supabase/functions/username-login` | Edge function: sign in with a username instead of an email |

Offline behaviour, sync and their tradeoffs: [docs/OFFLINE.md](docs/OFFLINE.md).

**Privacy:** without an account, your journal is stored only on your device. If you sign in (Settings > Account & sync), it is also saved to your own account on Supabase, so your other devices can sync it, and only you can read it. AI replies send one entry's text to the AI and are never stored on the server.

## How XP works

```
XP = BASE_PER_HOUR × hours × difficulty × hard-for-me × feeling × rarity
```

- **difficulty (0-5)**: a 2026 baseline per skill. Physical skills are anchored to MET values from the
  2024 Adult Compendium of Physical Activities. Mental skills are estimates of sustained focus and how hard the
  habit is to keep. They are starting points; edit them in the **XP table** tab.
- **hard for me (1-5)**: your personal rating per skill. Things you find hard earn more.
- **feeling**: words next to the activity ("studying was *hard*") ×1.2, "fun/easy" ×0.9.
- **rarity**: 0 sessions in the last 14 days ×1.5, 1-2 sessions ×1.25.
- Hours past 4 count half; max 10 h per activity. First entry each day gives +10.

Example: "ran for 30 min and studied for 3 hours, studying was hard" on a fresh save gives
Running 40×0.5×1.3×1×1×1.5 = **39** and Studying 40×3×1.6×1×1.2×1.5 = **346**, plus the 10 bonus.

## Penalty

Each day without an entry costs `BASE_XP` (25), +50% per extra day in a row (max 120/day). Every skill also loses
8 XP. Levels can drop. Missed days show red in the 14-day strip and in the diary. After 1 missed day the character
slumps on the couch looking sad; after 3 it goes to bed. Writing an entry restores it.

Try it with **Settings → Skip a day**.

## Poses and faces

Every skill has its own animation and location (20 in total):

| Animation | Location | Animation | Location |
|---|---|---|---|
| Studying (highlighting a book, idea bulb) | library | Running | park, fast scroll |
| Reading (armchair, page flips) | library | Walking (birds) | park, slow scroll |
| Writing (lines appear on paper) | library | Working out (raises + squats) | gym |
| Languages (talking, glyph bubble) | library | Yoga (arms up / tree pose) | zen room |
| Coding (scrolling code) | office | Meditating (floating, aura rings) | zen room |
| Working (laptop, paper pile) | office | Playing music (guitar, notes) | music room |
| 3D Design (spinning wireframe cube) | studio | Doing chores (sweeping) | home |
| Drawing (painting appears on easel) | studio | Cooking (chef hat, pancake flip) | kitchen |
| Chilling (TV glow, popcorn) | living room | Being lazy (missed days) | living room |
| Sleeping | bedroom at night | Idle | home |

Until you write today's entry, Buddy shows off every animation in turn (3.5 s each, `SHOWCASE_MS` in
`js/sprite.js`). Missed days still show the sad couch / sleeping states instead. Faces: neutral, smiling, sad, lazy,
asleep, calm, effort, focused, talking, shocked, dizzy. Each skill picks its animation in the XP table (custom skills
can use any of them); the entry's mood picks the face. To add an animation, add an entry to `ANIMS` in `js/sprite.js`.
