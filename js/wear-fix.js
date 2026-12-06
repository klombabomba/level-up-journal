/* Clothes fittings, made in the animation editor's "Clothes fitting" card (tools/animator.html,
 * local only: run `npm start` and open http://localhost:5173/tools/animator.html).
 * The card's "Download wear-fix.js" button writes this whole file.
 * Format: { itemId: [x, y] } or [x, y, degrees] in game pixels from the head's (hats, hair,
 * glasses) or the torso's (tops, bottoms) top-left; it replaces the item's own `at` in
 * js/sprite.js. The third number turns the item clockwise round its centre. */
window.LU = window.LU || {};
LU.WEAR_FIX = {
 "tophat": [
  1.5,
  -6.5
 ],
 "beanie": [
  1,
  -4.5
 ],
 "wizard": [
  1.5,
  -9
 ],
 "t-silverlong": [
  -2.5,
  -5
 ],
 "t-sidepart": [
  -0.5,
  -4
 ],
 "t-pompadour": [
  0.5,
  -7.5
 ],
 "t-tiara": [
  2,
  -5
 ],
 "t-ninjaband": [
  -3,
  -3
 ],
 "t-bow": [
  8,
  -2
 ],
 "t-rect": [
  2,
  4
 ],
 "t-emo": [
  -1.5,
  -5.5
 ],
 "t-halfbun": [
  -1.5,
  -7.5
 ],
 "t-ponytail": [
  -4,
  -6
 ]
};
