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

### D4. Items must turn with Buddy's head (user feedback)
- Buddy's head is in three-quarter view, turned to the screen's right; the first trend items
  were flat front views. Re-rolled the 20 head items "three-quarter view turned right"
  (glasses: near lens bigger; balaclava hole shifted right; mic on the right).
- User: the inside of the bucket hat showed across his forehead, in front of his head.
  Fixed in `scripts/fit-wear.py`: bucket, fisherman and frog hats get that band repainted
  as the brim; the backwards trucker's strap hole and the balaclava's dark inner hood
  become see-through so his head shows.

### D5. Clothes: tops, bottoms, shoes (user request)
- One 20-item SpriteCook sheet: 10 tops (torso panel, no sleeves) and 10 shorts. Rebuilt
  to the body's exact boxes (tops 20x10, shorts 22x9 fine pixels); sleeves keep coming from
  the arm rig, coloured per top.
- Shoes recolour the feet of every leg pose, so new shoes are colourways in code, not art:
  chunky dad sneakers, garden clogs, platform boots, terrace trainers, retro high-tops,
  moon boots.

### D6. Fitting in the animation editor (user request)
- tools/animator.html has a "Clothes fitting" card: pick any hat, glasses, top, bottoms,
  shoes; Buddy wears them in the editor; move an item in half pixels. Each move is saved on
  this computer (the game updates at once); "Download wear-fix.js" writes the project file
  `js/wear-fix.js` (LU.WEAR_FIX), which overrides an item's `at`.

### D7. Order of the remaining work (council, 3 cheap agents)
- Question: in what order to do (A) scene pictures for bowling, pool and range, (B) a SpriteCook
  animation test on one prop, (C) checking one finished scene in the game first, (D) spending
  the leftover credits on 20-item sheets.
- All three: C first (catch fit problems before more art), then A, B, D. The critic added that
  the tall (phone) picture needs its own anchor points, not the wide ones scaled.
- Done that way. Bowling pins and the ball's end point follow the picture's lane end in both
  wide and tall mode (`K.tallAt`).

### D8. New rule: Buddy can move away from the middle (user)
- Bowling: Buddy now stands left of the lane (`STAND_X - 10`) so the pins and the rolling ball
  stay in view; before, his head covered the lane end.
- Piano: he sits on a tall stool at the keyboard of the SpriteCook piano.
- Climbing: coloured holds drawn under his hands and feet, so he grips something.

### D9. SpriteCook animation (option f)
- Tried on the heavy bag. The source had to be padded to 1:2 (SpriteCook needs 1:2 to 2:1),
  then the job was refused: an animation costs 20 credits and 14 were left.
- Chosen: keep the code swing (already matches the punches); spend credits on clothes instead.

### D10. Two more 20-item clothes sheets
- Sheet 2: blokecore football shirt, argyle vest, flannel, windbreaker, smiley tee, utility vest,
  racing jacket, cardigan; floral, plaid, denim mini, cargo, running, linen, flame swim, nylon,
  leopard, black utility. Crochet vest and star tee are not shipped: their pattern disappears
  at 20x10 and they read as plain black.
- Sheet 3 asked for big bold shapes so they stay readable when small: lightning, panda, lime
  stripe, split colour, moon, heart, sailor, flower, hazard, rainbow; orange swim, cherry gym,
  sky denim, lilac pleats, bumblebee, pink check, camo, star, tennis, tartan. All 20 read well.
- Kept 10 credits in reserve (council D1).

### Scene pictures (option b)
- Bowling, pool and range now have wide and tall SpriteCook pictures. Pool came back on a coarse
  grid twice (46x26, 49x87); rebuilt from the raw image with `scripts/save-spritecook-raw.py`.
- Pool and range draw their front details (lane ropes, flags, target) over the picture.

### D11. Last 10 credits: 100 items from costume, game, movie and fashion inspiration (user)
- Five 20-item sheets: costume tops (knight, ninja, astronaut, wizard, superhero, samurai, pirate...),
  streetwear tops (skate, bomber, biker, Hawaiian, kimono, sequin...), matching bottoms (armour
  skirt, hakama, kilt, tutu, hula, chaps...), 20 hats (crown, wizard hat, kabuto, top hat, bunny
  ears, propeller beanie...) and 20 hairstyles (spiky, pigtails, mohawk, bob, braids, pompadour...).
- Inspired by genres and eras only: no logos, brand names or a specific character's outfit.
- Hats and hair placed by a rule from the existing items (x = 8.5 - w/4; a hat's bottom 4.5 below
  the head top, hair's 11). Hair's dark inside showed over his face, like the hats before: it is
  cleared below the top third (not on black hairstyles). Fine-tune any of them in the fitting card.
- SpriteCook credits: 0.

## Unfinished and blockers
- SpriteCook credits used up. A prop animation needs 20.
- The user's own clothes fittings: waiting for their `js/wear-fix.js` from the fitting card.
- The wolf cut's pink tips mostly blend away at head size.
- The afro's dark inside still covers the top of his forehead (reads as its headband);
  left for the user to judge in the fitting card.
- The dev server (`node server.js`) caches files for 5 minutes and the app's service worker
  caches everything: after regenerating art, restart the server and clear the worker.
