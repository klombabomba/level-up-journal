/* Tests for skill detection ("I did <skill>") and bad-habit XP.
 * Run: node --test tests/   (Node 20+, no packages needed) */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// Load the browser scripts into a sandbox with a tiny fake window.
const ctx = { console, Math, Date, JSON, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } };
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ['config.js', 'parser.js', 'game.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f), 'utf8'), ctx, { filename: f });
const LU = ctx.LU, { Game, Store } = LU;
// Arrays made inside the sandbox fail deepEqual's prototype check: copy results out as plain JSON.
const plain = v => JSON.parse(JSON.stringify(v));
const Parser = { parse: (t, topics) => plain(LU.Parser.parse(t, topics)) };

// A user's own skill list: no keyword lists, so only names (+ word forms) can match.
const TOPICS = [
  { id: 'study', name: 'Study', difficulty: 4, feel: 3, keywords: [] },
  { id: 'rock-climbing', name: 'Rock climbing', difficulty: 4, feel: 3, keywords: [] },
  { id: 'swimming', name: 'Swimming', difficulty: 4, feel: 3, keywords: [] },
  { id: 'doomscrolling', name: 'Doomscrolling', difficulty: 3, feel: 3, negative: true, keywords: [] },
];
const ids = text => Parser.parse(text, TOPICS).activities.map(a => a.topicId);

test('match: "I did study" finds the Study skill', () => {
  assert.deepEqual(ids('I did study for 2 hours'), ['study']);
  assert.equal(Parser.parse('I did study for 2 hours', TOPICS).activities[0].minutes, 120);
});

test('not listed: no XP, word kept as an untracked idea', () => {
  const r = Parser.parse('I did pottery today', TOPICS);
  assert.deepEqual(r.activities, []);
  assert.deepEqual(r.untracked.map(u => u.name), ['pottery']);
});

test('case and word forms: studying / Studied / STUDIES all map to Study', () => {
  assert.deepEqual(ids('I did some STUDYING.'), ['study']);
  assert.deepEqual(ids("I've done a bit of studied work"), ['study']);
  assert.deepEqual(ids('i practiced studies'), ['study']);
  assert.deepEqual(ids('I went swimming'), ['swimming']);
  assert.deepEqual(ids('I just did 30 minutes of swim'), ['swimming']);
});

test('multi-word skill: "rock climbing" beats a one-word guess', () => {
  assert.deepEqual(ids('I did rock climbing with friends'), ['rock-climbing']);
});

test('bad habit: detected and costs XP', () => {
  const r = Parser.parse('I did doomscrolling for 1 hour', TOPICS);
  assert.deepEqual(r.activities.map(a => a.topicId), ['doomscrolling']);
  const state = Object.assign(Store.fresh(), { topics: TOPICS.map(t => Object.assign({}, t)), xp: 10 });
  const res = Game.addEntry(state, 'I did doomscrolling for 1 hour', LU.Parser.parse('I did doomscrolling for 1 hour', TOPICS));
  const a = res.entry.activities[0];
  assert.ok(a.xp < 0, 'bad habit XP is negative');
  assert.equal(state.topicXp.doomscrolling, a.xp);
  assert.ok(state.xp >= 0, 'total XP never drops below zero');
});

test('no trigger phrase and no keyword: nothing happens', () => {
  const r = Parser.parse('Lovely weather, watched the clouds', TOPICS);
  assert.deepEqual(r.activities, []);
  assert.deepEqual(r.untracked, []);
});

test('false positives filtered: "I did nothing", "I did not study", "I didn\'t study"', () => {
  assert.deepEqual(ids('I did nothing today'), []);
  assert.deepEqual(ids('I did not study'), []);
  assert.deepEqual(ids("I didn't study"), []);
  assert.deepEqual(Parser.parse('I did it!', TOPICS).untracked, []);
});

test('default skills still work through keywords (no trigger needed)', () => {
  const r = Parser.parse('ran 5k then studied 2 hours', LU.DEFAULT_TOPICS);
  assert.deepEqual(r.activities.map(a => a.topicId).sort(), ['running', 'studying']);
});

test('rebuildTotals keeps XP at zero or above with bad habits', () => {
  const state = Object.assign(Store.fresh(), { topics: TOPICS.map(t => Object.assign({}, t)) });
  Game.addEntry(state, 'x', LU.Parser.parse('I did doomscrolling for 3 hours', TOPICS));
  Game.rebuildTotals(state);
  assert.equal(state.xp, 0);
});

// Every skill written in an entry counts, even two in one clause.
const KW = [
  { id: 'guitar', name: 'Guitar', difficulty: 3, feel: 3, keywords: ['guitar'] },
  { id: 'piano', name: 'Piano', difficulty: 3, feel: 3, keywords: ['piano'] },
  { id: 'rock-climbing', name: 'Rock climbing', difficulty: 4, feel: 3, keywords: ['rock climbing'] },
  { id: 'rock', name: 'Rock music', difficulty: 2, feel: 3, keywords: ['rock'] },
];
test('count: two skills in one clause both count', () => {
  assert.deepEqual(Parser.parse('practiced guitar with piano for 1 hour', KW).activities.map(a => a.topicId), ['guitar', 'piano']);
});
test('count: overlapping keywords give the longer skill only', () => {
  assert.deepEqual(Parser.parse('went rock climbing for 2 hours', KW).activities.map(a => a.topicId), ['rock-climbing']);
});

test('no limit: new skills can still be added past 50', () => {
  const s = Store.fresh();
  while (s.topics.length < 60) s.topics.push({ id: 'x' + s.topics.length, name: 'X', keywords: [] });
  assert.ok(Game.makeSkill(s, { name: 'knitting', pose: 'idle' }));
  assert.equal(s.topics.length, 61);
});

// Skill pack: 50 default skills, each with its own animation in js/skills-pack.js or js/sprite.js.
test('defaults: 50 skills, unique ids, every pose has an animation', () => {
  const T = LU.DEFAULT_TOPICS;
  assert.equal(T.length, 50);
  assert.equal(new Set(T.map(t => t.id)).size, 50);
  const art = fs.readFileSync(path.join(__dirname, '..', 'js', 'sprite.js'), 'utf8') + fs.readFileSync(path.join(__dirname, '..', 'js', 'skills-pack.js'), 'utf8');
  for (const t of T) assert.match(art, new RegExp('\\b' + t.pose + ': (\\{ label|A\\()'), t.pose);
});

test('defaults: new keywords find the right skill', () => {
  const p = text => Parser.parse(text, LU.DEFAULT_TOPICS).activities.map(a => a.topicId);
  assert.deepEqual(p('went rock climbing for 2 hours'), ['rockclimbing']);
  assert.deepEqual(p('swam 30 minutes'), ['swimming']);
  assert.deepEqual(p('played basketball for an hour'), ['basketball']);
  assert.deepEqual(p('played football for 90 minutes'), ['football']);
  assert.deepEqual(p('went hiking for 3 hours'), ['hiking']);
  assert.deepEqual(p('baked bread for 1 hour'), ['baking']);
  assert.deepEqual(p('practiced piano for 40 minutes'), ['piano']);
  assert.deepEqual(p('went ice skating for 1 hour'), ['iceskating']);
  assert.deepEqual(p('walked 20 minutes'), ['walking']);
});

test('upgrade: an old journal gets the new skills once', () => {
  const old = plain(Store.fresh());
  old.topics = old.topics.slice(0, 18);
  old.topics.push({ id: 'my-swim', name: 'Swimming', difficulty: 4, feel: 3, keywords: [] });
  delete old.skillPack;
  const up = plain(Store.upgrade(old));
  assert.equal(up.skillPack, 1);
  assert.equal(up.topics.length, 50);
  assert.equal(up.topics.filter(t => t.name === 'Swimming').length, 1);          // theirs kept, no duplicate
  assert.ok(!up.topics.find(t => t.id === 'walking').keywords.includes('hiking')); // moved to Hiking
  const again = plain(Store.upgrade(up));
  assert.deepEqual(again.topics, up.topics);

  const full = plain(Store.fresh());
  full.topics = Array.from({ length: 49 }, (_, i) => ({ id: 'x' + i, name: 'X' + i, keywords: [] }));
  delete full.skillPack;
  assert.equal(Store.upgrade(full).topics.length, 49 + 50);   // its own 49 + all 50 defaults
});

test('leisure (TikTok too) and gaming always cost XP, even in an old journal', () => {
  const old = Store.fresh();
  for (const t of old.topics) if (t.id === 'leisure' || t.id === 'gaming') { delete t.negative; t.difficulty = 0; t.keywords = t.keywords.filter(k => !/tik/.test(k)); }
  const s = Store.upgrade(old);
  for (const text of ['watched tik tok for 2 hours', 'I was on tiktok for 1 hour', 'played video games for 2 hours']) {
    const res = Game.addEntry(s, text, LU.Parser.parse(text, s.topics));
    assert.ok(res.entry.activities.length, text);
    for (const a of res.entry.activities) assert.ok(a.xp < 0, `${text}: ${a.topicId} ${a.xp}`);
  }
});
