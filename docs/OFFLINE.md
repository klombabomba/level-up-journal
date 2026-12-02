# Offline mode design

## What "offline" means in this app

Assumptions this design is built on (from the code, not guessed):

- **The journal lives only on the device** (`localStorage`, key `levelup.journal.v1`). The server stores no user data. It only turns one entry into an AI reading and reply (`POST /api/entry`).
- So the only thing the network adds is the **AI reading**: a better activity parse, the mood and a friendly reply. XP, levels, streaks and penalties all work fully offline through the rule-based reader.
- Hosting is Render's free plan. The server **sleeps after about 15 minutes** and takes about 30–60 seconds to wake up. To the user this looks like a very slow network.
- Each device gets 5 AI replies a day, and the server rejects requests sent less than 3 seconds apart.
- The users are phones (iPhone home-screen app, Android), laptops and the Windows desktop app.

The "conflicts" are therefore not server-vs-device edits of the same record. They are:

1. **Offline score vs. late AI reading** of the same entry.
2. **Two copies of the app open at once** (two tabs, or the home-screen app next to Safari) writing the same `localStorage`.

## Priorities (value ÷ effort)

| # | Change | User value | Effort | Status |
|---|--------|-----------|--------|--------|
| 1 | Never block or lose an entry: local-first submit with an AI time budget | Very high: before this, "Thinking…" could hang forever on a bad network | Small | Done (`js/app.js` `submit`) |
| 2 | App opens with no connection, and instantly while the server wakes: service worker app-shell cache | Very high: before this, the app did not open at all offline | Small | Done (`sw.js`, `server.js`) |
| 3 | Clear connection states: online / slow / waking / offline / no AI | High | Small | Done (`js/net.js`, badge + hint) |
| 4 | Outbox: entries written offline get their AI reply later, merged safely | High | Medium | Done (`js/app.js` outbox, `LU.Game.upgradeEntry`) |
| 5 | Draft autosave | Medium–high: iOS kills background apps | Tiny | Done |
| 6 | Multi-tab safety (no overwrite) + save-failure warning | Medium: prevents silent data loss | Tiny | Done |
| 7 | Pre-wake the server while the user types | Medium: hides most of the cold start | Tiny | Done (`LU.Net.warm`) |
| 8 | Cross-device sync | High for some users | Large: needs accounts and server storage | Done (optional sign-in; see "Cross-device sync") |

## Key decisions

### Local-first submit with a time budget
The entry is always saved and scored on the device. The AI only gets a **budget**: 8 s when online, 5 s when slow, 0 s when waking, offline or out of replies.
- If the AI answers in time, the flow is the same as before.
- If it doesn't, the offline reader scores the entry now and the entry is marked `pendingAi`. **The request is not cancelled**: when it lands, its answer is merged. Cancelling and resending would spend two of the five daily replies.
- The outbox waits 90 s before resending an entry whose request is still in flight, which is longer than the 75 s hard request cap. This prevents a double send.

### Merge rule: XP never goes down
`upgradeEntry` merges the late AI reading into the entry:
- For each skill it keeps the **higher** XP of the two readings.
- It adds skills that only the AI found.
- The AI's reply replaces the offline reply.
- The AI's mood is used only if the offline mood was neutral.
- Rarity is recomputed as if the entry were new, which is fair.

**Why:** taking XP away after a level-up celebration feels like a bug. A rare over-count by the offline reader is the cheaper mistake.
**Tradeoff:** XP can never be corrected downward. A user can still trim it in the XP table.

### Outbox = a flag on the entry, not a separate queue
The queue is `entries.filter(e => e.pendingAi)`. This has three advantages:
- It is saved atomically with the entry.
- It can't drift out of step with the entries.
- It survives export and import.

Draining rules:
- Newest first.
- One request at a time, 4 s apart (the server needs 3 s).
- Stop when the daily replies hit 0.
- Only one tab drains, using the Web Locks API (`navigator.locks`).
- Retry policy by failure type:
  - **network:** wait for the connection; does not count as a try.
  - **server (5xx):** backoff of 30 s × 2ⁿ with jitter, capped at 30 min.
  - **rate:** retry in 5 s.
  - **quota:** wait until the server reports replies are available again.
  - **bad (400):** drop.
- Give up after 6 tries or **48 h**. A reply to a 3-day-old "today" feels wrong, so the entry keeps its offline reply.

### Measuring the connection, not trusting `navigator.onLine`
- `navigator.onLine` can only prove the device is offline. A captive portal or a dead server still reads as "online".
- The real signal is a timed `/api/health` call, plus the smoothed round-trip time of real requests.
- A health check with no answer after 4 s means the server is **waking**, not offline. It gets its own calm message.
- Chromium's `navigator.connection` (2G or Save-Data) is used as a hint where it exists. iPhone has no equivalent, so the measured time decides there.

### Battery
- There is no polling while the app is hidden.
- Checks run at start-up, on the `online` event, when the app is shown again (if the last check is stale) and when the user starts typing.
- While offline, retries back off: 5 s, then 15 s, 30 s, 1 min, 2 min and 5 min, with jitter.
- Outbox timers stop when the app is hidden.

### App cache: atomic versions
- `sw.js` serves app files cache-first.
- `server.js` stamps `sw.js` with the file list and a SHA-256 hash of all app files, so every deploy produces a new `sw.js`.
- The browser installs the whole new set in a fresh cache before switching, so old and new files never mix.
- **Tradeoff:** after a deploy, the *first* launch still shows the old version and the next launch shows the new one. That is the price of opening instantly offline.
- `/api/*` is never cached.
- Google Fonts are cached on first use and refreshed in the background.

## Tradeoffs and limits

- **Storage:** `localStorage` holds about 5 MB, which is roughly 10,000 entries, so years of journaling fit. Writes that fail now raise a one-time alert pointing to Export instead of failing silently. The app also requests `navigator.storage.persist()`.
- **iPhone eviction:** Safari can delete site data after 7 days without use. **Home-screen apps are exempt.** Using the app from the home screen is the real fix for iPhone users.
- **Where the offline cache runs:** service workers need https or localhost. The Render URL gets the offline app. The LAN mode (`http://192.168…`, "Start for iPhone.bat") and the desktop app do not. The desktop app is local anyway.
- **Freshness vs. availability:** availability wins. The app opens from cache even if a newer version exists, and AI replies can arrive minutes or hours late. Both are labelled in the UI ("1 waiting", "reply comes when you reconnect").
- **Quota:** offline entries still use AI replies when they sync. Six entries offline means only five replies. The rest keep their offline reply.

## Cross-device sync (Supabase, optional)

Signing in is optional. Without an account, the journal stays only on the device. With one, it syncs through Supabase (`js/cloud.js`, no library, plain REST).

- **Sign-in:** Google (PKCE), or email or username plus a password. Username sign-in goes through the `username-login` edge function (`supabase/functions/username-login`). That function never reveals an email address and locks a username for 15 minutes after 5 failed tries.
- **Storage:** one document per user in `public.journals`, protected by row-level security, so each account reads and writes only its own row.
- **Sync:** pull, merge, push. The push goes through `push_journal(doc, rev)`, which saves only if nobody saved since the pull. Otherwise the app pulls, merges and tries again, up to 3 times.
- **When it syncs:** at start-up, after sign-in, 2 s after any change, when the network comes back, and when the app is shown again. It never syncs while the test day offset is on.
- **Merge rules:**
  - Entries are a union by `id`. For the same entry, the copy with the AI reply wins.
  - "Reset everything" (`resetAt`) drops older entries on every device.
  - Missed days are a union, but a penalty is dropped if another device journaled that day.
  - Settings and the XP table use last-writer-wins (`settingsUpdatedAt`).
- **Totals are recomputed, never merged:** `LU.Game.rebuildTotals` replays entries and missed days in time order. Only the first entry of a day keeps the daily bonus. This way XP can't be counted twice when two devices wrote offline.
- **Tradeoffs:**
  - The whole journal is one document, so each sync sends all of it. A few thousand entries are well under 1 MB; the database caps a journal at about 8 MB.
  - Signing out keeps the device's copy.
  - Google sign-in needs https (or localhost). It does not work in the desktop app, because Google blocks sign-in inside embedded browsers.
