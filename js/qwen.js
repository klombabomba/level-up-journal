/* =====================================================================
 * AI integration (optional).
 * The page sends only the journal text + skill list to /api/entry. The
 * server (server.js, or the desktop app) builds the prompt from
 * ai-prompt.txt, adds the API key and calls the model. The browser never
 * sees the key. Opened as a plain file, without a key, or after the
 * daily limit, the app falls back to the offline rule-based reader.
 * ===================================================================== */
LU.Qwen = (function () {
  // Anonymous random ID per browser/phone, used only for the daily AI-reply cap.
  function deviceId() {
    let id = null;
    try { id = localStorage.getItem('levelup.device'); } catch (e) { /* storage blocked */ }
    if (!id || !/^[a-f0-9-]{36}$/.test(id)) {
      id = (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16);
      })).toLowerCase();
      try { localStorage.setItem('levelup.device', id); } catch (e) { /* ignore */ }
    }
    return id;
  }

  async function health() {
    if (location.protocol === 'file:') return { ok: false };
    try {
      const r = await fetch('/api/health', { headers: { 'X-Device-Id': deviceId() } });
      const j = await r.json();
      return { ok: !!(j.ai || j.qwen), model: j.model, quota: j.quota || null };
    } catch (e) { return { ok: false }; }
  }

  function extractJson(text) {
    const s = text.indexOf('{'), e = text.lastIndexOf('}');
    if (s < 0 || e < s) throw new Error('No JSON in AI reply');
    return JSON.parse(text.slice(s, e + 1));
  }

  async function parse(text, topics, name) {
    const r = await fetch('/api/entry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Device-Id': deviceId() },
      body: JSON.stringify({ text, name, topics: topics.map(t => ({ id: t.id, name: t.name, keywords: t.keywords.slice(0, 6) })) }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || 'AI HTTP ' + r.status), { status: r.status, quota: j.quota || null });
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
    let mood = ['happy', 'sad', 'tired', 'neutral'].includes(data.mood) ? data.mood : 'neutral';
    // Safety net: if the AI says "neutral" but the entry has clear feeling words, trust the keyword parser.
    if (mood === 'neutral') mood = LU.Parser.parse(text, topics).mood;
    const reply = typeof data.reply === 'string' ? data.reply.slice(0, 600) : '';
    return { activities, mood, reply, source: 'qwen', quota: j.quota || null };
  }

  return { health, parse };
})();
