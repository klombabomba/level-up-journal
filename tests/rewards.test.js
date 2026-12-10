/* Tests for level rewards (js/rewards.js): a clothes piece after a random 2 to 5 levels.
 * Run: node --test tests/ */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console, Math, Date, JSON, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ['config.js', 'parser.js', 'game.js', 'rewards.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), ctx, { filename: f });
const { Rewards, Store } = ctx.LU;
const plain = v => JSON.parse(JSON.stringify(v));
const fixed = n => () => n;                      // rng that always returns n

test('first reward comes 2 to 5 levels after the current level', () => {
  for (const [r, gap] of [[0, 2], [0.3, 3], [0.6, 4], [0.99, 5]]) {
    const w = { owned: [] };
    assert.equal(Rewards.schedule(w, 4, fixed(r)), 4 + gap);
  }
});

test('schedule does not move a reward that is already set', () => {
  const w = { owned: [], nextReward: 9 };
  assert.equal(Rewards.schedule(w, 7, fixed(0)), 9);
});

test('no piece before the reward level, one piece on it', () => {
  const w = { owned: [], nextReward: 6 };
  assert.deepEqual(plain(Rewards.check(w, 5, fixed(0))), []);
  const got = plain(Rewards.check(w, 6, fixed(0)));
  assert.equal(got.length, 1);
  assert.ok(Rewards.POOL.includes(got[0]));
  assert.equal(w.won[got[0]], 6);
  assert.equal(w.nextReward, 8);
});

test('jumping several levels at once gives every piece on the way', () => {
  const w = { owned: [], nextReward: 3 };
  const got = plain(Rewards.check(w, 9, fixed(0)));      // rewards at 3, 5, 7, 9
  assert.equal(got.length, 4);
  assert.equal(new Set(got).size, 4);
  assert.equal(w.nextReward, 11);
});

test('a piece already won or bought is never given again; all won means nothing more', () => {
  const w = { owned: [Rewards.POOL[0]], nextReward: 1 };
  const got = plain(Rewards.check(w, 200, fixed(0)));
  assert.equal(got.length, Rewards.POOL.length - 1);
  assert.ok(!got.includes(Rewards.POOL[0]));
  assert.deepEqual(plain(Rewards.check(w, 400, fixed(0))), []);
});

test('NEW label: won pieces stay unseen until looked at', () => {
  const w = { owned: [], won: { 't-halo': 5, stars: 8 } };
  assert.deepEqual(plain(Rewards.unseen(w)).sort(), ['stars', 't-halo']);
  Rewards.markSeen(w, 't-halo');
  assert.deepEqual(plain(Rewards.unseen(w)), ['stars']);
});

test('a new journal starts in the starter outfit', () => {
  const s = Store.fresh();
  assert.deepEqual(plain(s.wardrobe.wear), Object.assign({ skin: 'peach' }, plain(Rewards.STARTER)));
});
