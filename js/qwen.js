/* =====================================================================
 * AI integration (optional).
 * The page sends only the journal text + skill list to /api/entry. The
 * server (server.js, or the desktop app) builds the prompt from
 * ai-prompt.txt, adds the API key and calls the model. The browser never
 * sees the key. Opened as a plain file, without a key, or after the
 * daily limit, the app falls back to the offline rule-based reader.
 * Connection state and the device ID live in net.js.
 * ===================================================================== */
LU.Qwen = (function () {
  function extractJson(text) {
    const s = text.indexOf('{'), e = text.lastIndexOf('}');
    if (s < 0 || e < s) throw new Error('No JSON in AI reply');
    return JSON.parse(text.slice(s, e + 1));
  }

  // Why a call failed, so the outbox knows whether to retry:
  //   network - never reached the server (retry later)   server - AI/host error (retry later)
  //   rate    - sent too fast (retry in a few seconds)   quota  - daily replies used up
  //   bad     - the server rejected the entry (never retry)
  function failKind(status, error) {
    if (status === 429) return error === 'slow down' ? 'rate' : 'quota';
    if (status === 400 || status === 413) return 'bad';
    return 'server';
  }

  // Keywords sent per skill (server.js MAX_KEYWORDS reads the same number of them).
  const KEYWORDS_SENT = 12;

  // Hard cap so a dead connection never leaves a request hanging forever.
  const MAX_WAIT_MS = 75000;

  // memory: short lines about the journal so far (LU.Game.memory), so the reply can be personal.
  async function parse(text, topics, name, memory) {
    const t0 = performance.now();
    let r;
    try {
      r = await LU.Net.timedFetch(LU.API_BASE + '/api/entry', {
        method: 'POST',
        headers: Object.assign({ 'Content-Type': 'application/json', 'X-Device-Id': LU.Net.deviceId() }, await LU.Net.authHeaders()),
        body: JSON.stringify({ text, name, memory: memory || [], topics: topics.map(t => Object.assign({ id: t.id, name: t.name, keywords: (t.keywords || []).slice(0, KEYWORDS_SENT) }, t.negative ? { negative: true } : {})) }),
      }, MAX_WAIT_MS);
    } catch (e) {
      LU.Net.unreachable();
      throw Object.assign(new Error('Network: ' + e.message), { kind: 'network' });
    }
    // The AI's thinking time is part of this, so only count fast-ish answers as a network signal.
    const ms = performance.now() - t0;
    LU.Net.reachable(ms < 10000 ? ms / 2 : null, r.ok);
    const j = await r.json().catch(() => ({}));
    LU.Net.setQuota(j.quota);
    if (!r.ok) throw Object.assign(new Error(j.error || 'AI HTTP ' + r.status), { status: r.status, kind: failKind(r.status, j.error), quota: j.quota || null });
    const data = extractJson(j.content);

    // Validate everything coming back from the model.
    const ids = new Set(topics.map(t => t.id));
    const seen = {};
    const activities = [];
    for (const a of Array.isArray(data.activities) ? data.activities : []) {
      if (!a || !ids.has(a.topic)) continue;
      const minutes = Math.max(1, Math.min(720, Math.round(Number(a.minutes) || 30)));
      const feeling = ['hard', 'easy', 'neutral'].includes(a.feeling) ? a.feeling : 'neutral';
      if (seen[a.topic]) { seen[a.topic].minutes += minutes; continue; }
      seen[a.topic] = { topicId: a.topic, minutes, assumed: false, feeling };
      activities.push(seen[a.topic]);
    }
    // Same "I did <skill>" rule as offline: an explicit trigger-phrase hit the AI left out is added,
    // so a skill named that way (good or bad habit) scores the same online and offline.
    const rules = LU.Parser.parse(text, topics);
    for (const a of rules.activities) if (a.via === 'trigger' && !seen[a.topicId]) { seen[a.topicId] = a; activities.push(a); }
    let mood = ['happy', 'sad', 'tired', 'neutral'].includes(data.mood) ? data.mood : 'neutral';
    // Safety net: if the AI says "neutral" but the entry has clear feeling words, trust the keyword parser.
    if (mood === 'neutral') mood = rules.mood;
    const reply = typeof data.reply === 'string' ? data.reply.slice(0, 600) : '';
    // Things they did that fit no skill yet: candidates for a new skill (see LU.Game.skillIdea).
    const untracked = (Array.isArray(data.untracked) ? data.untracked : []).slice(0, 4)
      .map(u => ({
        name: String((u && u.name) || u || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30),
        pose: u && LU.Sprite.has(u.pose) ? u.pose : 'idle',
      }))
      .filter(u => u.name && u.name.split(' ').length <= 3);
    const crisis = data.crisis === true;   // the AI read suicide/self-harm in the entry (js/safety.js shows help)
    return { activities, mood, reply, untracked, crisis, source: 'qwen', quota: j.quota || null };
  }

  return { parse };
})();
