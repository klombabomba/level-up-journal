/* Tests for the crisis keyword check (js/safety.js).
 * Run: node --test tests/ */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ctx = { LU: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'safety.js'), 'utf8'), ctx, { filename: 'safety.js' });
const { flags } = ctx.LU.Safety;

test('flags entries about suicide or self-harm', () => {
  for (const t of [
    'I want to die',
    "honestly i wanna die today",
    'I keep thinking about suicide',
    'feeling suicidal again',
    'I want to kill myself',
    'I just want to end my life',
    'I wish I was dead',
    'everyone would be better off without me',
    'I cut myself last night',
    'started self-harming again',
    "I don't want to wake up tomorrow",
    'اريد ان اموت',
    'أفكر في الانتحار',
  ]) assert.equal(flags(t), true, t);
});

test('does not flag everyday words', () => {
  for (const t of [
    'studied for 2 hours, the exam is going to kill me lol',
    'my phone is going to die',
    'went running and loved it',
    'sad and tired today, did nothing',
    'played a game where my character died',
    '',
  ]) assert.equal(flags(t), false, t);
});
