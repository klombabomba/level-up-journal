/* =====================================================================
 * Rule-based journal parser (used when Qwen is not available).
 * ---------------------------------------------------------------------
 * How it works:
 *  1. Normalise the text: lowercase, turn phrases like "half an hour",
 *     "an hour and a half", "1h30" into plain "<n> minutes/hours".
 *  2. Split into clauses on . ! ? ; , newlines, "and", "then", "after that".
 *  3. In each clause:
 *       - find the skill keyword with the LONGEST match ("worked out"
 *         beats "worked"), skipping it if a negation ("didn't", "skipped",
 *         "no") appears just before it;
 *       - sum every duration ("2 hours", "30 min", "1.5h");
 *       - look for feeling words ("hard", "fun", ...).
 *  4. A clause with no skill but with a duration / feeling is attached to
 *     the previous skill ("studied math, it took 3 hours and was hard").
 *  5. A skill with no duration gets CONFIG.XP.DEFAULT_MINUTES (flagged).
 *  6. Overall mood = positive / negative / tired word counts.
 *  7. Negated skills are kept in `skipped` so the reply can acknowledge them.
 * Output: { activities:[{topicId, minutes, assumed, feeling}], skipped:[topicId], mood }
 * ===================================================================== */
LU.Parser = (function () {
  const NUM_WORDS = {
    a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8,
    nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30,
    forty: 40, fifty: 50, sixty: 60, ninety: 90, couple: 2, few: 3,
  };
  const NUM = '(\\d+(?:\\.\\d+)?|' + Object.keys(NUM_WORDS).join('|') + ')';
  const DURATION_RE = new RegExp('\\b' + NUM + '\\s*(?:of\\s+)?(hours?|hrs?|hr|h|minutes?|mins?|min|m)\\b', 'g');

  const WORDS = {
    hard: ['hard', 'tough', 'difficult', 'struggle', 'struggled', 'struggling', 'brutal', 'painful', 'challenging', 'exhausting', 'intense', 'boring', 'hated', 'forced'],
    easy: ['easy', 'fun', 'enjoyed', 'loved', 'chill', 'relaxing', 'effortless', 'light'],
    pos: ['happy', 'great', 'good', 'proud', 'awesome', 'amazing', 'productive', 'excited', 'fun', 'loved', 'enjoyed', 'motivated', 'fantastic', 'glad', 'nice', 'accomplished'],
    neg: ['sad', 'bad', 'stressed', 'anxious', 'angry', 'awful', 'terrible', 'upset', 'depressed', 'lonely', 'frustrated', 'sick', 'cried', 'worried', 'hurt'],
    tired: ['tired', 'sleepy', 'lazy', 'exhausted', 'drained', 'meh', 'unmotivated', 'bored', 'burnt', 'burned'],
  };
  const NEGATION_RE = /\b(didn'?t|did not|don'?t|no|not|never|skipped|forgot to|couldn'?t|could not|wasn'?t able to)\b[\w\s]{0,12}$/;

  function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  // keyword "study*" -> prefix match, "study" -> exact word, "worked out" -> exact phrase
  function keywordRe(kw) {
    kw = kw.trim().toLowerCase();
    if (!kw) return null;
    const prefix = kw.endsWith('*');
    const core = escapeRe(prefix ? kw.slice(0, -1) : kw).replace(/\s+/g, '\\s+');
    return new RegExp('(^|[^a-z0-9])(' + core + (prefix ? '[a-z0-9-]*' : '') + ')(?![a-z0-9])', 'i');
  }

  function normalise(text) {
    return (' ' + text.toLowerCase() + ' ')
      .replace(/[’`]/g, "'")
      .replace(/\b(\d+)\s*h\s*(\d{1,2})(?:\s*(?:m|min)\b)?/g, '$1 hours $2 minutes')          // 1h30
      .replace(/\b(an?|one)\s+hour\s+and\s+a\s+half\b/g, '90 minutes')
      .replace(/\b(\d+)\s+hours?\s+and\s+a\s+half\b/g, (m, n) => (Number(n) + 0.5) + ' hours')
      .replace(/\b(\d+)\s+and\s+a\s+half\s+hours?\b/g, (m, n) => (Number(n) + 0.5) + ' hours')
      .replace(/\bhalf\s+an?\s+hour\b|\bhalf\s+hour\b/g, '30 minutes')
      .replace(/\ba\s+quarter\s+of\s+an\s+hour\b/g, '15 minutes')
      .replace(/\ball\s+day\b/g, '6 hours');
  }

  function numberValue(tok) {
    return tok in NUM_WORDS ? NUM_WORDS[tok] : parseFloat(tok);
  }

  function durationMinutes(clause) {
    let total = 0, found = false, m;
    DURATION_RE.lastIndex = 0;
    while ((m = DURATION_RE.exec(clause))) {
      const n = numberValue(m[1]);
      if (!isFinite(n)) continue;
      const unit = m[2];
      // a lone "m" after a number is ambiguous ("5 m" could be meters); accept it.
      total += /^h/.test(unit) ? n * 60 : n;
      found = true;
    }
    return found ? Math.round(total) : null;
  }

  function hasWord(clause, list) {
    return list.some(w => new RegExp('\\b' + escapeRe(w) + '\\b').test(clause));
  }
  function countWords(text, list) {
    return list.reduce((n, w) => n + (text.match(new RegExp('\\b' + escapeRe(w) + '\\b', 'g')) || []).length, 0);
  }

  function feelingOf(clause) {
    if (hasWord(clause, WORDS.hard)) return 'hard';
    if (hasWord(clause, WORDS.easy)) return 'easy';
    return null;
  }

  // Find every skill named in a clause, in the order they appear ("guitar with piano" = both).
  // Each skill keeps its longest keyword hit; where two skills' hits overlap ("rock climbing"
  // vs "rock") the longer one wins, so one word never counts for two skills.
  function findTopics(clause, topics, skipped) {
    const hits = [];
    for (const t of topics) {
      let best = null;
      for (const kw of t.keywords || []) {
        const re = keywordRe(kw);
        if (!re) continue;
        const m = re.exec(clause);
        if (!m) continue;
        const start = m.index + m[1].length;
        const before = clause.slice(Math.max(0, start - 30), start);
        if (NEGATION_RE.test(before)) { if (skipped) skipped.add(t.id); continue; } // "didn't study"
        const len = m[2].length;
        if (!best || len > best.len) best = { topic: t, start, len };
      }
      if (best) hits.push(best);
    }
    hits.sort((a, b) => b.len - a.len);
    const kept = [];
    for (const h of hits) if (!kept.some(k => h.start < k.start + k.len && k.start < h.start + h.len)) kept.push(h);
    return kept.sort((a, b) => a.start - b.start).map(h => h.topic);
  }

  /* ---------- Trigger phrases: "I did <skill>" ----------
   * Catches skills by NAME without every word form in the keyword list:
   *  1. find a trigger ("i did", "i just did", "i've done", "i practiced", "i went");
   *  2. skip filler after it (articles, "some", "a bit of", numbers, "minutes of", "to the");
   *  3. take the next 1-3 words as the candidate and compare it, longest first, to each
   *     skill's name and keywords after stemming both sides ("studying"/"studied" -> "study").
   * No match: no XP. A real-looking word is returned as `untracked`, which the journal
   * only turns into a skill once it shows up on NEW_SKILL.MIN_DAYS different days. */
  const TRIGGER_RE = /\bi\s+(?:(?:just|also|finally|really)\s+)?(?:did|practi[cs]ed|went)\b|\bi\s*'?ve\s+(?:just\s+|also\s+)?(?:done|practi[cs]ed)\b|\bi\s+have\s+(?:just\s+)?done\b/g;
  const FILLER = new Set(['a', 'an', 'the', 'some', 'my', 'this', 'that', 'bit', 'little', 'lot', 'lots', 'of', 'more', 'extra',
    'quick', 'short', 'long', 'few', 'couple', 'good', 'great', 'nice', 'hard', 'easy', 'light', 'today', 'tonight', 'yesterday',
    'again', 'really', 'for', 'to', 'at', 'in', 'on', 'go', 'hours', 'hour', 'hrs', 'hr', 'h', 'minutes', 'minute', 'mins', 'min', 'm', 'and']);
  // Words after a trigger that are not an activity ("I did nothing", "I did it", "I did not ...").
  const NOT_ACTIVITY = new Set(['nothing', 'it', 'not', 'no', 'well', 'ok', 'okay', 'fine', 'everything', 'anything', 'something',
    'stuff', 'things', 'thing', 'so', 'too', 'what', 'all', 'them', 'him', 'her', 'you', 'me', 'myself', 'home', 'out', 'back', 'bed', 'sleep']);
  const IRREGULAR = { ran: 'run', swam: 'swim', drew: 'draw', wrote: 'write', sang: 'sing', rode: 'ride', ate: 'eat', taught: 'teach',
    made: 'make', built: 'build', fought: 'fight', thought: 'think', spoke: 'speak', did: 'do', done: 'do', went: 'go' };

  // Crude English stemmer, applied to BOTH sides so the two forms meet:
  // studies/studied/studying -> study, running -> run, coding/code -> cod, practiced/practice -> practic.
  function stem(w) {
    w = String(w).toLowerCase().replace(/[^a-z0-9]/g, '');
    if (IRREGULAR[w]) return IRREGULAR[w];
    if (w.length > 4 && /ie[sd]$/.test(w)) return w.slice(0, -3) + 'y';
    if (w.length > 5 && w.endsWith('ing')) w = w.slice(0, -3);
    else if (w.length > 4 && w.endsWith('ed')) w = w.slice(0, -2);
    else if (w.length > 3 && /(s|x|z|ch|sh)es$/.test(w)) w = w.slice(0, -2);
    else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) w = w.slice(0, -1);
    if (/([b-df-hj-np-tv-z])\1$/.test(w) && !/(ll|ss|zz|ff)$/.test(w)) w = w.slice(0, -1);
    if (w.length > 3 && w.endsWith('e')) w = w.slice(0, -1);
    return w;
  }
  const stemPhrase = s => String(s).toLowerCase().split(/[\s-]+/).filter(Boolean).map(stem).join(' ');

  // Does the candidate phrase name this skill? Name, keywords, and "word*" prefixes all count.
  function namesTopic(phrase, t) {
    const sp = stemPhrase(phrase);
    for (const kw of [t.name, t.id, ...(t.keywords || [])]) {
      if (!kw) continue;
      const k = String(kw).toLowerCase().trim();
      if (k.endsWith('*')) { if (phrase.startsWith(k.slice(0, -1))) return true; continue; }
      if (stemPhrase(k) === sp) return true;
    }
    return false;
  }

  // { topic } when a trigger names a listed skill, { candidate } for an unknown activity word, or {}.
  function triggerMatch(clause, topics) {
    TRIGGER_RE.lastIndex = 0;
    let m;
    while ((m = TRIGGER_RE.exec(clause))) {
      const words = clause.slice(m.index + m[0].length).split(/[^a-z0-9'-]+/).filter(Boolean);
      let i = 0;
      while (i < words.length && (FILLER.has(words[i]) || /^\d+(\.\d+)?$/.test(words[i]) || words[i] in NUM_WORDS)) i++;
      if (i >= words.length || NOT_ACTIVITY.has(words[i])) continue;
      for (let n = Math.min(3, words.length - i); n >= 1; n--) {          // longest first: "rock climbing" before "rock"
        const phrase = words.slice(i, i + n).join(' ');
        const topic = topics.find(t => namesTopic(phrase, t));
        if (topic) return { topic };
      }
      if (words[i].length >= 3 && /^[a-z-]+$/.test(words[i])) return { candidate: words[i] };
    }
    return {};
  }

  function parse(text, topics) {
    const norm = normalise(text || '');
    const clauses = norm.split(/[.!?;,\n]+|\band\b|\bthen\b|\bafter that\b|\balso\b|\bplus\b/).map(s => s.trim()).filter(Boolean);
    const list = [];
    const skipped = new Set(); // skills mentioned as NOT done ("didn't study")
    const untracked = new Set(); // "I did <word>" where <word> is no listed skill
    let last = null;

    for (const clause of clauses) {
      const found = findTopics(clause, topics, skipped);
      let via = '';
      if (!found.length) {
        const tr = triggerMatch(clause, topics);
        if (tr.topic) { found.push(tr.topic); via = 'trigger'; }
        else if (tr.candidate) untracked.add(tr.candidate);
      }
      const minutes = durationMinutes(clause);
      const feeling = feelingOf(clause);

      for (const topic of found) {
        const existing = list.find(a => a.topicId === topic.id);
        if (existing) {
          if (minutes != null) { existing.minutes = (existing.assumed ? 0 : existing.minutes) + minutes; existing.assumed = false; }
          if (feeling) existing.feeling = feeling;
          last = existing;
        } else {
          last = {
            topicId: topic.id,
            minutes: minutes != null ? minutes : LU.CONFIG.XP.DEFAULT_MINUTES,
            assumed: minutes == null,
            feeling: feeling || 'neutral',
          };
          if (via) last.via = via;          // found by "I did <skill>": the AI path trusts these too
          list.push(last);
        }
      }
      if (!found.length && last) {
        // clause without a skill: enrich the previous one
        if (minutes != null && last.assumed) { last.minutes = minutes; last.assumed = false; }
        if (feeling) last.feeling = feeling;
      }
    }

    const pos = countWords(norm, WORDS.pos), neg = countWords(norm, WORDS.neg), tired = countWords(norm, WORDS.tired);
    let mood = 'neutral';
    if (tired > 0 && tired >= pos && tired >= neg) mood = 'tired';
    else if (neg > pos) mood = 'sad';
    else if (pos > 0) mood = 'happy';

    for (const a of list) skipped.delete(a.topicId);
    return { activities: list, skipped: [...skipped], mood, untracked: [...untracked].slice(0, 4).map(name => ({ name, pose: 'idle' })), source: 'rules' };
  }

  return { parse, keywordRe, stem, triggerMatch };
})();
