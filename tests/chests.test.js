/* Tests for item rarity and chests (js/chests.js). Run: node --test tests/ */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console, Math, Date, JSON, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ['config.js', 'parser.js', 'game.js', 'rewards.js', 'economy.js', 'chests.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), ctx, { filename: f });
const { Chests, Economy, Store } = ctx.LU;

// A small shop: 3 common, 2 rare, 1 epic, 1 legendary (a level-up reward piece), plus pieces chests never give.
const ITEMS = [
  { id: 'c1', slot: 'hat', price: 30 }, { id: 'c2', slot: 'hat', price: 40 }, { id: 'c3', slot: 'shirt', price: 55 },
  { id: 'r1', slot: 'hat', price: 60 }, { id: 'r2', slot: 'pants', price: 110 },
  { id: 'e1', slot: 'hat', price: 150 },
  { id: 'wizard', slot: 'hat', price: 90 },
  { id: 'free', slot: 'hat', price: 0 }, { id: 'peach', slot: 'skin', price: 40 }, { id: 't-babytee', slot: 'shirt', price: 30 },
];
Economy.setPrices(id => (ITEMS.find(i => i.id === id) || {}).price || 0);

// A rich journal: `coins` in old-rule coins (entries from before the switch pay 1 per 2 XP).
function rich(coins) {
  const s = Store.fresh();
  s.entries = [{ id: 'old', day: s.createdDay - 1, ts: 1000, total: coins * 2, activities: [] }];
  s.wallet = { since: 2000, sinceLevel: 1, peak: 1, logins: [], paid: {} };
  return s;
}
const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };

test('tiers come from price; level-up pieces are Legendary', () => {
  const t = id => Chests.tierOf(ITEMS.find(i => i.id === id));
  assert.equal(t('c1'), 'common'); assert.equal(t('r1'), 'rare'); assert.equal(t('r2'), 'rare');
  assert.equal(t('e1'), 'epic'); assert.equal(t('wizard'), 'legendary');
  assert.equal(Chests.tierOf({ id: 'x', price: 30, tier: 'unsellable' }), 'unsellable');
});

test('chests never give free pieces, skins or the starter outfit', () => {
  const ids = Chests.pool(ITEMS).map(i => i.id);
  for (const no of ['free', 'peach', 't-babytee']) assert.ok(!ids.includes(no));
});

test('every chest\'s odds add up to 100%', () => {
  for (const c of Chests.CHESTS) assert.equal(Math.round(c.odds.reduce((a, b) => a + b, 0) * 1000) / 1000, 100);
});

test('cannot open a chest without enough coins', () => {
  const s = rich(399);
  assert.equal(Chests.open(s, 'silver', ITEMS), null);
  assert.equal(Economy.balance(s).coins, 399);
});

test('opening costs the chest price and puts the piece in the wardrobe', () => {
  const s = rich(1000);
  const rec = Chests.open(s, 'silver', ITEMS, seq(0, 0));      // roll 0 = Common, first common piece
  assert.equal(rec.tier, 'common'); assert.equal(rec.id, 'c1'); assert.equal(rec.dup, false);
  assert.ok(s.wardrobe.owned.includes('c1'));
  assert.equal(Economy.balance(s).coins, 600);
});

test('a duplicate refunds 25% of the chest price', () => {
  const s = rich(2000);
  s.wardrobe.owned.push('c1'); s.wallet.paid.c1 = { coins: 0, diamonds: 0 };    // already won from a chest
  const rec = Chests.open(s, 'silver', ITEMS, seq(0, 0));
  assert.equal(rec.dup, true); assert.equal(rec.refund, 100);
  assert.equal(Economy.balance(s).coins, 2000 - 400 + 100);
});

test('a tier with no pieces falls to the next lower one', () => {
  const s = rich(5000);
  const rec = Chests.open(s, 'diamond', ITEMS, seq(0.999, 0));  // top roll = Unsellable: none exist
  assert.equal(rec.tier, 'legendary');
});

test('pity: a Legendary or better by the 4th diamond chest', () => {
  const s = rich(20000);
  const tiers = [];
  for (let i = 0; i < 4; i++) tiers.push(Chests.open(s, 'diamond', ITEMS, seq(0, 0)).tier);   // roll 0 = Common
  assert.deepEqual(tiers, ['common', 'common', 'common', 'legendary']);
});

test('odds are fair over many opens', () => {
  const chest = Chests.CHEST.gold, count = {}, N = 100000, have = () => true;
  for (let i = 0; i < N; i++) { const t = Chests.rollTier(chest, Math.random, [], have); count[t] = (count[t] || 0) + 1; }
  Chests.TIERS.forEach((t, i) => assert.ok(Math.abs((count[t.id] || 0) / N * 100 - chest.odds[i]) < 1, t.id));
});

test('sync keeps chests opened on both devices once', () => {
  const a = [{ ts: 1, id: 'c1', kind: 'silver' }, { ts: 2, id: 'r1', kind: 'gold' }];
  const b = [{ ts: 2, id: 'r1', kind: 'gold' }, { ts: 3, id: 'e1', kind: 'gold' }];
  assert.deepEqual([...Chests.merge(a, b).map(c => c.ts)], [1, 2, 3]);
});

test('old chests keep the price they were opened for', () => {
  const s = rich(5000);
  s.wallet.chests = [{ ts: 1, kind: 'gold', id: 'c1', tier: 'common', dup: false, refund: 0 }];   // before prices were stored
  assert.equal(Chests.spent(s.wallet), 2000);
  Chests.open(s, 'silver', ITEMS, seq(0, 0));
  assert.equal(Chests.spent(s.wallet), 2000 + 400);
});
