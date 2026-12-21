/* Tests for the notebook diary (js/notebook.js). Run: node --test tests/ */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console, Math };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'notebook.js'), 'utf8'), ctx, { filename: 'notebook.js' });
const { caretSpot, pageOf, tint, skinKey, BASE_SKIN } = ctx.LU.Notebook;
const spot = (t, c) => ({ ...caretSpot(t, c) });

test('the pen follows the text: line and column of the last letter', () => {
  assert.deepEqual(spot('', 10), { line: 0, col: 0 });
  assert.deepEqual(spot('hello', 10), { line: 0, col: 5 });
  assert.deepEqual(spot('hello world', 10), { line: 1, col: 5 });        // "world" moves down whole
  assert.deepEqual(spot('a\nbc', 10), { line: 1, col: 2 });              // Enter starts a new line
  assert.deepEqual(spot('abcdefghijkl', 5), { line: 2, col: 2 });        // a long word breaks
  assert.deepEqual(spot('hello     ', 5), { line: 0, col: 5 });          // spaces hang at the line end
});

test('the page turns when the lines run out', () => {
  assert.equal(pageOf(0, 6), 0);
  assert.equal(pageOf(5, 6), 0);
  assert.equal(pageOf(6, 6), 1);                                          // 7th line: next page
  assert.equal(pageOf(13, 6), 2);
  // A long entry: 12 lines of 10 letters is two full pages, the 13th line opens page 3.
  const text = Array.from({ length: 13 }, () => 'abcdefghij').join('\n');
  assert.equal(pageOf(spot(text, 10).line, 6), 2);
});

test('a long entry is never cut: pages only change what is shown', () => {
  const text = 'word '.repeat(400).trim();
  const lines = spot(text, 16).line + 1;
  assert.ok(lines > 6 * 3, 'spans several pages');
  // Every letter is on some line of some page.
  assert.equal(pageOf(lines - 1, 6), Math.floor((lines - 1) / 6));
});

test('the hands take on Buddy\'s skin colour, and other colours stay', () => {
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const px = new Uint8ClampedArray([...hex(BASE_SKIN.S), 255, ...hex(BASE_SKIN.O), 255, 30, 60, 200, 255, ...hex(BASE_SKIN.S), 0]);
  const mint = { O: '#2e6b4f', s: '#4f9a75', h: '#6fb592', S: '#8fd3ae', L: '#a8e2c2', H: '#c9f2dc' };
  tint(px, mint);
  assert.deepEqual([...px.slice(0, 3)], hex(mint.S));                     // skin
  assert.deepEqual([...px.slice(4, 7)], hex(mint.O));                     // outline follows the skin's outline
  assert.deepEqual([...px.slice(8, 11)], [30, 60, 200]);                  // the blue pen stays blue
  assert.deepEqual([...px.slice(12, 15)], hex(BASE_SKIN.S));              // see-through pixels are left alone
  // A new skin gives a new key, so the game redraws the hands on the very next frame.
  assert.notEqual(skinKey(mint), skinKey(BASE_SKIN));
  assert.equal(skinKey(null), skinKey(BASE_SKIN));
});
