/* Tests for the inventory rules (js/inventory.js). Run: node --test tests/ */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console, Math, Date, JSON, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ['config.js', 'parser.js', 'game.js', 'rewards.js', 'economy.js', 'chests.js', 'inventory.js', 'cloud.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), ctx, { filename: f });
const { Inventory, Economy, Store, Cloud, Days } = ctx.LU;
const plain = v => JSON.parse(JSON.stringify(v));

const ITEMS = [
  { id: 'cap', name: 'Cap', slot: 'hat', price: 30 }, { id: 'tophat', name: 'Top hat', slot: 'hat', price: 90 },
  { id: 'crown', name: 'Crown', slot: 'hat', price: 150 }, { id: 'wizard', name: 'Wizard hat', slot: 'hat', price: 90 },
  { id: 'vest', name: 'Vest', slot: 'shirt', price: 40 }, { id: 't-babytee', name: 'Baby tee', slot: 'shirt', price: 30 },
  { id: 'peach', name: 'Peach', slot: 'skin', price: 0 }, { id: 'mint', name: 'Mint', slot: 'skin', price: 80 },
];
const item = id => ITEMS.find(i => i.id === id);
const at = (y, m, d) => new Date(y, m, d, 12).getTime();
const ids = list => plain(list.map(i => i.id));

// Bought a cap, got a crown from a gold chest, won the wizard hat at level 12.
function journal() {
  const s = Store.fresh();
  s.wardrobe.owned = ['cap', 'crown'];
  s.wardrobe.won = { wizard: 12 };
  s.wallet = { since: 1, sinceLevel: 1, peak: 1, logins: [], paid: {}, chests: [{ ts: at(2026, 11, 20), kind: 'gold', id: 'crown', tier: 'epic', price: 1000, dup: false, refund: 0 }] };
  return s;
}

test('the list shows only owned pieces, and the shadows only the others', () => {
  const s = journal();
  assert.deepEqual(ids(Inventory.list(s, ITEMS)), ['wizard', 'crown', 'cap', 't-babytee']);
  assert.deepEqual(ids(Inventory.missing(s, ITEMS)), ['tophat', 'vest']);
  assert.deepEqual(ids(Inventory.list(s, ITEMS, 'skin')), ['peach']);
  assert.deepEqual(ids(Inventory.missing(s, ITEMS, 'skin')), ['mint']);
});

test('sorting: rarity, newest and name', () => {
  const s = journal();
  s.createdDay = Days.key(new Date(at(2026, 10, 1)));
  s.wardrobe.got = { cap: at(2026, 11, 24), wizard: at(2026, 11, 10) };
  assert.deepEqual(ids(Inventory.list(s, ITEMS, 'all', 'newest')), ['cap', 'crown', 'wizard', 't-babytee']);
  assert.deepEqual(ids(Inventory.list(s, ITEMS, 'all', 'name')), ['t-babytee', 'cap', 'crown', 'wizard']);
});

test('each piece knows where it came from', () => {
  const s = journal(), from = id => plain(Inventory.source(s, item(id)));
  assert.deepEqual(from('cap'), { tag: 'Shop', label: 'Shop' });
  assert.deepEqual(from('crown'), { tag: 'Chest', label: 'Gold chest' });
  assert.deepEqual(from('wizard'), { tag: 'Level', label: 'Level 12' });
  assert.deepEqual(from('t-babytee'), { tag: 'Starter', label: 'Starter' });
});

test('a second copy from a chest does not change where the piece came from', () => {
  const s = journal();
  s.wallet.chests.push({ ts: at(2026, 11, 22), kind: 'silver', id: 'cap', dup: true, refund: 100, price: 400 });
  assert.equal(Inventory.source(s, item('cap')).tag, 'Shop');
});

test('dates: a chest piece keeps its real day, an old save gets today once', () => {
  const s = journal(), now = at(2026, 11, 24), day = ts => Days.key(new Date(ts));
  assert.equal(Inventory.gotDay(s, item('cap')), null);            // an old save knows nothing yet, and still works
  assert.equal(Inventory.stamp(s, ITEMS, now), true);
  assert.equal(Inventory.gotDay(s, item('cap')), day(now));
  assert.equal(Inventory.gotDay(s, item('crown')), day(at(2026, 11, 20)));
  assert.equal(Inventory.gotDay(s, item('t-babytee')), s.createdDay);
  assert.equal(Inventory.stamp(s, ITEMS, at(2026, 11, 30)), false);   // later openings change nothing
  assert.equal(Inventory.gotDay(s, item('cap')), day(now));
});

test('the collection count leaves out skin tones', () => {
  assert.deepEqual(plain(Inventory.collection(journal(), ITEMS)), { have: 4, total: 6 });
});

test('two synced devices keep the earliest date of each piece', () => {
  const a = journal(), b = journal();
  a.wardrobe.got = { cap: 500, wizard: 900 }; b.wardrobe.got = { cap: 300, crown: 700 };
  assert.deepEqual(plain(Cloud.merge(a, b).wardrobe.got), { cap: 300, crown: 700, wizard: 900 });
  const old = journal();                                             // the other device has no dates yet
  assert.deepEqual(plain(Cloud.merge(old, a).wardrobe.got), { cap: 500, wizard: 900 });
});

test("today's coins match what the wallet pays, up to the cap", () => {
  const s = Store.fresh(), day = s.createdDay + 30;
  s.wallet = { since: 1, sinceLevel: 1, peak: 1, logins: [], paid: {} };
  s.entries = [{ id: 'a', day, ts: 10, total: 125, activities: [] }, { id: 'b', day: day - 1, ts: 5, total: 90, activities: [] }];
  assert.deepEqual(plain(Economy.today(s, day)), { coins: 12, cap: 20 });
  s.entries = [{ id: 'a', day, ts: 10, total: 900, activities: [] }];
  assert.equal(Economy.today(s, day).coins, 20);
  assert.equal(Economy.breakdown(s).journal, 20);
  assert.equal(Economy.today(s, s.createdDay + 2).cap, 40);          // new players earn double
});

test('hiding from the leaderboard follows the newest settings to the other device', () => {
  const a = journal(), b = journal();
  a.settingsUpdatedAt = 100; a.hideRank = false; b.settingsUpdatedAt = 200; b.hideRank = true;
  assert.equal(Cloud.merge(a, b).hideRank, true);
  b.settingsUpdatedAt = 50;
  assert.equal(Cloud.merge(a, b).hideRank, false);
});
