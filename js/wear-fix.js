/* Clothes fittings, made in the animation editor's "Clothes fitting" card (tools/animator.html,
 * local only: run `npm start` and open http://localhost:5173/tools/animator.html).
 * The card's "Download wear-fix.js" button writes this whole file.
 * Format: { itemId: [x, y] } in game pixels from the head's (hats, hair, glasses) or the
 * torso's (tops, bottoms) top-left; it replaces the item's own `at` in js/sprite.js. */
window.LU = window.LU || {};
LU.WEAR_FIX = {};
