# Level Up redesign: concept

**Concept (A, recommended): "Hang Tag".** Every screen looks like part of a streetwear garment's labels: a black woven neck label at the top, cream card hang tags on a string, care-label symbols, size tags. Buddy is a dress-up character, and the brand is Klomba (Sudanese heritage x streetwear), so the game's frame is the garment's own label. The journal becomes "care instructions for yourself".

## Why these were the 8 starting ideas
1. Hang tag / woven label: streetwear labels, the Klomba care-label joke ("249% polyester").
2. Souq stall at dusk: Omdurman market, awnings, lanterns.
3. Sudanese painted lorry art: green, red, gold panels and fringe.
4. Jabana coffee ceremony: calm ritual, clay pot, cups.
5. Henna patterns.
6. Sneaker drop box: box labels, stock tags.
7. Toob fabric prints.
8. Nile felucca: river, sails, water.

Three most different were drawn (`mock/directions.png`): A Hang Tag, B Souq, C Lorry art.

| | Fits meaning | Distinctive | Usable | Buildable | Calm |
|---|---|---|---|---|---|
| A Hang Tag | wardrobe + brand labels | yes | high contrast | CSS only | yes |
| B Souq | shop fits, rest less | yes | ok | CSS only | medium |
| C Lorry art | brand heritage | very | busy | CSS only | no |

## Design tokens (A)
- Colours (warm, chosen by the owner): page cream `#fbf1df` with brown dots, tag paper `#fffaf0`, woven label brown `#8b5524`, fold `#5c3816`, ink `#3b2a1a`, orange `#ff9f43` (the one action colour), green `#5fb760` (written days, switches on), red `#e5534b` (missed), muted `#8c7660`, diamond blue `#2f6f86`. The black version was turned down.
- Type: Press Start 2P for label caps (8-14px, letter-spacing 1-2px), VT323 for body (19-23px). Both already in the game.
- Texture: woven threads = 1px line every 3px at 4-5% opacity; stitched edge = 2px dashed outline 7px inside.
- Shapes: square corners only. Hang tags have clipped top corners (14px) and a punched hole. Neck label has dark folded ends.
- Spacing: 4px rhythm (8, 12, 16, 24). Tap targets 44px+.
- Motion: tags swing in (small rotate from the hole), buttons press down 4px, nav tab slides.

## Pages
`mock/a-1-signin` … `a-8-settings` (.html and .png). Before: `before/`, `before-sheet.png`.
