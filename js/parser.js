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

  // Find the best (longest) skill keyword in a clause.
  function findTopic(clause, topics, skipped) {
    let best = null;
    for (const t of topics) {
      for (const kw of t.keywords || []) {
        const re = keywordRe(kw);
        if (!re) continue;
        const m = re.exec(clause);
        if (!m) continue;
        const start = m.index + m[1].length;
        const before = clause.slice(Math.max(0, start - 30), start);
        if (NEGATION_RE.test(before)) { if (skipped) skipped.add(t.id); continue; } // "didn't study"
        const len = m[2].length;
        if (!best || len > best.len) best = { topic: t, len };
      }
    }
    return best && best.topic;
  }

  function parse(text, topics) {
    const norm = normalise(text || '');
    const clauses = norm.split(/[.!?;,\n]+|\band\b|\bthen\b|\bafter that\b|\balso\b|\bplus\b/).map(s => s.trim()).filter(Boolean);
    const list = [];
    const skipped = new Set(); // skills mentioned as NOT done ("didn't study")
    let last = null;

    for (const clause of clauses) {
      const topic = findTopic(clause, topics, skipped);
      const minutes = durationMinutes(clause);
      const feeling = feelingOf(clause);

      if (topic) {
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
          list.push(last);
        }
      } else if (last) {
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
    return { activities: list, skipped: [...skipped], mood, source: 'rules' };
  }

  return { parse, keywordRe };
})();
