# Night work log (2026-12-06)

Assumptions
- "Until the credits finish" means the SpriteCook credits (40 on the account
  curator_amends_hypnotic), not an in-game credits sequence: the game has none.
- "SpriteBook" means SpriteCook.

## Decision log

### D1. How to spend the 40 credits
Council: skeptic, pragmatist, critic (separate agents, given only the question and context).
- Options: (a) props for crude objects Buddy touches, (b) pictures for the 3 static
  scenes without one (bowling, pool, range), (c) the 7 scrolling scenes, (d) a 10-item
  clothes sheet, (e) regenerate Buddy, (f) SpriteCook animation of props.
- All three: never regenerate Buddy (his code rig drives 52 animations and ~30 outfit
  items); skip the scrolling scenes (a still picture would kill their parallax motion);
  fix positions in code first, then make art to fit.
- Split: the pragmatist backs (b); the critic and skeptic would rather keep credits in
  reserve. Clothes: two say skip, one says test one sheet.
- Chosen: code fixes first; one prop sheet (a) with retries; then (b); one test clothes
  sheet (d) used only where an item fits Buddy's head at native size, else the drawn
  ones stay; (f) only if credits are left after that. Keep about 10 in reserve.
- Why: the props fix visible "sits on air" and crude-object bugs; (b) is predictable;
  (d) was asked for, but the drawn clothes already match the rig exactly.

## Bugs found and fixed
Found by rendering all 52 animations through `renderPose` (the real layer order) at
t = 400, 1400 and 2600 ms.

| # | Animation | Bug | Fix |
|---|---|---|---|
| 1 | boxing | Heavy bag hung out of reach; the gloves punched air | Bag hangs where the gloves land (x 57) and only swings away; now the SpriteCook bag |
| 2 | bowling | Ball drawn as a square | Round ball, half-pixel rows, rim, finger holes, shine |
| 3 | sleep | Head floated above the pillow | Lying Buddy moved down 5; blanket starts lower to match |
| 4 | leisure (TV) | TV light was a hard-edged tinted rectangle | Soft round glow over him |
| 5 | camping | Sat on air above a thin log; hard orange box as firelight | SpriteCook log, he sits on it; soft glow |
| 6 | chess | Sat on air | Desk chair behind him |
| 7 | cooking | Crude full-width counter; pan floated | SpriteCook stove; pan, flame and hand sit on the right burner |
| 8 | baking | Crude table | SpriteCook work table; dough moved onto its top |
| 9 | pottery | Crude grey box as wheel | SpriteCook wheel; clay sits on the wheel head |
| 10 | dev server | `node server.js` keeps files in memory, so new props did not show | Restart the server after regenerating `js/prop-art.js` |

Every new prop has the old drawing as a fallback if its picture has not loaded.

### D2. Prop sheet came out 2x too tall
- The first kitchen sheet (counter, table, wheel, log, bag) matched the asked ratios, but a
  counter 22 px tall would reach Buddy's neck: he is chibi, so furniture must be squat.
- Options: downscale (user said no), rework scenes around big props, or re-roll with
  exact pixel sizes. Chosen: kept the bag (fits), re-rolled the other four as "low and
  squat" with sizes in pixels. Second sheet fitted.

### D3. Clothes: SpriteCook keeps its own pixel scale
- Three clothes sheets (10, 10 and 20 items) all came out 1.4-2x Buddy's head size, whatever
  size the prompt asked for. Mid-run the user asked for trendy items and 20 per sheet, and
  said "if it doesn't work as is, use it as a reference".
- Options: drop them, ship them oversized, or rebuild each at head size from the art.
- Chosen: rebuild (`scripts/fit-wear.py`): area-average down, snap each pixel back to the
  item's own palette, redraw a 1px outline. Checked all 20 on Buddy; all fit.
- 20 new items (hats, hair, glasses): bucket hat, backwards trucker, cowboy hat, cat-ear
  beanie, fisherman beanie, frog bucket hat, tennis visor, angel halo, devil horns,
  coquette bow, knit balaclava, cat-ear headset, wolf cut, space buns, mullet, bleached
  buzz cut, afro puff, Y2K shield shades, tiny oval shades, 90s slim shades.
- Cost: the wolf cut's thin pink tips blend away at head size.
