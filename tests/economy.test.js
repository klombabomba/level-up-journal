/* Tests for coins and diamonds (js/economy.js). Run: node --test tests/ */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { console, Math, Date, JSON, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ['config.js', 'parser.js', 'game.js', 'economy.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), ctx, { filename: f });
const { Economy, Store, Days } = ctx.LU;
Economy.setPrices(id => ({ hat: 150, tee: 30 })[id] || 0);

const DAY = 86400000;
const T0 = Date.UTC(2026, 0, 1, 12);           // switch time used by most tests
const day0 = Days.key(new Date(T0));
let n = 0;
const entry = (dayOffset, total, ts) => ({ id: 'e' + n++, day: day0 + dayOffset, ts: ts || T0 + dayOffset * DAY + 1000, total, activities: [] });

// A journal created long ago (no new-player double) that switched at T0 on level 1.
function journal(entries = [], extra = {}) {
  const s = Store.fresh();
  s.createdDay = day0 - 100;
  s.entries = entries;
  s.wallet = Object.assign({ since: T0, sinceLevel: 1, peak: 1, logins: [], paid: {} }, extra);
  return s;
}

test('journaling pays 1 coin per 10 XP, at most 20 a day', () => {
  assert.equal(Economy.balance(journal([entry(0, 95)])).coins, 9);
  assert.equal(Economy.balance(journal([entry(0, 150), entry(0, 150)])).coins, 20);
  assert.equal(Economy.balance(journal([entry(0, 300), entry(1, 300)])).coins, 40);
});

test('bad-habit entries never take coins away', () => {
  assert.equal(Economy.balance(journal([entry(0, 100), entry(0, -80)])).coins, 10);
});

test('first 14 days pay double, with a double cap', () => {
  const s = journal([entry(0, 95), entry(1, 500)]);
  s.createdDay = day0;
  assert.equal(Economy.balance(s).coins, 19 + 40);
});

test('coins earned before the switch stay (old rule: 1 per 2 XP, no cap)', () => {
  const s = journal([entry(-5, 400, T0 - 5 * DAY), entry(0, 400)]);
  assert.equal(Economy.balance(s).coins, 200 + 20);
});

test('an old journal keeps exactly the coins it had when it switches', () => {
  const s = Store.fresh();
  s.entries = [entry(-3, 300, T0 - 3 * DAY), entry(-2, 101, T0 - 2 * DAY)];
  s.wardrobe.owned = ['tee'];
  const before = Math.floor(401 / 2) - 30;
  Economy.ensure(s, T0);
  assert.equal(Economy.balance(s).coins, before);
});

test('level-ups pay 2 to 5 coins, the same on every device, once per level', () => {
  for (let l = 2; l < 200; l++) { const c = Economy.levelCoins(l); assert.ok(c >= 2 && c <= 5); }
  const s = journal();
  s.xp = 100000;
  const got = Economy.notePeak(s);
  assert.ok(got.length > 3);
  const coins = Economy.balance(s).coins;
  assert.equal(coins, got.reduce((t, l) => t + Economy.levelCoins(l), 0));
  s.xp = 0; assert.deepEqual([...Economy.notePeak(s)], []);
  s.xp = 100000; assert.deepEqual([...Economy.notePeak(s)], []);       // levelling up again pays nothing
  assert.equal(Economy.balance(s).coins, coins);
});

test('login pays 5 coins once a day', () => {
  const s = journal();
  assert.equal(Economy.login(s, day0), true);
  assert.equal(Economy.login(s, day0), false);
  Economy.login(s, day0 + 1);
  Economy.login(s, day0 - 50);                    // before the switch: nothing
  assert.equal(Economy.balance(s).coins, 10);
});

test('7 journal days in a row pay 50 coins and 1 diamond; 14 pay twice', () => {
  const week = Array.from({ length: 7 }, (_, i) => entry(i, 0));
  assert.deepEqual({ ...Economy.balance(journal(week)) }, { coins: 50, diamonds: 1 });
  const broken = [...week.slice(0, 6), entry(7, 0)];
  assert.deepEqual({ ...Economy.balance(journal(broken)) }, { coins: 0, diamonds: 0 });
  const two = Array.from({ length: 14 }, (_, i) => entry(i, 0));
  assert.deepEqual({ ...Economy.balance(journal(two)) }, { coins: 100, diamonds: 2 });
});

test('diamond price is the coin price / 15, rounded up', () => {
  assert.equal(Economy.diamondPrice(150), 10);
  assert.equal(Economy.diamondPrice(30), 2);
  assert.equal(Economy.diamondPrice(0), 0);
});

test('buy with coins or diamonds, never without enough', () => {
  const week = Array.from({ length: 14 }, (_, i) => entry(i, 200));      // 14 x 20 + 2 x 50 = 380 coins, 2 diamonds
  const s = journal(week);
  assert.equal(Economy.buy(s, 'hat', 150, 'diamonds'), false);           // costs 10 diamonds
  assert.equal(Economy.buy(s, 'tee', 30, 'diamonds'), true);
  assert.deepEqual({ ...Economy.balance(s) }, { coins: 380, diamonds: 0 });
  assert.equal(Economy.buy(s, 'hat', 150, 'coins'), true);
  assert.deepEqual({ ...Economy.balance(s) }, { coins: 230, diamonds: 0 });
  assert.deepEqual([...s.wardrobe.owned], ['tee', 'hat']);
});

test('sync merge: earliest switch wins, logins and purchases are kept from both', () => {
  const a = { since: T0 + 5, sinceLevel: 3, peak: 4, logins: [1, 2], paid: { hat: { coins: 150, diamonds: 0 } } };
  const b = { since: T0, sinceLevel: 2, peak: 6, logins: [2, 3], paid: { tee: { coins: 0, diamonds: 2 } } };
  const m = Economy.merge(a, b);
  assert.equal(m.since, T0); assert.equal(m.sinceLevel, 2); assert.equal(m.peak, 6);
  assert.deepEqual([...m.logins].sort(), [1, 2, 3]);
  assert.deepEqual(Object.keys(m.paid).sort(), ['hat', 'tee']);
  assert.equal(Economy.merge(undefined, b).since, T0);
});

test('grants add coins and diamonds, and sync keeps each grant once', () => {
  const s = journal([], { grants: [{ ts: 5, coins: 10000, note: 'owner' }, { ts: 6, coins: 0, diamonds: 3 }] });
  assert.deepEqual({ ...Economy.balance(s) }, { coins: 10000, diamonds: 3 });
  const m = Economy.merge({ since: T0, sinceLevel: 1, peak: 1, grants: [{ ts: 5, coins: 10000 }] }, { since: T0, sinceLevel: 1, peak: 1, grants: [{ ts: 5, coins: 10000 }, { ts: 9, coins: 50 }] });
  assert.equal(m.grants.length, 2);
});

test('total adds up the pieces Buddy is trying on, coins and diamonds per piece', () => {
  const t = Economy.total(['hat', 'tee']);
  assert.equal(t.coins, 180);
  assert.equal(t.diamonds, 10 + 2);                    // ceil(150/15) + ceil(30/15)
  assert.equal(t.count, 2);
  assert.deepEqual({ ...Economy.total([]) }, { coins: 0, diamonds: 0, count: 0 });
  assert.equal(Economy.total(['hat', 'free-thing', undefined]).count, 1);   // free or empty slots don't count
});
