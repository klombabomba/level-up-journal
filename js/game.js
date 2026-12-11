/* =====================================================================
 * Game logic: days, storage, XP, levels, penalties, character state.
 * Pure-ish functions over a single `state` object (saved to localStorage).
 * ===================================================================== */

/* ---------- Day helpers: a "day" is an integer (local calendar day). ---------- */
LU.Days = {
  key(date) { return Math.floor((date.getTime() - date.getTimezoneOffset() * 60000) / 86400000); },
  label(day, opts) {
    return new Date(day * 86400000).toLocaleDateString(undefined, Object.assign({ timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' }, opts));
  },
};

/* ---------- Storage ---------- */
LU.Store = (function () {
  const C = LU.CONFIG;
  const clone = o => JSON.parse(JSON.stringify(o));

  function fresh() {
    const today = LU.Days.key(new Date());
    return {
      version: 1,
      name: 'Buddy',
      createdDay: today,
      penalizedThrough: today - 1, // last day already checked for a missed entry
      dayOffset: 0,                // test tool: pretend extra days have passed
      xp: 0,
      topicXp: {},
      topics: clone(LU.DEFAULT_TOPICS),
      entries: [],
      missed: [],
      useQwen: true,
      tuning: {},                  // in-app overrides of CONFIG.XP / CONFIG.PENALTY
      // clothes bought (free ones aren't listed) and worn. A new journal starts in the starter outfit
      // (baby tee, jorts, sneakers: LU.Rewards.STARTER, free for everyone).
      wardrobe: { owned: [], wear: { skin: 'peach', shirt: 't-babytee', pants: 't-jorts', shoes: 'sneakers' } },
    };
  }

  function load() {
    try {
      const raw = localStorage.getItem(C.STORAGE_KEY);
      if (raw) return upgrade(Object.assign(fresh(), JSON.parse(raw)));
    } catch (e) { /* storage blocked or corrupt: start fresh */ }
    return wallet(fresh());
  }

  // Skill pack 1 (sports & hobbies): journals made before it get the new default skills once.
  // A skill is skipped when one with the same id or name is already there. Keywords that moved to a new skill (e.g. "hiking" from Walking
  // to Hiking) are taken off the old default skill, but only if that skill still has them.
  // Safe to run again: it does nothing once state.skillPack is set.
  const SKILL_PACK = 1;
  const MOVED = {
    walking: ['hike', 'hiked', 'hiking'],
    music: ['piano', 'sing', 'sang', 'singing'],
    cooking: ['bake', 'baked', 'baking'],
    leisure: ['gaming', 'video games', 'played games'],
  };
  // Leisure and gaming always cost XP, in every journal (old ones too); TikTok counts as leisure.
  const ALWAYS_BAD = ['leisure', 'gaming'], TIKTOK = ['tiktok', 'tiktoks', 'tik tok', 'tik toks'];
  function alwaysBad(state) {
    for (const t of state.topics) {
      if (!ALWAYS_BAD.includes(t.id)) continue;
      t.negative = true; t.tracked = false;
      if (!(t.difficulty >= 1)) t.difficulty = 1;            // difficulty 0 would cost nothing
      if (t.id === 'leisure' && Array.isArray(t.keywords)) for (const k of TIKTOK) if (!t.keywords.includes(k)) t.keywords.push(k);
    }
  }
  // Coins and diamonds (LU.Economy, loaded after this file): every journal gets its wallet on load,
  // so entries written from now on earn by the new rules and older ones keep the coins they gave.
  function wallet(state) {
    if (state && Array.isArray(state.entries) && LU.Economy && LU.Game) LU.Economy.ensure(state);
    return state;
  }
  function upgrade(state) {
    wallet(state);
    if (state && Array.isArray(state.topics)) alwaysBad(state);
    if (!state || (state.skillPack || 0) >= SKILL_PACK || !Array.isArray(state.topics)) return state;
    const ids = new Set(state.topics.map(t => t.id));
    const names = new Set(state.topics.map(t => String(t.name || '').trim().toLowerCase()));
    const added = [];
    for (const d of LU.DEFAULT_TOPICS) {
      if (ids.has(d.id) || names.has(d.name.toLowerCase())) continue;
      added.push(clone(d));
    }
    // Only strip a moved keyword when the skill that now owns it is in the list.
    const owner = { walking: 'hiking', music: ['piano', 'singing'], cooking: 'baking', leisure: 'gaming' };
    const have = new Set([...ids, ...added.map(t => t.id)]);
    for (const t of state.topics) {
      const moved = MOVED[t.id];
      if (!moved || !Array.isArray(t.keywords)) continue;
      const to = [].concat(owner[t.id]);
      if (!to.every(id => have.has(id))) continue;
      t.keywords = t.keywords.filter(k => !moved.includes(k));
    }
    state.topics.push(...added);
    alwaysBad(state);
    state.skillPack = SKILL_PACK;
    return state;
  }

  // Returns false when the browser refused to write (storage full or blocked),
  // so the UI can warn instead of silently losing the entry.
  function save(state) {
    try { localStorage.setItem(C.STORAGE_KEY, JSON.stringify(state)); return true; }
    catch (e) { console.error('Save failed:', e); return false; }
  }

  // Copy in-app tuning onto CONFIG so the rest of the code reads one place.
  const DEFAULTS = { XP: clone(C.XP), PENALTY: clone(C.PENALTY) };
  function applyTuning(state) {
    Object.assign(C.XP, clone(DEFAULTS.XP), (state.tuning && state.tuning.XP) || {});
    Object.assign(C.PENALTY, clone(DEFAULTS.PENALTY), (state.tuning && state.tuning.PENALTY) || {});
  }

  return { fresh, load, save, upgrade, applyTuning, clone, DEFAULTS };
})();

/* ---------- Core rules ---------- */
LU.Game = (function () {
  const C = LU.CONFIG;

  const today = state => LU.Days.key(new Date()) + (state.dayOffset || 0);
  const topicById = (state, id) => state.topics.find(t => t.id === id);
  const journaledDays = state => new Set(state.entries.map(e => e.day));

  /* Level curve: XP to go from L to L+1 = base * L^GROWTH */
  function levelInfo(xp, base) {
    let level = 1, rem = Math.max(0, Math.floor(xp)), need = base;
    while (rem >= need) { rem -= need; level++; need = Math.round(base * Math.pow(level, C.LEVEL.GROWTH)); }
    return { level, into: rem, need, progress: need ? rem / need : 0 };
  }
  const overallLevel = state => levelInfo(state.xp, C.LEVEL.OVERALL_BASE);
  const topicLevel = (state, id) => levelInfo(state.topicXp[id] || 0, C.LEVEL.TOPIC_BASE);

  /* How many sessions of a skill in the RARITY window before `day` */
  function recentSessions(state, topicId, day) {
    const from = day - C.XP.RARITY_WINDOW_DAYS;
    return state.entries.filter(e => e.day >= from && e.day <= day && e.activities.some(a => a.topicId === topicId)).length;
  }

  /* XP for one activity, with a full breakdown for the UI. */
  function activityXp(state, topic, act, day) {
    const X = C.XP;
    const hours = Math.min(Math.max(act.minutes, 0) / 60, X.MAX_HOURS_PER_ACTIVITY);
    const effHours = Math.min(hours, X.DIMINISH_AFTER_HOURS) + Math.max(0, hours - X.DIMINISH_AFTER_HOURS) * X.DIMINISH_FACTOR;
    const diff = X.DIFFICULTY_MULT[topic.difficulty] ?? 1;
    const personal = X.PERSONAL_MULT[topic.feel] ?? 1;
    const feelMult = X.ENTRY_FEELING_MULT[act.feeling] ?? 1;
    const sessions = recentSessions(state, topic.id, day);
    const rule = X.RARITY_RULES.find(r => sessions <= r.maxSessions);
    const rarity = rule ? rule.mult : 1;
    // A bad habit (topic.negative) costs XP: base x hours x difficulty, with no bonuses.
    if (topic.negative) return { xp: -Math.round(X.BASE_PER_HOUR * effHours * diff), hours, effHours, diff, personal: 1, feelMult: 1, rarity: 1, rarityLabel: 'bad habit', negative: true };
    const xp = Math.round(X.BASE_PER_HOUR * effHours * diff * personal * feelMult * rarity);
    return { xp, hours, effHours, diff, personal, feelMult, rarity, rarityLabel: rule ? rule.label : '' };
  }

  /* Preview without saving (used while typing). */
  function preview(state, parsed) {
    const day = today(state);
    return parsed.activities.map(a => {
      const t = topicById(state, a.topicId);
      return t ? Object.assign({}, a, { name: t.name }, activityXp(state, t, a, day)) : null;
    }).filter(Boolean);
  }

  /* Save a journal entry and award XP. Returns the stored entry + level-up info. */
  function addEntry(state, text, parsed) {
    const day = today(state);
    const before = overallLevel(state).level;
    const topicBefore = {};
    const firstToday = !state.entries.some(e => e.day === day);
    const cameBack = firstToday ? missedStreak(state) : 0;

    const activities = [];
    for (const a of parsed.activities) {
      const t = topicById(state, a.topicId);
      if (!t) continue;
      topicBefore[t.id] = topicLevel(state, t.id).level;
      const b = activityXp(state, t, a, day);
      activities.push({ topicId: t.id, minutes: a.minutes, assumed: !!a.assumed, feeling: a.feeling || 'neutral', xp: b.xp, breakdown: b });
    }

    const bonus = firstToday ? C.XP.JOURNAL_BONUS : 0;
    const total = activities.reduce((s, a) => s + a.xp, 0) + bonus;

    state.xp = Math.max(0, state.xp + total);       // bad habits can't push XP below zero
    for (const a of activities) {
      state.topicXp[a.topicId] = (state.topicXp[a.topicId] || 0) + a.xp;
      const t = topicById(state, a.topicId);
      if (a.xp > 0 && t) t.tracked = true; // auto-show skills you actually train
    }

    const entry = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), day, ts: Date.now(), text, mood: parsed.mood || 'neutral',
      source: parsed.source || 'rules', activities, bonus, total, reply: '',
    };
    state.entries.push(entry);

    const after = overallLevel(state).level;
    const topicUps = activities
      .filter(a => topicLevel(state, a.topicId).level > topicBefore[a.topicId])
      .map(a => ({ topicId: a.topicId, level: topicLevel(state, a.topicId).level }));
    entry.reply = parsed.reply || ruleReply(state, entry, cameBack, after > before, parsed.skipped);
    if (parsed.untracked && parsed.untracked.length) entry.untracked = parsed.untracked;
    return { entry, levelUp: after > before ? after : 0, topicUps, cameBack };
  }

  /* Merge a late AI reading into an entry that was scored offline.
   * XP never goes down: per skill keep the higher score, add skills only the
   * AI found, take the AI's reply, and fill in the mood if offline said neutral.
   * Returns null when the entry no longer exists (reset or import meanwhile). */
  function upgradeEntry(state, id, parsed) {
    const entry = state.entries.find(e => e.id === id);
    if (!entry) return null;
    // Score as if this entry were not there yet, like when it was first written (fair rarity bonus).
    const others = Object.assign({}, state, { entries: state.entries.filter(e => e !== entry) });
    const before = overallLevel(state).level;
    let gained = 0;
    for (const a of parsed.activities) {
      const t = topicById(state, a.topicId);
      if (!t) continue;
      const b = activityXp(others, t, a, entry.day);
      const cur = entry.activities.find(x => x.topicId === t.id);
      const delta = b.xp - (cur ? cur.xp : 0);
      if (t.negative ? cur : delta <= 0) continue;   // good skills only go up; a bad habit is added once
      const next = { topicId: t.id, minutes: a.minutes, assumed: false, feeling: a.feeling || 'neutral', xp: b.xp, breakdown: b };
      if (cur) Object.assign(cur, next); else entry.activities.push(next);
      state.topicXp[t.id] = (state.topicXp[t.id] || 0) + delta;
      if (!t.negative) t.tracked = true;
      gained += delta;
    }
    state.xp = Math.max(0, state.xp + gained);
    entry.total += gained;
    if (entry.mood === 'neutral' && parsed.mood) entry.mood = parsed.mood;
    if (parsed.reply) entry.reply = parsed.reply;
    if (parsed.untracked && parsed.untracked.length) entry.untracked = parsed.untracked;
    entry.source = 'qwen';
    delete entry.pendingAi;
    const after = overallLevel(state).level;
    return { entry, gained, levelUp: after > before ? after : 0 };
  }

  /* Consecutive missed days ending yesterday (0 if you journaled today or yesterday). */
  function missedStreak(state) {
    const t = today(state), done = journaledDays(state);
    if (done.has(t)) return 0;
    let n = 0;
    for (let d = t - 1; d >= state.createdDay && !done.has(d); d--) n++;
    return n;
  }

  function journalStreak(state) {
    const t = today(state), done = journaledDays(state);
    let d = done.has(t) ? t : t - 1, n = 0;
    while (done.has(d)) { n++; d--; }
    return n;
  }

  /* Apply penalties for every un-journaled day between the last check and yesterday. */
  function applyPenalties(state) {
    const P = C.PENALTY, t = today(state), done = journaledDays(state), out = [];
    for (let d = Math.max(state.penalizedThrough + 1, state.createdDay); d < t; d++) {
      if (done.has(d)) continue;
      let streak = 1;
      while (d - streak >= state.createdDay && !done.has(d - streak)) streak++;
      const amount = Math.min(P.MAX_PER_DAY, Math.round(P.BASE_XP * (1 + P.ESCALATION * (streak - 1))));
      const lost = Math.min(state.xp, amount);
      state.xp -= lost;
      let topicLoss = 0;
      for (const id of Object.keys(state.topicXp)) {
        const dec = Math.min(state.topicXp[id], P.TOPIC_DECAY_XP);
        state.topicXp[id] -= dec; topicLoss += dec;
      }
      const rec = { day: d, xp: lost, amount, streak, topicLoss };
      state.missed.push(rec); out.push(rec);
    }
    state.penalizedThrough = Math.max(state.penalizedThrough, t - 1);
    return out;
  }

  /* Recompute every total from the entries and missed days, in time order.
   * Used after merging two copies of the journal (cloud sync), so totals are
   * never added twice: the events are the truth, the totals follow from them.
   *  - a missed-day record is dropped if another device wrote an entry that day
   *  - only the first entry of a day keeps the daily journal bonus
   *  - penalties replay with their original amount, capped by the XP you had then */
  function rebuildTotals(state) {
    const P = C.PENALTY;
    state.entries.sort((a, b) => a.ts - b.ts);
    const entryDays = new Set(state.entries.map(e => e.day));
    state.missed = state.missed.filter(m => !entryDays.has(m.day)).sort((a, b) => a.day - b.day);

    const bonusDays = new Set();
    for (const e of state.entries) {
      const actXp = e.activities.reduce((s, a) => s + a.xp, 0);
      if (bonusDays.has(e.day)) e.bonus = 0;
      else if (e.bonus) bonusDays.add(e.day);
      e.total = actXp + (e.bonus || 0);
    }

    const events = [
      ...state.entries.map(e => ({ day: e.day, order: e.ts, e })),
      ...state.missed.map(m => ({ day: m.day, order: Infinity, m })), // a missed day has no entries; end of day
    ].sort((a, b) => (a.day - b.day) || (a.order - b.order));

    let xp = 0;
    const topicXp = {};
    for (const ev of events) {
      if (ev.e) {
        xp = Math.max(0, xp + ev.e.total);
        for (const a of ev.e.activities) topicXp[a.topicId] = (topicXp[a.topicId] || 0) + a.xp;
      } else {
        const m = ev.m;
        m.amount = m.amount != null ? m.amount : m.xp;
        m.xp = Math.min(xp, m.amount);
        xp -= m.xp;
        let loss = 0;
        for (const id of Object.keys(topicXp)) {
          const dec = Math.min(topicXp[id], P.TOPIC_DECAY_XP);
          topicXp[id] -= dec; loss += dec;
        }
        m.topicLoss = loss;
      }
    }
    state.xp = xp;
    state.topicXp = topicXp;
    return state;
  }

  /* Decide pose + face + caption from today's entries / missed days. */
  function characterState(state) {
    const t = today(state);
    const todays = state.entries.filter(e => e.day === t);
    if (todays.length) {
      const agg = {};
      for (const e of todays) for (const a of e.activities) {
        agg[a.topicId] = agg[a.topicId] || { xp: 0, minutes: 0 };
        agg[a.topicId].xp += a.xp; agg[a.topicId].minutes += a.minutes;
      }
      // Buddy acts out the newest entry. With several activities he takes turns doing each one,
      // biggest first. (Falls back to the whole day when the newest entry has no activity.)
      const latest = [...todays].reverse().find(e => e.activities.length);
      const ids = latest
        ? [...latest.activities].sort((x, y) => (y.xp - x.xp) || (y.minutes - x.minutes)).map(a => a.topicId)
        : Object.keys(agg).sort((x, y) => (agg[y].xp - agg[x].xp) || (agg[y].minutes - agg[x].minutes));
      const topics = ids.map(id => topicById(state, id)).filter(Boolean);
      const top = topics[0] || null;
      const poses = [...new Set(topics.map(tp => tp.pose))];
      const pose = poses.length > 1 ? poses : poses[0] || 'idle';
      const mood = todays[todays.length - 1].mood;
      const moodFace = { happy: 'smile', sad: 'sad', tired: 'lazy' }[mood];
      // 'auto' = each animation's own face (used while he takes turns).
      const face = moodFace || (Array.isArray(pose) ? 'auto' : C.POSE_DEFAULT_FACE[pose] || LU.Sprite.defaultFace(pose));
      const caption = !top ? `Journaled today · mood ${mood}`
        : topics.length > 1 ? `Today: ${topics.map(tp => tp.name).join(' + ')} · mood ${mood}`
        : `Today: ${top.name} · ${fmtMinutes(agg[top.id].minutes)} · mood ${mood}`;
      return { pose, face, caption, say: todays[todays.length - 1].reply, reply: true, alert: false };
    }
    const missed = missedStreak(state);
    const CH = C.CHARACTER;
    if (missed >= CH.SLEEP_AFTER_MISSED)
      return { pose: 'sleep', face: 'sleep', alert: true, caption: `${missed} days without a journal entry`, say: `Zzz… ${missed} days without you. Write something to wake me up!` };
    if (missed >= CH.SAD_AFTER_MISSED)
      return { pose: 'lazy', face: 'sad', alert: true, caption: `Missed ${missed} day${missed > 1 ? 's' : ''} · losing XP`, say: `You skipped ${missed === 1 ? 'yesterday' : missed + ' days'}… I lost XP. Tell me what you did today?` };
    // No entry yet today: Buddy cycles through every animation until you write one.
    return { pose: 'showcase', face: 'auto', alert: false, caption: 'Waiting for today\'s entry', say: 'Hey! What did you do today? Write it in the journal.' };
  }

  /* Short in-character reply when the AI is not used.
   * Talks like a friend: reacts to the feeling first, stays short,
   * and never hands out tips or plans (the XP numbers are shown elsewhere). */
  const pick = list => list[Math.floor(Math.random() * list.length)];
  function ruleReply(state, entry, cameBack, leveled, skipped) {
    const parts = [];
    const nameOf = id => ((topicById(state, id) || {}).name || id).toLowerCase();
    const best = entry.activities.filter(a => a.xp > 0).sort((a, b) => b.xp - a.xp)[0];
    const worst = entry.activities.filter(a => a.xp < 0).sort((a, b) => a.xp - b.xp)[0];
    const missedOne = skipped && skipped.length ? nameOf(skipped[0]) : '';

    if (cameBack) parts.push(pick(['There you are! I missed you.', 'Hey, you\'re back. I missed you.']));

    // 1. The feeling comes first.
    if (entry.mood === 'sad') parts.push(pick(['Aw, sounds like a heavy day.', 'That sounds rough. I\'m glad you told me.', 'Sorry today felt like that.']));
    else if (entry.mood === 'tired' && !best) parts.push(missedOne
      ? pick([`Some days the ${missedOne} just doesn't happen, and that's okay.`, `Ugh, those lazy days. Skipping ${missedOne} once doesn't undo you.`])
      : pick(['One of those slow days, huh. That happens.', 'Lazy days happen to everyone, honestly.']));
    else if (entry.mood === 'tired') parts.push(pick(['You sound wiped.', 'Tired but you still showed up.']));
    else if (missedOne && !best) parts.push(pick([`No ${missedOne} today? That's alright, tomorrow's a new page.`, `Okay, a day off from ${missedOne}. It happens.`]));

    // 2. Then a little reaction to what they did, if anything.
    if (best) {
      const n = nameOf(best.topicId);
      if (best.feeling === 'hard') parts.push(pick([`And you still pushed through the ${n}. Proud of you.`, `${cap(n)} was tough and you did it anyway.`]));
      else if (best.breakdown.rarity > 1) parts.push(pick([`Ooh, ${n}! Love to see it.`, `Some ${n} today, nice.`]));
      else if (entry.mood === 'happy') parts.push(pick([`Love this. ${cap(n)} looks good on you.`, `A good ${n} day!`]));
      else parts.push(pick([`Nice, ${fmtMinutes(best.minutes)} of ${n}.`, `${cap(n)} done. Good stuff.`]));
    } else if (!parts.length) {
      parts.push(pick(['Thanks for telling me about your day.', 'I\'m listening. Thanks for writing.']));
    }

    if (worst) {
      const n = nameOf(worst.topicId);
      parts.push(pick([`The ${n} cost us ${-worst.xp} XP though. Tomorrow's a fresh page.`, `Hmm, ${n}: that's ${-worst.xp} XP gone. We'll win it back.`]));
    }
    if (leveled) parts.push('We leveled up!');
    return parts.join(' ');
  }
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);

  function fmtMinutes(min) {
    if (min < 60) return `${min} min`;
    const h = Math.floor(min / 60), m = min % 60;
    return m ? `${h}h ${m}m` : `${h}h`;
  }

  /* ---------- What the AI remembers ----------
   * A few short lines built from the journal, sent with each entry so the reply can
   * feel personal (streak, skills, recent days). Excludes the entry being sent. */
  function memory(state, excludeId) {
    const t = today(state), lines = [];
    const past = state.entries.filter(e => e.id !== excludeId).sort((a, b) => b.ts - a.ts);
    if (!past.length) return lines;
    const days = journaledDays(state).size, streak = journalStreak(state);
    lines.push(`Journaled on ${days} day${days === 1 ? '' : 's'} so far; current streak ${streak} day${streak === 1 ? '' : 's'} in a row.`);
    const skills = state.topics.filter(tp => (state.topicXp[tp.id] || 0) > 0)
      .sort((a, b) => (state.topicXp[b.id] || 0) - (state.topicXp[a.id] || 0)).slice(0, 6)
      .map(tp => `${tp.name} level ${topicLevel(state, tp.id).level}`);
    if (skills.length) lines.push(`Their skills, strongest first: ${skills.join(', ')}.`);
    const moods = past.slice(0, 7).map(e => e.mood).filter(m => m && m !== 'neutral');
    if (moods.length >= 3) {
      const count = {}; for (const m of moods) count[m] = (count[m] || 0) + 1;
      const [top, n] = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
      if (n >= 3) lines.push(`Mood in recent entries: often ${top}.`);
    }
    const idea = skillIdea(state, 1);
    if (idea) lines.push(`Keeps mentioning ${idea.name} (${idea.days} days).`);
    for (const e of past.slice(0, 6)) {
      const ago = t - e.day, when = ago <= 0 ? 'Earlier today' : ago === 1 ? 'Yesterday' : `${ago} days ago`;
      const did = e.activities.map(a => `${(topicById(state, a.topicId) || {}).name || a.topicId} ${fmtMinutes(a.minutes)}`).join(', ');
      const text = e.text.replace(/\s+/g, ' ').slice(0, 120) + (e.text.length > 120 ? '…' : '');
      lines.push(`${when}, mood ${e.mood}: "${text}"${did ? ` (${did})` : ''}`);
    }
    return lines;
  }

  /* ---------- New skills from what you keep doing ----------
   * The AI lists activities that fit no skill (entry.untracked). The one mentioned on the
   * most different days becomes a skill once it reaches NEW_SKILL.MIN_DAYS. Names already
   * covered by a skill, or turned into one before (state.autoSkills), are skipped. */
  const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  function skillIdea(state, minDays = C.NEW_SKILL.MIN_DAYS) {
    const done = new Set((state.autoSkills || []).map(norm));
    const covered = name => state.topics.some(tp => norm(tp.name) === name || tp.id === name.replace(/ /g, '-')
      || (tp.keywords || []).some(k => norm(k.replace(/\*$/, '')) === name));
    const seen = {};
    for (const e of state.entries) for (const u of e.untracked || []) {
      const name = norm(u.name);
      if (!name || name.length > 30 || done.has(name)) continue;
      const s = seen[name] = seen[name] || { name, days: new Set(), poses: {} };
      s.days.add(e.day);
      if (u.pose) s.poses[u.pose] = (s.poses[u.pose] || 0) + 1;
    }
    const best = Object.values(seen).filter(s => s.days.size >= minDays && !covered(s.name))
      .sort((a, b) => b.days.size - a.days.size)[0];
    if (!best) return null;
    const pose = Object.entries(best.poses).sort((a, b) => b[1] - a[1])[0];
    return { name: best.name, days: best.days.size, pose: pose ? pose[0] : 'idle' };
  }
  // Turn an idea into a skill and return it (there is no limit on how many skills there are).
  function makeSkill(state, idea) {
    const name = idea.name.replace(/\b\w/g, ch => ch.toUpperCase());
    let id = idea.name.replace(/ /g, '-').slice(0, 30) || 'skill';
    while (state.topics.some(tp => tp.id === id)) id += '-2';
    const topic = { id, name, difficulty: 3, feel: 3, pose: idea.pose, tracked: true, basis: 'Learned from your journal', keywords: [idea.name] };
    state.topics.push(topic);
    state.autoSkills = [...(state.autoSkills || []), idea.name];
    return topic;
  }

  return {
    today, topicById, levelInfo, overallLevel, topicLevel, activityXp, preview, addEntry, upgradeEntry, rebuildTotals,
    applyPenalties, missedStreak, journalStreak, characterState, fmtMinutes, journaledDays, memory, skillIdea, makeSkill,
  };
})();
