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
