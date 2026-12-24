# Level Up: guide for an AI working on this game

Read this first. It holds what the code doesn't make obvious: how the game fits together, what the owner has decided, and the traps that already cost time. How to run, host and build it is in [README.md](README.md). Offline and sync behaviour is in [docs/OFFLINE.md](docs/OFFLINE.md).

## What the game is

A journal where your life is the game. The player writes what they did today. The text becomes activities, XP, levels and coins, and **Buddy**, a pixel character, acts it out in a matching place. A missed day costs XP. Coins buy clothes and chests for Buddy.

Rules every feature keeps:
- Buddy is the centre of the game.
- The AI only talks about the player's day and the game. It is never a general chatbot.
- Everything works without the AI or a connection: the offline reader (`js/parser.js`) takes over.
- Clothes and chests are cosmetic. Paying never makes a player stronger.
- Leisure, gaming and TikTok cost XP.
- Pixel art only, at Buddy's pixel size.

## Working with the owner (Klomba)

- Reply calmly, in simple words, in English or Arabic. Ask one question at a time. End with one short practical tip.
- Make only the change that was asked for. If they say "shleep" or "sleep", they are giving full permission to work without asking.
- They often send a screenshot with a circled spot. Enlarge that spot before deciding what is wrong.
- Commit, merge or push only when they ask. **Pushing `main` puts it live**: Render deploys it to https://level-up-journal.onrender.com.
- Several AI sessions may share this folder. Run `git status` and check the branch first. Leave changes you didn't make alone, and stage only your own.
- Plans, art rules and the work log live in the owner's Obsidian vault (`OneDrive/Documents/Obsidian Vault/level up/`). Start at `workspace/CONTEXT.md` there. Each feature goes plan, design, art, build, phone test, feedback, and the owner approves each step.

## How the code fits together

Plain HTML, CSS and JavaScript: no framework, no bundler. Every file adds to one global, `LU`. The `<script>` order at the end of `index.html` matters, and `js/app.js` is last.

| Part | Where |
|---|---|
| Screens, events, submit, wardrobe, shop, profile | `js/app.js` |
| XP, levels, penalties, saving | `js/game.js`, numbers in `js/config.js` |
| Coins and diamonds | `js/economy.js` (`RULES`) |
| Rarity tiers, chest prices, odds, pity | `js/chests.js` |
| Clothes won by levelling up | `js/rewards.js` |
| Inventory rules: owned, from where, when | `js/inventory.js` |
| Buddy, clothes (`ITEMS`), animations (`ANIMS`), rooms, ragdoll, flight | `js/sprite.js` |
| 32 more skills with their animations | `js/skills-pack.js` |
| Scene pictures, day, night and tall | `js/hd-scenes.js`, files in `scenes/` |
| Notebook diary | `js/notebook.js`, pictures `ui/nb-*.png` |
| Sounds and music | `js/sfx.js` |
| Crisis message, always fixed text and never AI | `js/safety.js` |
| Accounts and sync (Supabase) | `js/cloud.js` |
| Phone app only | `js/native.js` |
| Server and AI proxy | `server.js`, prompt in `ai-prompt.txt` |

The journal is saved in `localStorage` under `levelup.journal.v1`. The wallet is worked out from the journal, so two synced devices can't count coins twice. Don't store a coin total.

The same web files ship three ways: the website, the Android app (Capacitor, copied to `app-www/`) and the Windows app (`desktop/`, WebView2).

### Generated files: change the source, not the output

| Output | Made by |
|---|---|
| `scenes/`, `js/hd-art.js` | `node scripts/embed-hd-art.js`, from `art/hd/` |
| `js/prop-art.js` | `node scripts/embed-props.js`, from `art/spritecook/props/` |
| `js/anim-overrides.js`, `js/wear-fix.js` | the local editor, `/tools/animator.html` |
| `ui/nb-*.png` | `python scripts/notebook-art.py`, from `art/notebook/` |
| `ui/sfx-sprite.mp3` and `.json` | `python scripts/make-sfx.py` (LMMS) |
| `ui/music-rayig.mp3` | `python scripts/make-music.py` (LMMS) |

`art/` is ignored by git, so the art sources exist only on the owner's PC. Never delete them.

## How the main pieces work

**Drawing Buddy.** The room is 80 x 56 game pixels. Scenes use half pixels and Buddy uses third pixels. An animation sets up a rig (`armL`, `legR`, `headDy`...) and `drawCharacter` draws it. Giving an arm `fore` (the forearm's own turn) bends it at the elbow; without it the arm is drawn straight. Turns are 0, 90, 180 or 270 degrees.

**Buddy in the shop, wardrobe and prize pop-up.** `LU.Sprite.renderOutfit(canvas, outfit, { closet, bg, stand, t })`. `stand` is a rarity colour: it draws the stand in that colour, with more glow and sparkles the rarer the piece. `t` drives the movement. The room pictures are `ui/shop-bg.png` and `ui/wardrobe-bg.png`. The `-stand` versions are used with the stand and have no rug.

**Rarity.** Common grey, Rare blue, Epic purple, Legendary gold, Unsellable red. The colours are in `TIERS` (`js/chests.js`) and again in `STAND_RANK` (`js/sprite.js`): change both together.

**Shop.** Trying on several pieces shows their total price, with a small x that takes them all off. The wallet sits at the top left, beside the title tag, and must not go under it.

**Header and profile.** The avatar is Buddy's real head in what he is wearing (`renderAvatar`), as tall as the level box. The profile lists only skills that have XP.

**Notebook diary.**
- The left page is a real `<textarea>`. Two canvases draw the book and hands around it, in art pixels (the book is 141 x 78). `--nb-u` is the size of one art pixel in CSS.
- The book, the left hand and the page text bob together by one art pixel. The text follows `--nb-bob`, which must be set in the same frame as the canvas.
- The hands are recoloured to Buddy's current skin. This only works if their art uses the exact `BASE_SKIN` colours.
- The left hand is the owner's own drawing. Over the book only the thumb shows; the rest comes out below its edge. The last row of the book picture is see-through, so the hand starts one row higher (`BOOK_EDGE`). Without that a line of background shows between them.
- Right page, top to bottom: mood and preview, Write entry, then the AI badge, straight.
- The XP result sits between the two hands and shows only the total, one short line per skill, and the bonus.
- The bottom bar hides while typing on a phone, and `--nav-h` becomes 0 so it leaves no empty strip.

**Look.** The theme is "Hang Tag": warm streetwear labels, with the shop as a wall of toy boxes. The owner's choice for each page is in [docs/redesign/DECISIONS.md](docs/redesign/DECISIONS.md), and colours and type are in [CONCEPT.md](docs/redesign/CONCEPT.md). Its styles are the last section of `css/style.css`, so they override earlier rules.

**Sound.** `LU.Sfx.play(name, arg)` plays a recorded sound from `ui/sfx-sprite.mp3`, or a synth version from `SOUNDS` if that file isn't ready. `reveal` and `tierTap` take a rarity rank from 0 to 4. The music is "Rayig", a calm 48-second loop.

## Traps

- **Old code after an edit.** The service worker serves saved files. In the browser console run `(await navigator.serviceWorker.getRegistration()).update()`, wait about 6 seconds, then reload.
- **`scripts/embed-hd-art.js` deletes files it doesn't know in `scenes/`.** Put new interface pictures and sounds in `ui/`.
- **A new public folder** must be added in `server.js` (`PUBLIC_FILES` and `APP_DIRS`), `scripts/build-app.js` and `desktop/LevelUp.Desktop/LevelUp.Desktop.csproj`. A new file type also needs an entry in `TYPES` in `server.js`.
- **Don't pack pictures into scripts.** That once made a 10 MB file that slowed every start.
- **Line endings are mixed** (CRLF and LF). Keep what the file already has, so the diff stays small.
- **iPhone screen height.** `100svh` stops short when Safari's bars hide. The floor is painted on `body.home` so it reaches the bottom. That floor is a tile made by `js/sprite.js` from the canvas's bottom rows, and it starts at `--scene-h`.
- **Never stretch a picture's edge pixels to fill a gap.** It smears into streaks, or a black strip if the edge is dark. `drawExtended` mirrors the picture instead, and `cleanEdges` hides dark border lines.
- **iPhone text boxes** keep 3 px of hidden space on each side of the text, so lines wrap sooner than the CSS says. The notebook finds the caret with a hidden copy of the text box that allows for it (`caret()` in `js/notebook.js`). Don't go back to counting letters.
- **AI art tools ignore the size you ask for.** Shrinking a picture to a tiny size loses its outline, so small things such as the stand are redrawn by hand as pixel maps. Check credits before generating, and record SpriteCook assets in `spritecook-assets.json`.
- **Chest prices.** Silver 400, gold 1,000, diamond 2,500, the same in `js/chests.js` and the vault's economy note: change both together. Chests opened before 12 December 2026 cost 800, 2,000 and 5,000 and keep that price, so don't remove `OLD_PRICE`.
- **Secrets.** Never commit or print `.env` or `client_secret_*.json`. The Supabase key in the code is the public one.

## Checking a change

1. Run `npm test`. It covers the rules, not how things look.
2. Run `node server.js`, open http://localhost:5173 and look at it at 375 x 812, the owner's usual phone size. Beat the saved-files trap above first.
3. For anything on the notebook, check both bob positions and with the keyboard open.
4. Writing an entry changes the real journal in that browser. Don't submit test entries in the owner's.

## Where things stand (23 December 2026)

Update this section when it changes.

- **Live on `main`:** the notebook diary, Hang Tag redesign, toy box shop, rarity stand, and Buddy's new head and elbows.
- **Also live since 23 December 2026:** the short XP result box, the fix for the gap at the left hand, the recorded sounds, the "Rayig" song, the falling wind sound, and this guide. The Android app was rebuilt with them on 24 December 2026 (debug build, not phone-tested).
- **Waiting on the owner:** a phone test of the notebook.
- **Live since 24 December 2026 (also in the Android debug build of that day, not phone-tested):** the inventory page (opens from the profile, beside the wardrobe) and the streak leaderboard in the profile. The leaderboard's database function (`supabase/migrations/20261224000000_streak_leaderboard.sql`) was run in Supabase the same day. Notes: vault, `workspace/features/`.
- **To check:** the halo may not show on Buddy (reported, not confirmed).
- **Ideas, not built:** premium subscription, player-made clothes.
