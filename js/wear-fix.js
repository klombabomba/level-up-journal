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
  1,
  -2
 ],
 "t-bow": [
  10.5,
  -1.5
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
 ],
 "t-balaclava": [
  -0.5,
  -3.5
 ],
 "t-chefhat": [
  -0.5,
  -10
 ],
 "t-cybervisor": [
  -1,
  0
 ],
 "t-bunny": [
  1.5,
  -8
 ],
 "t-hardhat": [
  0,
  -9.5
 ],
 "t-longblue": [
  -1.5,
  -4
 ],
 "t-curly": [
  -0.5,
  -7.5
 ],
 "round": [
  3,
  3
 ],
 "shades": [
  3,
  3.5
 ],
 "hearts": [
  3,
  4
 ],
 "stars": [
  3,
  3.5
 ],
 "monocle": [
  3,
  3
 ],
 "t-shield": [
  1.5,
  3
 ],
 "t-halo": [
  0,
  -8.5
 ],
 "t-horns": [
  0,
  -5.5
 ],
 "t-braidcrown": [
  -0.5,
  -9
 ],
 "t-bucket": [
  -1,
  -10
 ],
 "t-trucker": [
  -0.5,
  -10.5
 ],
 "t-cowboy": [
  -3,
  -12.5
 ],
 "t-catbeanie": [
  -0.5,
  -12
 ],
 "t-fisherman": [
  -0.5,
  -8
 ],
 "t-frog": [
  -1,
  -10.5
 ],
 "t-visor": [
  -1,
  -5.5
 ],
 "t-tricorn": [
  -2,
  -8.5
 ],
 "t-wizardhat": [
  -1.5,
  -12
 ],
 "t-kabuto": [
  -1,
  -15
 ],
 "t-tophat": [
  -0.5,
  -11
 ],
 "t-mushroom": [
  -1.5,
  -9
 ],
 "t-propeller": [
  -0.5,
  -10
 ],
 "t-pith": [
  -1.5,
  -9.5
 ],
 "t-archer": [
  -1.5,
  -9
 ],
 "t-captain": [
  -1,
  -9
 ],
 "t-afro": [
  -3,
  -14
 ]
};
