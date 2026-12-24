/* =====================================================================
 * UI wiring: renders state, handles the journal, tables and settings.
 * ===================================================================== */
(function () {
  // A page from an older version with this newer code (the offline copy was updated halfway through
  // loading): a script this code needs is missing. Load the page again, once, to get one whole version.
  if (!LU.Rewards || !LU.Sprite) {
    let tried = false;
    try { tried = sessionStorage.getItem('levelup.reloaded') === '1'; sessionStorage.setItem('levelup.reloaded', '1'); } catch (e) { tried = true; }
    if (!tried) { location.reload(); return; }
  }
  try { sessionStorage.removeItem('levelup.reloaded'); } catch (e) { /* ignore */ }
  const C = LU.CONFIG, G = LU.Game;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const FACE_NAMES = { neutral: 'Neutral', smile: 'Smiling', sad: 'Sad', lazy: 'Lazy', sleep: 'Asleep', effort: 'Effort', focus: 'Focused', calm: 'Calm', talk: 'Talking', shock: 'Shocked', dizzy: 'Dizzy' };
  const SKILL_COLORS = ['#ff9f43', '#4fc3f7', '#ab47bc', '#66bb6a', '#ef5350', '#ffca28', '#26a69a', '#8d6e63'];
  // Each skill's own colour: the first eight from the list, then evenly spread hues (up to 50 skills).
  const skillColor = i => i < SKILL_COLORS.length ? SKILL_COLORS[i] : `hsl(${Math.round((i * 137.5) % 360)} 55% 52%)`;

  let state = LU.Store.load();
  let syncTimer = null, syncing = null, syncAgain = false, syncError = '', acctName = null;   // cloud sync (see syncNow)
  LU.Store.applyTuning(state);
  let lastResult = null;

  // Writes can fail (storage full or blocked). Say so loudly, once per session.
  let warnedSave = false;
  // Settings changes are stamped with a time, so cloud sync knows which device changed them last.
  const settingsSig = () => JSON.stringify([state.name, state.topics, state.tuning, state.useQwen, state.autoSkills, !!state.hideRank]);
  let lastSettingsSig = settingsSig();

  // Signed in with a chosen username: that username IS the character's name, and it can't be changed.
  // Cached on the device ({ id, username, chosen }) so the lock also holds offline.
  const PROFILE_KEY = 'levelup.profile';
  let profile = null;
  try { profile = JSON.parse(localStorage.getItem(PROFILE_KEY)); } catch (e) { /* ignore */ }
  function setProfile(p) {
    profile = p;
    try { if (p) localStorage.setItem(PROFILE_KEY, JSON.stringify(p)); else localStorage.removeItem(PROFILE_KEY); } catch (e) { /* ignore */ }
  }
  const myProfile = () => (profile && LU.Cloud.signedIn() && profile.id === LU.Cloud.userId() ? profile : null);
  const lockedName = () => { const p = myProfile(); return p && p.chosen ? p.username : null; };

  function save(opts) {
    const locked = lockedName();
    if (locked) state.name = locked;
    const sig = settingsSig();
    if (sig !== lastSettingsSig) { state.settingsUpdatedAt = Date.now(); lastSettingsSig = sig; }
    const ok = LU.Store.save(state);
    if (!ok && !warnedSave) {
      warnedSave = true;
      alert('Your journal could not be saved on this device (storage is full or blocked). Use Settings > Export to keep a copy, then free some space.');
    }
    if (!(opts && opts.fromSync)) scheduleSync();
    return ok;
  }
  // Another tab may have saved since we loaded: always start a change from the stored copy.
  function fresh() { state = LU.Store.load(); LU.Store.applyTuning(state); lastSettingsSig = settingsSig(); return state; }
  const signed = n => (n < 0 ? '−' + -n : '+' + n);         // +12 / −12
  const pendingCount = () => state.entries.filter(e => e.pendingAi).length;

  /* ---------------- Rendering ---------------- */
  let tumble = null;                     // Buddy thrown around: see say() under Ragdoll reactions
  const REPLY_MS = 20000;
  let bubbleText = null, bubbleGone = false, bubbleTimer;
  /* The header's avatar is Buddy's own head, in what he wears now (skin, hair, hat, glasses):
   * drawn on his game pixels, cropped to the head, and redrawn when the outfit changes. */
  function headPicture(wear) {
    const k = 4, cv = document.createElement('canvas'); cv.width = 24 * k; cv.height = 40 * k;
    LU.Sprite.renderOutfit(cv, wear, {});
    const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data, neck = 23 * k;
    let top = neck, left = cv.width, right = 0;
    for (let y = 0; y < neck; y++) for (let x = 0; x < cv.width; x++) if (d[(y * cv.width + x) * 4 + 3]) {
      top = Math.min(top, y); left = Math.min(left, x); right = Math.max(right, x + 1);
    }
    if (right <= left) return '';
    const side = Math.max(right - left, neck + 2 * k - top) + 2 * k;          // square, a pixel of room around
    const out = document.createElement('canvas'); out.width = out.height = side;
    const oc = out.getContext('2d'); oc.imageSmoothingEnabled = false;
    oc.drawImage(cv, Math.round((left + right - side) / 2), top - k, side, side, 0, 0, side, side);
    return out.toDataURL();
  }
  let avatarKey = '';
  function renderAvatar() {
    const img = $('.hud .avatar'), wear = (state.wardrobe && state.wardrobe.wear) || {};
    const key = JSON.stringify(wear);
    if (!img || key === avatarKey) return;
    avatarKey = key;
    const src = headPicture(wear);
    if (src) img.src = $('#profileAvatar').src = src;              // the profile shows it too
  }
  // The avatar is as tall as the level box beside it, and square.
  if ('ResizeObserver' in window) new ResizeObserver(() => {
    const lv = $('.hud .hud-level'), img = $('.hud .avatar');
    if (lv && img && lv.offsetHeight) img.style.width = img.style.height = lv.offsetHeight + 'px';
  }).observe($('.hud .hud-level'));

  function renderCharacter() {
    const cs = G.characterState(state);
    LU.Sprite.setOutfit(state.wardrobe && state.wardrobe.wear);
    renderAvatar();
    LU.Sprite.set(cs.pose, cs.face, cs.alert);
    $('#status').textContent = cs.pose === 'showcase'
      ? `Showing off every move — ${cs.caption}`
      : `${LU.Sprite.label(cs.pose)}${cs.face === 'auto' ? '' : ' · ' + (FACE_NAMES[cs.face] || cs.face)} — ${cs.caption}`;
    $('#status').classList.toggle('alert', cs.alert);
    // The AI's reply to today's entry goes away by itself after REPLY_MS; it comes back
    // only when there is a new message to say.
    const text = cs.say || '';
    if (text !== bubbleText) {
      bubbleText = text; bubbleGone = false; clearTimeout(bubbleTimer);
      if (cs.reply && text) bubbleTimer = setTimeout(() => { bubbleGone = true; if (!tumble) $('#bubble').hidden = true; }, REPLY_MS);
    }
    if (!tumble) {                                             // while he's thrown around he only shouts about that
      $('#bubble').textContent = text;
      $('#bubble').hidden = !text || bubbleGone;
      placeBubble();
    }
    $('#charName').textContent = state.name;
  }

  function renderLevel() {
    const L = G.overallLevel(state);
    $('#lvNum').textContent = L.level;
    $('#xpText').textContent = `${L.into} / ${L.need} XP`;
    $('#xpFill').style.width = (L.progress * 100).toFixed(1) + '%';
  }

  function renderDays() {
    const t = G.today(state), done = G.journaledDays(state);
    const missed = new Map(state.missed.map(m => [m.day, m]));
    let html = '';
    for (let d = t - 13; d <= t; d++) {
      let cls = 'before', tip = LU.Days.label(d);
      if (done.has(d)) { cls = 'done'; tip += ' · journaled'; }
      else if (missed.has(d)) { cls = 'miss'; tip += ` · missed −${missed.get(d).xp} XP`; }
      else if (d === t) { cls = 'today'; tip += ' · today'; }
      else if (d >= state.createdDay) { cls = 'miss'; tip += ' · missed'; }
      html += `<span class="day ${cls}" title="${esc(tip)}">${LU.Days.label(d, { weekday: 'narrow', month: undefined, day: undefined })}</span>`;
    }
    $('#days').innerHTML = html;
    const s = G.journalStreak(state), m = G.missedStreak(state);
    $('#streakInfo').textContent = m ? `· ${m} missed in a row` : `· streak ${s} day${s === 1 ? '' : 's'}`;
    $('#streakInfo').classList.toggle('bad', !!m);
  }

  function renderTopics() {
    // Only skills you have really done, the ones with XP. A skill only named in an entry, or that
    // earned nothing (0 minutes, a guess the AI took back), stays hidden until you do it.
    const shown = state.topics.filter(t => !t.negative && (state.topicXp[t.id] || 0) > 0).sort((a, b) => (state.topicXp[b.id] || 0) - (state.topicXp[a.id] || 0));
    const recent = new Set(lastResult ? lastResult.entry.activities.map(a => a.topicId) : []);
    $('#topicList').innerHTML = shown.map((t) => {
      const L = G.topicLevel(state, t.id);
      const color = skillColor(state.topics.indexOf(t));
      return `<li class="${recent.has(t.id) ? 'flash' : ''}" style="--skill:${color}">
        <canvas class="t-pic" width="160" height="112" data-pose="${esc(t.pose || '')}" aria-hidden="true"></canvas>
        <span class="t-name">${esc(t.name)}</span>
        <span class="t-lv">LV ${L.level}</span>
        <div class="bar small"><div class="bar-fill" style="width:${(L.progress * 100).toFixed(1)}%;background:${color}"></div></div>
        <span class="t-xp">${L.into}/${L.need}</span>
      </li>`;
    }).join('') || '<li class="muted">No skills yet. Write an entry and the skills you did show up here.</li>';
    // Bring the skill you just trained into the one-row window.
    const ul = $('#topicList'), hit = ul.querySelector('li.flash');
    if (hit) ul.scrollTop = hit.offsetTop;
    updateSkillsCount();
    drawSkillPics(true);
  }

  /* Skill cards: each row shows Buddy doing that skill's own animation in its own room
   * (LU.Sprite.renderPose; an unknown pose falls back to idle). Only the rows in view are
   * drawn, about 10 times a second, and nothing runs while Home is hidden. With reduced
   * motion each picture is drawn once and stays still. */
  const stillMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let picTimer = null;
  function drawSkillPics(all) {
    const ul = $('#topicList'), top = ul.scrollTop, h = ul.clientHeight;
    for (const cv of ul.querySelectorAll('canvas.t-pic')) {
      const li = cv.parentElement, inView = li.offsetTop < top + h && li.offsetTop + li.offsetHeight > top;
      if (!all && !inView) continue;
      LU.Sprite.renderPose(cv, cv.dataset.pose, { t: stillMotion.matches ? 0 : performance.now() });
    }
  }
  function tickSkillPics() {
    const ul = $('#topicList');
    if (!document.hidden && ul.offsetParent && !stillMotion.matches) drawSkillPics(false);
    picTimer = setTimeout(tickSkillPics, 100);
  }

  // "2 / 6 ▼" under the Skills title: where you are in the list, and that more is below.
  function updateSkillsCount() {
    const ul = $('#topicList'), rows = ul.querySelectorAll('li:not(.muted)'), n = rows.length;
    if (n < 2 || !rows[0].offsetHeight) { $('#skillsCount').textContent = ''; return; }
    const i = Math.min(n, Math.round(ul.scrollTop / rows[0].offsetHeight) + 1);
    $('#skillsCount').textContent = `${i} / ${n}${i < n ? ' ▼ scroll' : ' ▲'}`;
  }

  // Diary date tag: month over the day number, like a size label sewn on the left of each entry.
  const dateTag = d => `<span class="h-tag">${LU.Days.label(d, { weekday: undefined, day: undefined })}<b>${LU.Days.label(d, { weekday: undefined, month: undefined })}</b></span>`;
  function renderHistory() {
    const items = [
      ...state.entries.map(e => ({ kind: 'entry', day: e.day, ts: e.ts, e })),
      ...state.missed.map(m => ({ kind: 'miss', day: m.day, ts: 0, m })),
    ].sort((a, b) => (b.day - a.day) || (b.ts - a.ts)).slice(0, 80);

    $('#history').innerHTML = items.map(it => {
      if (it.kind === 'miss') {
        return `<li class="miss">${dateTag(it.day)}<div class="h-date">${LU.Days.label(it.day, { month: undefined, day: undefined })}</div>
          <div>Missed day — no entry. <b>−${it.m.xp} XP</b>${it.m.topicLoss ? `, skills −${it.m.topicLoss}` : ''} (${it.m.streak} in a row)</div></li>`;
      }
      const e = it.e;
      const chips = e.activities.map(a => {
        const t = G.topicById(state, a.topicId);
        return `<span class="chip">${esc(t ? t.name : a.topicId)} · ${G.fmtMinutes(a.minutes)} · ${signed(a.xp)}</span>`;
      }).join('') + (e.bonus ? `<span class="chip">Daily bonus · ${signed(e.bonus)}</span>` : '');   // so the chips add up to the total
      return `<li>${dateTag(e.day)}<div class="h-date">${LU.Days.label(e.day, { month: undefined, day: undefined })} · ${new Date(e.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          <span class="h-xp${e.total < 0 ? ' neg' : ''}">${signed(e.total)} XP</span></div>
        <p class="h-text">${esc(e.text)}</p>
        <div class="chips">${chips}</div>
        ${e.reply ? `<p class="h-reply">${esc(state.name)}: “${esc(e.reply)}”</p>` : ''}
        ${e.pendingAi ? `<p class="h-pending">Saved offline. ${esc(state.name)} will read this and reply when you're back online.</p>` : ''}</li>`;
    }).join('') || '<li class="muted">Your diary is empty. Write your first entry above.</li>';
  }

  function renderTable() {
    const opts = (n, from, sel) => Array.from({ length: n }, (_, i) => i + from).map(v => `<option ${v === sel ? 'selected' : ''}>${v}</option>`).join('');
    $('#topicRows').innerHTML = state.topics.map((t, i) => `
      <tr data-i="${i}">
        <td><input data-f="name" value="${esc(t.name)}" aria-label="Skill name"><input data-f="basis" class="basis" value="${esc(t.basis || '')}" aria-label="Basis"></td>
        <td><textarea data-f="keywords" rows="2" aria-label="Keywords">${esc(t.keywords.join(', '))}</textarea></td>
        <td><select data-f="difficulty" aria-label="Difficulty">${opts(6, 0, t.difficulty)}</select></td>
        <td><select data-f="feel" aria-label="How hard for me">${opts(5, 1, t.feel)}</select></td>
        <td><select data-f="pose" aria-label="Pose">${LU.Sprite.POSES.map(p => `<option value="${p}" ${p === LU.Sprite.resolve(t.pose) ? 'selected' : ''}>${LU.Sprite.label(p)}</option>`).join('')}</select></td>
        <td><input type="checkbox" data-f="negative" ${t.negative ? 'checked' : ''} ${['leisure', 'gaming'].includes(t.id) ? 'disabled title="Always a bad habit"' : ''} aria-label="Bad habit: takes XP away"></td>
        <td><button class="link danger" data-del="${i}" aria-label="Delete">✕</button></td>
      </tr>`).join('');
    // How many skills there are (there is no limit).
    const n = state.topics.length;
    $('#skillLimit').textContent = `${n} skill${n === 1 ? '' : 's'}`;
  }

  // [label, section, key, step]
  const TUNING = [
    ['XP per hour (base)', 'XP', 'BASE_PER_HOUR', 1],
    ['Daily journal bonus', 'XP', 'JOURNAL_BONUS', 1],
    ['Default minutes if none given', 'XP', 'DEFAULT_MINUTES', 5],
    ['Hours before half XP', 'XP', 'DIMINISH_AFTER_HOURS', 0.5],
    ['Missed day penalty (XP)', 'PENALTY', 'BASE_XP', 1],
    ['Extra penalty per day in a row (×base)', 'PENALTY', 'ESCALATION', 0.1],
    ['Max penalty per day', 'PENALTY', 'MAX_PER_DAY', 1],
    ['Skill XP decay per missed day', 'PENALTY', 'TOPIC_DECAY_XP', 1],
  ];
  function renderTuning() {
    $('#tuning').innerHTML = TUNING.map(([label, sec, key, step]) =>
      `<label>${label}<input type="number" min="0" step="${step}" data-sec="${sec}" data-key="${key}" value="${C[sec][key]}"></label>`).join('');
  }

  // Calm, specific wording for every connection state. Nothing here blocks writing.
  const NET_TEXT = {
    unknown: ['Checking…', '', 'Your entries always save on this device.'],
    online: ['AI: online', 'on', ''],
    slow: ['Slow connection', 'slow', 'Slow connection. If your buddy takes long, your XP counts right away and the reply follows.'],
    waking: ['AI waking up…', 'waking', 'The AI is starting up (about a minute). Write anyway: XP counts now, the reply follows.'],
    offline: ['Offline · saved here', 'off', "You're offline. Entries save on this device and count now; your buddy replies when you're back."],
    noai: ['Offline reader', '', 'Offline reader'],
  };

  function renderSettings() {
    const net = LU.Net.status();
    const pending = state.useQwen && net !== 'noai' ? pendingCount() : 0;
    const [label, cls] = !state.useQwen ? ['AI: off · offline reader', '', 'Offline reader'] : NET_TEXT[net];
    const badge = $('#qwenBadge');
    badge.textContent = label + (pending ? ` · ${pending} waiting` : '');
    badge.className = 'qwen-badge' + (cls ? ' ' + cls : '');
    badge.title = pending ? `${pending} entr${pending === 1 ? 'y is' : 'ies are'} saved and waiting for your buddy's reply.` : '';
  }

  function renderDate() {
    const t = G.today(state);
    $('#todayLabel').textContent = LU.Days.label(t) + (state.dayOffset ? ` (+${state.dayOffset}d test)` : '');
    $('#entryDate').textContent = 'Dear diary — ' + LU.Days.label(t, { weekday: 'long', month: 'long' });
    $('#nbDate').textContent = LU.Days.label(t, { weekday: 'short', month: 'short' });
  }

  function renderAll() {
    renderDate(); renderCharacter(); renderLevel(); renderDays(); renderTopics(); renderHistory(); renderTable(); renderTuning(); renderSettings(); renderWardDot();
  }

  /* ---------------- Effects ---------------- */
  function floatText(text, cls) {
    const el = document.createElement('div');
    el.className = 'float ' + (cls || '');
    el.textContent = text;
    $('#fx').appendChild(el);
    setTimeout(() => el.remove(), 2200);
  }

  // Device settings (Settings panel), not synced. Everything is on by default.
  const PREFS_KEY = 'levelup.prefs';
  const prefs = { notify: true, vibrate: true };
  try { Object.assign(prefs, JSON.parse(localStorage.getItem(PREFS_KEY)) || {}); } catch (e) { /* ignore */ }

  // Pop-up notification at the top of the screen.
  let toastTimer = null;
  function toast(text, ms = 4500) {
    if (!prefs.notify) return;                                 // Settings > Notifications off
    const el = $('#toast');
    clearTimeout(toastTimer);
    el.textContent = text; el.classList.remove('out'); el.hidden = false;
    toastTimer = setTimeout(closeToast, ms);
  }
  function closeToast() {
    const el = $('#toast');
    el.classList.add('out');
    toastTimer = setTimeout(() => { el.hidden = true; el.classList.remove('out'); }, 260);
  }
  $('#toast').addEventListener('click', () => { clearTimeout(toastTimer); closeToast(); });

  // The AI status ("AI replies left today: 4/5", used up, offline…), shown as a notification when
  // the player enters the app, and again only when the kind of status changes.
  let aiNoteKind = null;
  function aiStatus() {
    const net = LU.Net.status(), quota = LU.Net.quota();
    if (!state.useQwen) return ['off', 'AI is off. The offline reader replies to your entries.'];
    if (net === 'unknown') return null;
    if (net !== 'noai' && quota && quota.remaining === 0) return ['out', 'AI replies are used up for today. The offline reader counts your XP until tomorrow.'];
    if (net === 'online') return ['online', quota && quota.unlimited ? 'Owner account: unlimited AI replies.' : quota ? `AI replies left today: ${quota.remaining}/${quota.limit}` : 'Your buddy reads and replies.'];
    if (net === 'noai') return ['noai', 'No AI right now. The offline reader replies to your entries.'];
    return [net, NET_TEXT[net][2]];
  }
  function notifyAiStatus() {
    if (view === 'auth' || $('#loader')) return;             // wait until the player is in the app
    const s = aiStatus();
    if (!s || !s[1] || s[0] === aiNoteKind) return;
    aiNoteKind = s[0];
    toast(s[1]);
  }

  function showPenalty(list) {
    const total = list.reduce((s, p) => s + p.xp, 0);
    LU.Sprite.burst('down');
    LU.Sfx.play('penalty');
    floatText(`−${total} XP · ${list.length} missed day${list.length > 1 ? 's' : ''}`, 'bad');
  }

  /* ---------------- Journal ---------------- */
  let previewTimer;
  // The journal keyword that opens the animation gallery: "skills" on its own (any case, a final . or ! is fine).
  const isGalleryWord = text => /^skills[.!]?$/i.test(text.trim());
  function updatePreview() {
    const text = $('#entry').value.trim();
    if (!text) { $('#preview').innerHTML = ''; LU.Sprite.preview(null); return; }
    if (isGalleryWord(text)) { $('#preview').innerHTML = '<span class="chip">Send to see every animation</span>'; LU.Sprite.preview(null); return; }
    const parsed = LU.Parser.parse(text, state.topics);
    const rows = G.preview(state, parsed);
    // Buddy acts out what you're typing until you send it, taking turns if there are several.
    const poses = [...new Set([...rows].sort((x, y) => (y.xp - x.xp) || (y.minutes - x.minutes))
      .map(r => (G.topicById(state, r.topicId) || {}).pose).filter(Boolean))];
    LU.Sprite.preview(poses.length > 1 ? poses : poses[0] || null, 'auto');
    $('#preview').innerHTML = rows.length
      ? '<span class="muted">Detected:</span> ' + rows.map(r =>
        `<span class="chip">${esc(r.name)} · ${G.fmtMinutes(r.minutes)}${r.assumed ? '?' : ''}${r.feeling !== 'neutral' ? ' · ' + r.feeling : ''} · ~${signed(r.xp)}</span>`).join('')
        + ` <span class="chip mood">mood: ${parsed.mood}</span>`
      : '<span class="muted">No activity detected yet: try “studied 2 hours” or “ran 20 min”.</span>';
  }

  // Wait for a promise, but stop waiting after `ms` (the promise itself keeps running).
  const within = (p, ms) => Promise.race([
    p.then(value => ({ value }), error => ({ error })),
    new Promise(r => setTimeout(() => r({ timeout: true }), ms)),
  ]);

  /* Local-first: the entry is saved and scored on this device no matter what.
   * Good connection: wait a few seconds for the AI, as before.
   * Slow, flaky, waking or offline: score with the offline reader now and mark
   * the entry "pending"; the AI reply is merged in later (see the outbox). */
  async function submit() {
    const box = $('#entry'), btn = $('#submitEntry');
    const text = box.value.trim();
    if (!text) { LU.Sfx.play('error'); box.classList.add('shake'); setTimeout(() => box.classList.remove('shake'), 400); return; }
    if (btn.disabled) return;
    // Just the word "skills": show every animation instead of writing an entry.
    if (isGalleryWord(text)) { box.value = ''; saveDraft(); updatePreview(); openGallery(); return; }
    saveDraft(); // if the app is closed while we wait, the words are still there
    btn.disabled = true; btn.textContent = 'Thinking…';

    const quota = LU.Net.quota();
    const aiPossible = state.useQwen && LU.Net.status() !== 'noai' && location.protocol !== 'file:';
    const outOfReplies = aiPossible && !!quota && quota.remaining === 0;
    let parsed = null, late = null, limitHit = outOfReplies, failKind = null;

    if (aiPossible && !outOfReplies && LU.Net.budget() > 0) {
      const call = LU.Qwen.parse(text, state.topics, state.name, G.memory(state));
      const r = await within(call, LU.Net.budget());
      if (r.value) parsed = r.value;
      else if (r.timeout) late = call; // keep the request alive; merge its answer when it lands
      else {
        failKind = r.error.kind || 'server';
        console.warn('AI failed, using offline reader:', r.error.message);
        limitHit = failKind === 'quota';
      }
    }
    // Queue for a later reply unless the AI can never answer this one.
    const queue = !parsed && aiPossible && !limitHit && failKind !== 'bad';

    fresh();
    const res = G.addEntry(state, text, parsed || LU.Parser.parse(text, state.topics));
    if (limitHit) res.entry.reply += ' (AI replies are used up for today, so this one came from my offline brain.)';
    // While a late request is still running, hold off the outbox so the reply isn't paid for twice.
    if (queue) res.entry.pendingAi = { since: Date.now(), tries: 0, next: late ? Date.now() + 90000 : 0 };
    lastResult = res;
    save();
    LU.Native.schedule(true);                 // journaled today: no reminder tonight
    box.value = ''; $('#preview').innerHTML = ''; LU.Sprite.preview(null); clearDraft();
    btn.disabled = false; btn.textContent = 'Write entry';
    LU.Notebook.tick();                       // the pen draws a tick on the notebook
    if (late) late.then(p => applyUpgrade(res.entry.id, p), e => outboxFailed(res.entry.id, e));
    else if (queue) drainOutbox();

    renderAll();
    renderResult(res);
    // Entry talks about suicide or self-harm (keywords, or the AI read it that way): show where to find help.
    if ((parsed && parsed.crisis) || LU.Safety.flags(text)) {
      // The offline reader can't answer this kindly enough: replace its cheerful line.
      if (!parsed) { res.entry.reply = "I'm really glad you told me. You matter, and you don't have to face this alone."; save(); renderResult(res); }
      safetyShown.add(res.entry.id); LU.Safety.show(state.name);
    }
    floatText(`${signed(res.entry.total)} XP`, res.entry.total < 0 ? 'bad' : 'good');
    setTimeout(() => LU.Sfx.play('coin'), 150);
    if (res.levelUp || res.topicUps.length) setTimeout(() => LU.Sfx.play('levelUp'), 450);
    if (res.levelUp) { LU.Sprite.burst('up'); setTimeout(() => floatText(`LEVEL UP! LV ${res.levelUp}`, 'up'), 500); grantRewards(); }
    for (const u of res.topicUps) {
      const t = G.topicById(state, u.topicId);
      setTimeout(() => floatText(`${t.name} LV ${u.level}!`, 'up'), 1000);
    }
    checkNewSkill();
  }

  // The thing you keep writing about that has no skill yet becomes one (see G.skillIdea).
  function checkNewSkill() {
    fresh();
    const idea = G.skillIdea(state);
    if (!idea) return;
    const topic = G.makeSkill(state, idea);
    if (!topic) return;
    save();
    renderAll();
    setTimeout(() => {
      floatText(`New skill: ${topic.name}!`, 'up');
      LU.Sfx.play('levelUp');
      say(`You keep talking about ${idea.name}, so I made it a skill! It levels up from now on.`, 6000);
    }, 2200);
  }

  /* ---------------- Outbox: AI replies for entries written offline ----------------
   * The queue is simply the entries marked `pendingAi`, stored inside the journal,
   * so it survives closing the app and can never drift out of step with the entries.
   * Newest first (the reply people care about most), one request at a time, spaced
   * for the server's rate limit, stopping when the daily replies run out. Only one
   * tab sends at a time (Web Locks), so no reply is paid for twice. */
  const OUTBOX = { GAP_MS: 4000, MAX_TRIES: 6, MAX_AGE_MS: 48 * 3600e3, BASE_RETRY_MS: 30000, MAX_RETRY_MS: 30 * 60000 };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  let draining = false, drainTimer = null;
  const safetyShown = new Set();   // entry ids whose crisis card was already shown

  function applyUpgrade(id, parsed) {
    fresh();
    const u = G.upgradeEntry(state, id, parsed);
    if (!u) return;
    save();
    if (lastResult && lastResult.entry.id === id) { lastResult.entry = u.entry; renderResult(lastResult); }
    renderAll();
    if (u.entry.reply) say(u.entry.reply, 6000);
    if (parsed && parsed.crisis && !safetyShown.has(id)) { safetyShown.add(id); LU.Safety.show(state.name); }
    floatText(u.gained ? `+${u.gained} XP · ${state.name} caught up` : `${state.name} replied`, 'good');
    if (u.gained) LU.Sfx.play('coin');
    if (u.levelUp) { LU.Sfx.play('levelUp'); LU.Sprite.burst('up'); setTimeout(() => floatText(`LEVEL UP! LV ${u.levelUp}`, 'up'), 500); grantRewards(); }
    checkNewSkill();
  }

  // Record a failed try. Returns true when sending should stop for now.
  function outboxFailed(id, err) {
    fresh();
    const e = state.entries.find(x => x.id === id);
    if (!e || !e.pendingAi) return false;
    const kind = err.kind || 'server', p = e.pendingAi;
    if (kind === 'bad' || p.tries + 1 >= OUTBOX.MAX_TRIES) delete e.pendingAi; // give up; the offline score stays
    else if (kind === 'rate') p.next = Date.now() + 5000;
    // Not this entry's fault: wait for the connection / tomorrow's replies, don't count a try.
    else if (kind === 'quota' || kind === 'network') p.next = 0;
    else {
      p.tries++;
      p.next = Date.now() + Math.min(OUTBOX.MAX_RETRY_MS, OUTBOX.BASE_RETRY_MS * 2 ** p.tries) * (0.8 + Math.random() * 0.4);
    }
    save(); renderSettings(); renderHistory();
    if (kind !== 'network' && kind !== 'quota') scheduleDrain();
    return kind === 'network' || kind === 'quota';
  }

  // A reply to a 3-day-old "today" would feel odd: after 2 days keep the offline reply.
  function expireOld() {
    let changed = false;
    for (const e of state.entries) {
      if (e.pendingAi && Date.now() - e.pendingAi.since > OUTBOX.MAX_AGE_MS) { delete e.pendingAi; changed = true; }
    }
    if (changed) save();
  }

  function withLock(fn) {
    if (navigator.locks && navigator.locks.request) {
      return navigator.locks.request('levelup-outbox', { ifAvailable: true }, lock => (lock ? fn() : null));
    }
    return fn();
  }

  const canSend = () => ['online', 'slow'].includes(LU.Net.status()) && !(LU.Net.quota() && LU.Net.quota().remaining === 0);

  async function drainOutbox() {
    if (draining || !state.useQwen || !canSend()) return;
    draining = true;
    try {
      await withLock(async () => {
        for (;;) {
          fresh(); expireOld();
          if (!canSend()) break;
          const due = state.entries.filter(e => e.pendingAi && e.pendingAi.next <= Date.now()).sort((a, b) => b.ts - a.ts)[0];
          if (!due) break;
          try { applyUpgrade(due.id, await LU.Qwen.parse(due.text, state.topics, state.name, G.memory(state, due.id))); }
          catch (err) { if (outboxFailed(due.id, err)) break; }
          await sleep(OUTBOX.GAP_MS);
        }
      });
    } finally {
      draining = false;
      scheduleDrain();
      renderSettings();
    }
  }

  // Wake up for the next retry, but only while the app is visible (battery).
  function scheduleDrain() {
    clearTimeout(drainTimer);
    if (document.hidden) return;
    const next = Math.min(...state.entries.filter(e => e.pendingAi).map(e => e.pendingAi.next));
    if (isFinite(next)) drainTimer = setTimeout(drainOutbox, Math.max(5000, next - Date.now()));
  }

  /* ---------------- Drafts: never lose half-written words ---------------- */
  const DRAFT_KEY = 'levelup.draft';
  function saveDraft() {
    try { const v = $('#entry').value; if (v.trim()) localStorage.setItem(DRAFT_KEY, v); else localStorage.removeItem(DRAFT_KEY); } catch (e) { /* ignore */ }
  }
  function clearDraft() { try { localStorage.removeItem(DRAFT_KEY); } catch (e) { /* ignore */ } }
  function restoreDraft() {
    let v = null;
    try { v = localStorage.getItem(DRAFT_KEY); } catch (e) { /* ignore */ }
    if (v && !$('#entry').value) { $('#entry').value = v; updatePreview(); }
  }

  function renderResult(res) {
    const e = res.entry;
    // Sits between the two hands under the notebook: just the XP, no extra words.
    const rows = e.activities.map(a => {
      const t = G.topicById(state, a.topicId);
      return `<li><span>${esc(t.name)} ${G.fmtMinutes(a.minutes)}</span><b>${signed(a.xp)}</b></li>`;
    }).join('');
    $('#result').hidden = false;
    $('#result').innerHTML = `
      <div class="result-head">${signed(e.total)} XP</div>
      ${rows ? `<ul class="result-rows">${rows}</ul>` : ''}
      ${e.bonus ? `<p class="muted">+${e.bonus} bonus</p>` : ''}`;
  }

  /* ---------------- Events ---------------- */
  let draftTimer;
  $('#entry').addEventListener('input', () => {
    clearTimeout(previewTimer); previewTimer = setTimeout(updatePreview, 150);
    clearTimeout(draftTimer); draftTimer = setTimeout(saveDraft, 400);
    LU.Net.warm(); // wake a sleeping server while the user is still typing
  });
  $('#entry').addEventListener('focus', () => LU.Net.warm());
  // Send with Ctrl+Enter, or by tapping Right Shift on its own
  // (holding Right Shift to type a capital letter does NOT send).
  let rightShiftAlone = false;
  $('#entry').addEventListener('keydown', e => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { LU.Sfx.play('primary'); submit(); }
    rightShiftAlone = e.code === 'ShiftRight' && !e.repeat ? true : e.code === 'ShiftRight' ? rightShiftAlone : false;
  });
  $('#entry').addEventListener('keyup', e => {
    if (e.code === 'ShiftRight' && rightShiftAlone) { rightShiftAlone = false; LU.Sfx.play('primary'); submit(); }
  });
  $('#submitEntry').addEventListener('click', submit);

  // Screens: Home / Journey (bottom nav), Settings / Skills & XP (header icons; tap again to go back home).
  // 'auth' is the sign-in screen: full page, no header or bottom bar.
  const VIEWS = ['auth', 'home', 'map', 'table'];
  let view = 'home';
  // The header floats over the room on Home; the speech bubble sits just under it.
  const hud = document.querySelector('.hud');
  const setHudH = () => document.documentElement.style.setProperty('--hud-h', hud.offsetHeight + 'px');
  if ('ResizeObserver' in window) new ResizeObserver(setHudH).observe(hud); else setHudH();
  // The room fills the screen down to the diary box. Measure the box in its resting state
  // (without the result part), so the room doesn't jump. The preview sits inside the notebook.
  const diary = document.querySelector('.diary');
  const outer = el => {
    if (el.hidden || !el.offsetHeight) return 0;
    const cs = getComputedStyle(el);
    return el.offsetHeight + parseFloat(cs.marginTop) + parseFloat(cs.marginBottom);
  };
  const setDiaryH = () => {
    if (!diary.offsetHeight) return;
    const h = diary.offsetHeight - outer($('#result'));
    document.documentElement.style.setProperty('--diary-h', Math.round(h) + 'px');
  };
  if ('ResizeObserver' in window) new ResizeObserver(setDiaryH).observe(diary); else setDiaryH();
  document.body.classList.add('home');
  // body.typing while a text box has the focus (style.css hides the nav then, on phones).
  const typingIn = el => el && el.matches && el.matches('textarea, input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=file]), [contenteditable]');
  const syncTyping = () => document.body.classList.toggle('typing', typingIn(document.activeElement));
  document.addEventListener('focusin', syncTyping);
  document.addEventListener('focusout', () => setTimeout(syncTyping, 0));   // after the focus has moved on
  // Tap the avatar or the level box to open the profile: name, level and the skills you have done.
  const profilePane = $('#profile');
  let profileOpener = null;
  function openProfile() {
    closeSettings(); closeWardrobe(); closeGallery();
    $('#profileTitle').textContent = state.name;
    $('#profileLv').textContent = $('#lvNum').textContent;
    $('#profileXp').textContent = $('#xpText').textContent;
    $('#profileFill').style.width = $('#xpFill').style.width;
    profileOpener = document.activeElement;
    profilePane.hidden = false;
    hud.querySelectorAll('.avatar, .hud-level').forEach(b => b.setAttribute('aria-expanded', 'true'));
    const items = INV.collection(state, ITEMS);
    $('#profileItems').textContent = `${items.have} / ${items.total}`;
    renderTopics();
    loadBoard();
    $('#closeProfile').focus();
  }
  function closeProfile() {
    if (profilePane.hidden) return;
    profilePane.hidden = true;
    hud.querySelectorAll('.avatar, .hud-level').forEach(b => b.setAttribute('aria-expanded', 'false'));
    if (profileOpener) profileOpener.focus();
  }
  for (const el of hud.querySelectorAll('.avatar, .hud-level')) {
    el.setAttribute('role', 'button'); el.tabIndex = 0; el.setAttribute('aria-expanded', 'false'); el.setAttribute('aria-haspopup', 'dialog');
    if (el.classList.contains('avatar')) el.setAttribute('alt', 'Profile');
    el.addEventListener('click', openProfile);
    el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openProfile(); } });
  }
  $('#closeProfile').addEventListener('click', closeProfile);

  /* ---------------- Streak leaderboard ----------------
   * How many days in a row everybody has journaled. The profile shows the top 3 and your own row;
   * "see all" opens the full list. Needs an account and a connection: without them your own streak
   * still shows, with a line that says why the others don't. */
  let boardAll = [], boardRows = null, boardFor = null, boardAsk = 0;
  const rankRow = r => `<li class="${r.me ? 'me' : ''}" data-place="${r.place || ''}"><span class="rank-n">${r.place || '-'}</span>`
    + `<img class="rank-head-pic" alt="" width="34" height="34" hidden><span class="rank-name">${esc(r.username)}${r.me ? ' <small>you</small>' : ''}</span>`
    + `<span class="rank-days"><svg aria-hidden="true"><use href="#i-flame"/></svg><span>${r.streak}<span class="rank-unit"> day${r.streak === 1 ? '' : 's'}</span></span></span></li>`;
  // Another player's outfit comes from their own journal: keep only real pieces in their right place.
  const safeWear = w => Object.fromEntries(['skin', 'hat', 'glasses', 'shirt'].map(s => [s, w && w[s]]).filter(([s, id]) => typeof id === 'string' && Object.hasOwn(ITEM, id) && ITEM[id].slot === s));
  // Each player's own Buddy beside their name (your own row: what he wears now).
  function drawHeads(list, rows) {
    list.querySelectorAll('.rank-head-pic').forEach((img, i) => {
      const r = rows[i], src = r && headPicture(r.me ? wardrobe().wear : safeWear(r.wear));
      if (src) { img.src = src; img.hidden = false; }
    });
  }
  function renderBoard(msg) {
    const rows = boardRows || [], mine = rows.find(r => r.me);
    const own = { place: 0, username: state.name, streak: G.journalStreak(state), me: true };
    const top = rows.slice(0, 3);
    if (!top.some(r => r.me)) top.push(mine || own);
    $('#rankTop').innerHTML = top.map(rankRow).join('');
    drawHeads($('#rankTop'), top);
    boardAll = mine ? rows : [...rows, own];                                 // drawn when the list opens
    $('#openBoard').hidden = !rows.length;
    $('#rankMsg').textContent = msg || '';
  }
  async function loadBoard() {
    const ask = ++boardAsk, uid = LU.Cloud.signedIn() ? LU.Cloud.userId() : null;
    if (boardFor !== uid) { boardRows = null; boardFor = uid; }              // never show another account's board
    if (!uid) return renderBoard('Sign in (Settings) to compete with other players.');
    if (!navigator.onLine) return renderBoard('Connect to the internet to see the other players.');
    renderBoard(boardRows ? '' : 'Loading the other players…');
    try {
      const rows = await LU.Cloud.leaderboard(G.today(state));
      if (ask !== boardAsk) return;
      boardRows = Array.isArray(rows) ? rows : [];
      renderBoard(state.hideRank ? "You're hidden. Settings can show you to the others again." : boardRows.length ? '' : 'Nobody has a streak yet. Be the first!');
    } catch (e) {
      if (ask === boardAsk) renderBoard(e.status === 404 ? 'The leaderboard is not open yet.' : "Can't load the other players right now.");
    }
  }
  function openBoard() {
    $('#rankAll').innerHTML = boardAll.map(rankRow).join('');
    $('#board').hidden = false; $('#rankAll').scrollTop = 0;
    drawHeads($('#rankAll'), boardAll);
    LU.Sfx.play('open');
    $('#closeBoard').focus();
  }
  function closeBoard() {
    if ($('#board').hidden) return;
    $('#board').hidden = true;
    $('#openBoard').focus();
  }
  $('#openBoard').addEventListener('click', openBoard);
  $('#closeBoard').addEventListener('click', closeBoard);

  function showView(name) {
    view = VIEWS.includes(name) ? name : 'home';
    for (const v of VIEWS) $('#view-' + v).classList.toggle('active', v === view);
    document.body.classList.toggle('gate', view === 'auth');
    document.body.classList.toggle('home', view === 'home');   // header floats over the room
    document.querySelectorAll('[data-view]').forEach(b => {
      const on = b.dataset.view === view;
      if (b.classList.contains('nav-btn')) { if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
      else b.setAttribute('aria-pressed', String(on));
    });
    $('#app').classList.toggle('wide', view === 'table');    window.scrollTo(0, 0);
    if (view === 'home') updateSkillsCount();
    if (view !== 'auth') notifyAiStatus(); // just came in from the sign-in screen
  }
  document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => {
    showView(b.classList.contains('icon-btn') && b.dataset.view === view ? 'home' : b.dataset.view);
  }));
  $('#manageTopics').addEventListener('click', () => { closeProfile(); showView('table'); });
  $('#topicList').addEventListener('scroll', () => { requestAnimationFrame(() => { updateSkillsCount(); drawSkillPics(false); }); }, { passive: true });
  tickSkillPics();

  // XP table edits
  $('#topicRows').addEventListener('change', e => {
    const tr = e.target.closest('tr'); if (!tr) return;
    const t = state.topics[+tr.dataset.i], f = e.target.dataset.f;
    if (f === 'keywords') t.keywords = e.target.value.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    else if (f === 'negative') { if (e.target.checked) t.negative = true; else delete t.negative; }
    else if (f === 'difficulty' || f === 'feel') t[f] = +e.target.value;
    else t[f] = e.target.value;
    save(); renderTopics(); renderCharacter(); updatePreview();
  });
  $('#topicRows').addEventListener('click', e => {
    const i = e.target.dataset.del; if (i == null) return;
    const t = state.topics[+i];
    if (!confirm(`Delete skill "${t.name}"? Its XP (${state.topicXp[t.id] || 0}) will be removed from the skill list.`)) return;
    state.topics.splice(+i, 1); delete state.topicXp[t.id];
    save(); renderAll();
  });
  $('#addTopic').addEventListener('click', () => {
    const name = prompt('Skill name (e.g. Guitar, Photography):'); if (!name) return;
    const kw = prompt('Keywords, comma separated (word* = prefix):', name.toLowerCase()) || name.toLowerCase();
    let id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'skill';
    while (state.topics.some(t => t.id === id)) id += '-2';
    const bad = confirm(`Is "${name}" a bad habit you want to do less?
OK = it takes XP away when you write it. Cancel = it earns XP.`);
    state.topics.push(Object.assign({ id, name, difficulty: 3, feel: 3, pose: 'desk', tracked: !bad, basis: bad ? 'Bad habit (costs XP)' : 'Custom skill', keywords: kw.split(',').map(s => s.trim().toLowerCase()).filter(Boolean) }, bad ? { negative: true } : {}));
    save(); renderAll();
  });
  $('#resetTopics').addEventListener('click', () => {
    if (!confirm('Reset the XP table to defaults? Skill XP is kept for skills that still exist.')) return;
    state.topics = LU.Store.clone(LU.DEFAULT_TOPICS);
    save(); renderAll();
  });
  $('#tuning').addEventListener('change', e => {
    const { sec, key } = e.target.dataset, v = parseFloat(e.target.value);
    if (!isFinite(v) || v < 0) return;
    state.tuning[sec] = state.tuning[sec] || {};
    state.tuning[sec][key] = v;
    LU.Store.applyTuning(state); save(); updatePreview();
  });

  /* ---------------- Settings: music, SFX, notifications, vibration ---------------- */
  // (prefs are loaded next to toast() above.)
  const PREF = {
    rank: { get: () => !state.hideRank, set: on => { fresh(); state.hideRank = !on; save(); } },
    music: { get: () => LU.Sfx.musicOn(), set: on => LU.Sfx.setMusic(on) },
    sfx: { get: () => !LU.Sfx.isMuted(), set: on => LU.Sfx.setMuted(!on) },
    notify: { get: () => prefs.notify, set: on => { prefs.notify = on; if (!on) closeToast(); } },
    vibrate: { get: () => prefs.vibrate, set: on => { prefs.vibrate = on; if (on) buzz(30); } },
  };
  function buzz(ms) { if (prefs.vibrate && navigator.vibrate) try { navigator.vibrate(ms); } catch (e) { /* ignore */ } }
  const renderPrefs = () => document.querySelectorAll('.switch[data-pref]').forEach(b => b.setAttribute('aria-checked', String(PREF[b.dataset.pref].get())));
  document.querySelectorAll('.switch[data-pref]').forEach(b => b.addEventListener('click', () => {
    const p = PREF[b.dataset.pref], on = !p.get();
    p.set(on);
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) { /* ignore */ }
    renderPrefs();
    LU.Sfx.play(on ? 'toggleOn' : 'toggleOff');
  }));
  renderPrefs();

  // Daily reminder: phone app only (a website can't notify reliably when it is closed).
  const journaledToday = () => state.entries.some(e => e.day === G.today(state));
  function renderReminder() {
    const r = LU.Native.reminder();
    $('#reminderRow').hidden = !LU.Native.on;
    $('#reminderSwitch').setAttribute('aria-checked', String(r.on));
    $('#reminderTime').value = r.time;
  }
  $('#reminderSwitch').addEventListener('click', async () => {
    const want = !LU.Native.reminder().on;
    const r = await LU.Native.setReminder({ on: want }, journaledToday());
    renderReminder();
    LU.Sfx.play(r.on ? 'toggleOn' : 'toggleOff');
    if (want && !r.on) toast('Notifications are blocked for Level Up. Allow them in your phone settings, then try again.');
  });
  $('#reminderTime').addEventListener('change', e => {
    if (/^\d\d:\d\d$/.test(e.target.value)) LU.Native.setReminder({ time: e.target.value }, journaledToday());
  });
  renderReminder();
  LU.Native.schedule(journaledToday());
  LU.Native.onResume(() => LU.Native.schedule(journaledToday()));

  // Language and terms open inside the panel; "back" returns to the list.
  const setPage = id => ['setMain', 'setLanguage', 'setTerms'].forEach(p => { $('#' + p).hidden = p !== id; });
  $('#openLanguage').addEventListener('click', () => setPage('setLanguage'));
  $('#openTerms').addEventListener('click', () => setPage('setTerms'));
  // The phone app opens the policy in the real browser, not inside the app.
  $('#privacyLink').addEventListener('click', e => { if (LU.NATIVE) { e.preventDefault(); LU.Native.openBrowser(e.currentTarget.href); } });
  document.querySelectorAll('[data-set-back]').forEach(b => b.addEventListener('click', () => setPage('setMain')));
  // The panel is a pop-up over the current page: the gear opens it; tapping outside it, Esc or the gear closes it.
  const setOverlay = $('#settings'), gear = $('#openSettings');
  function openSettings() {
    if (!$('#toast').hidden) { clearTimeout(toastTimer); closeToast(); }   // don't cover the title
    setPage('setMain'); setOverlay.hidden = false; gear.setAttribute('aria-expanded', 'true');
    setOverlay.querySelector('.set-panel').focus();
  }
  function closeSettings() {
    if (setOverlay.hidden) return;
    setOverlay.hidden = true; gear.setAttribute('aria-expanded', 'false'); gear.focus();
    LU.Sfx.play('close');
  }
  gear.addEventListener('click', () => (setOverlay.hidden ? openSettings() : closeSettings()));
  $('#signOut').addEventListener('click', () => {
    if (!confirm('Sign out? Your journal stays with your account: sign in again to see it.')) return;
    closeSettings();
    LU.Cloud.signOut();                                       // back to the sign-in screen
  });
  // Required by the app stores: an account can be deleted from inside the app.
  $('#deleteAccount').addEventListener('click', async () => {
    const typed = prompt('Delete your account? Your journal, XP, coins and username are deleted from the cloud for good. This cannot be undone.\n\nType DELETE to confirm.');
    if (typed == null) return;
    if (typed.trim().toUpperCase() !== 'DELETE') { alert('Not deleted: you did not type DELETE.'); return; }
    const uid = LU.Cloud.userId();
    try {
      closeSettings();
      await LU.Cloud.deleteAccount();                         // signs out: back to the sign-in screen
      try { localStorage.removeItem(stashKey(uid)); } catch (e) { /* ignore */ }   // and this phone's copy
      acctMsg('Your account was deleted.');
    } catch (e) { alert("Couldn't delete the account: " + e.message); }
  });
  setOverlay.addEventListener('click', e => { if (e.target === setOverlay) closeSettings(); });
  // Android back button: close what is open, else leave the app.
  LU.Native.onBack(() => {
    if (!setOverlay.hidden) { closeSettings(); return true; }
    if (!$('#prize').hidden) { closePrize(false); return true; }
    if (!$('#wardrobe').hidden) { closeWardrobe(); return true; }
    if (!$('#inventory').hidden) { backInventory(); return true; }
    if (!$('#gallery').hidden) { closeGallery(); return true; }
    if (!$('#board').hidden) { closeBoard(); return true; }
    if (!profilePane.hidden) { closeProfile(); return true; }
    return false;
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeSettings(); if (!$('#inventory').hidden) return backInventory(); if (!$('#board').hidden) return closeBoard(); closeWardrobe(); closeGallery(); closeProfile(); } });

  /* ---------------- Animation gallery ----------------
   * Write just "skills" in the journal and send it: no entry is saved, and a page opens with
   * every animation playing in its own room, to look at them all. Only the cards in view are
   * drawn (about 10 times a second); with reduced motion each is drawn once. */
  let galleryTimer = null, galleryOpener = null;
  function drawGallery(all) {
    const grid = $('#galleryGrid'), top = grid.scrollTop, h = grid.clientHeight;
    for (const cv of grid.querySelectorAll('canvas')) {
      const li = cv.parentElement;
      if (!all && !(li.offsetTop < top + h && li.offsetTop + li.offsetHeight > top)) continue;
      LU.Sprite.renderPose(cv, cv.dataset.pose, { t: stillMotion.matches ? 0 : performance.now() });
    }
  }
  function openGallery() {
    closeSettings(); closeWardrobe();
    const poses = LU.Sprite.POSES.filter(p => p !== 'showcase');
    $('#galleryCount').textContent = `(${poses.length})`;
    $('#galleryGrid').innerHTML = poses.map(p => `<li><canvas width="160" height="112" data-pose="${esc(p)}" aria-hidden="true"></canvas><span>${esc(LU.Sprite.label(p))}</span></li>`).join('');
    galleryOpener = document.activeElement;
    $('#gallery').hidden = false; $('#galleryGrid').scrollTop = 0;
    drawGallery(true);
    clearInterval(galleryTimer);
    if (!stillMotion.matches) galleryTimer = setInterval(() => { if (!document.hidden) drawGallery(false); }, 100);
    LU.Sfx.play('open');
    $('#closeGallery').focus();
  }
  function closeGallery() {
    if ($('#gallery').hidden) return;
    $('#gallery').hidden = true;
    clearInterval(galleryTimer); galleryTimer = null;
    $('#galleryGrid').innerHTML = '';
    if (galleryOpener && galleryOpener.focus) galleryOpener.focus();
  }
  $('#closeGallery').addEventListener('click', closeGallery);

  /* ---------------- Wardrobe ----------------
   * Coins and diamonds come from LU.Economy (js/economy.js): journaling, logins, level-ups and
   * 7-day streaks. A shop piece costs its coin price, or coin price / 15 in diamonds.
   * Tap an item you own to wear it (tap it again to take it off); tap one you don't own to
   * try it on, then buy it with the button under Buddy. Closing puts back what he wears. */
  const ward = $('#wardrobe'), wardBtn = $('#openWardrobe');
  const ITEMS = LU.Sprite.items(), ITEM = Object.fromEntries(ITEMS.map(i => [i.id, i]));
  const OPTIONAL = ['hat', 'glasses', 'shirt', 'pants', 'shoes'];       // can be taken off (skin can't)
  // One screen, two modes: the wardrobe shows only clothes Buddy has; the shop (bag button in the
  // bottom bar) shows only the ones he doesn't have yet, to try on and buy.
  // standId: the piece last tapped; the block Buddy stands on takes its rarity colour.
  let standId = '', wardSlot = 'hat', tryOn = {}, wardPick = null, wardTimer = null, wardMode = 'wardrobe', wardOpener = null;
  const wardrobe = () => (state.wardrobe = state.wardrobe || { owned: [], wear: { skin: 'peach' } });
  // Owned: free, the starter outfit, bought, or won at a level-up (LU.Rewards). Won pieces are not in
  // `owned`, so they never count as coins spent.
  const R = LU.Rewards, ICON = R.ICONS;
  const won = id => !!(wardrobe().won && wardrobe().won[id]);
  const owns = id => !ITEM[id] || ITEM[id].price === 0 || R.isStarter(id) || wardrobe().owned.includes(id) || won(id);
  const locked = id => R.isReward(id) && !owns(id);       // reward pieces can only be won, not bought
  function renderWardDot() {
    const dot = $('#wardDot');
    if (!dot.src) dot.src = ICON['bag-dot'];
    dot.hidden = !R.unseen(wardrobe()).length;
  }
  const E = LU.Economy;
  E.setPrices(id => (ITEM[id] && ITEM[id].price) || 0);
  const CH = LU.Chests;
  const coins = () => E.balance(state).coins;
  const diamonds = () => E.balance(state).diamonds;
  // Rarity colour of a piece (the same colours as the chest odds), or null for free pieces and skins.
  const tierColor = id => { const it = ITEM[id]; return it && it.slot !== 'skin' && (it.price > 0 || it.tier) ? CH.TIERS[CH.RANK[CH.tierOf(it)]].color : null; };
  // 0 Common .. 4 Unsellable, -1 for pieces with no rarity (free ones, skins, None).
  const tierRank = id => ['#9e9e9e', '#42a5f5', '#ab47bc', '#ffb300', '#e53935'].indexOf(tierColor(id));
  // The room behind Buddy: SpriteCook's wooden clothes store in the shop, the wardrobe room otherwise
  // (art/ui/*-raw.png, ids in spritecook-assets.json). Until a picture loads, the drawn closet shows.
  // The *-stand.png copies have the cyan rug painted out, for when the rarity stand covers that spot.
  const wardImg = src => Object.assign(new Image(), { src });
  const WARD_BG = { shop: wardImg('ui/shop-bg.png'), wardrobe: wardImg('ui/wardrobe-bg.png') };
  const WARD_BG_STAND = { shop: wardImg('ui/shop-bg-stand.png'), wardrobe: wardImg('ui/wardrobe-bg-stand.png') };
  function drawStage(t) {
    const stand = tierColor(standId);
    LU.Sprite.renderOutfit($('#wardStage'), tryOn, { closet: true, t, stand, bg: (stand ? WARD_BG_STAND : WARD_BG)[wardMode] });
  }
  function renderWardrobe() {
    $('#wardCoins').textContent = coins();
    $('#wardDiamonds').textContent = diamonds();
    document.querySelectorAll('.ward-tab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.slot === wardSlot)));
    const grid = $('#wardGrid'), wear = wardrobe().wear;
    grid.innerHTML = '';
    const shop = wardMode === 'shop';
    if (wardSlot === 'chests' && !shop) wardSlot = 'hat';
    if (wardSlot === 'chests') { renderChests(grid); return; }
    const list = ITEMS.filter(i => i.slot === wardSlot && (shop ? !owns(i.id) : owns(i.id)));
    if (!shop && OPTIONAL.includes(wardSlot)) list.unshift({ id: '', slot: wardSlot, name: 'None', price: 0 });
    for (const it of list) {
      const b = document.createElement('button');
      b.className = 'ward-item'; b.setAttribute('role', 'option'); b.dataset.id = it.id;
      if (it.id && (it.price > 0 || it.tier)) b.dataset.tier = CH.tierOf(it);
      b.setAttribute('aria-selected', String((tryOn[wardSlot] || '') === it.id));
      const w = wardrobe(), isNew = won(it.id) && !(w.seen || []).includes(it.id);
      b.setAttribute('aria-label', `${it.name}${locked(it.id) ? ', win it at a level-up' : won(it.id) ? `, won at level ${w.won[it.id]}` : owns(it.id) ? '' : `, ${it.price} coins or ${E.diamondPrice(it.price)} diamonds`}${isNew ? ', new' : ''}${(wear[wardSlot] || '') === it.id ? ', wearing' : ''}`);
      // Toy box: each piece is a figure in its own box. The band on top names the rarity (its colour too),
      // the window shows Buddy wearing it, the price is a round sticker on the box.
      const tier = b.dataset.tier ? CH.TIERS[CH.RANK[b.dataset.tier]] : null;
      b.style.setProperty('--t', tier ? tier.color : '#c9a77a');
      b.insertAdjacentHTML('beforeend', `<span class="toy-lid" aria-hidden="true">${!it.id ? 'Empty' : tier ? tier.name : 'Basic'}</span>`);
      const win = document.createElement('span'); win.className = 'toy-win';
      if (it.id) {
        const cv = document.createElement('canvas'); cv.width = 96; cv.height = 160;
        LU.Sprite.renderOutfit(cv, Object.assign({}, tryOn, { [wardSlot]: it.id }));
        win.appendChild(cv);
      } else win.insertAdjacentHTML('beforeend', '<span class="ward-none" aria-hidden="true">∅</span>');
      b.appendChild(win);
      const worn = (wear[wardSlot] || '') === it.id;
      b.insertAdjacentHTML('beforeend', locked(it.id)
        ? `<span class="toy-name">${esc(it.name)}</span><span class="ward-lock"><img src="${ICON.lock}" alt="">Win at a level-up</span>`
        : won(it.id) ? `<span class="toy-name">${esc(it.name)}</span><span class="ward-won">Lv ${w.won[it.id]}</span>`
        : owns(it.id) ? `<span class="toy-name">${esc(it.name)}</span>${worn ? '' : '<span class="toy-own" aria-hidden="true">Owned</span>'}`
        : `<span class="toy-name">${esc(it.name)}</span><span class="ward-price toy-sticker"><span class="coin"></span>${it.price}</span><span class="ward-price toy-dia"><span class="diamond"></span><span class="dia-price">${E.diamondPrice(it.price)}</span></span>`);
      if (isNew) b.insertAdjacentHTML('beforeend', `<img class="ward-new" src="${ICON['new-label']}" alt="">`);
      if (worn) b.insertAdjacentHTML('beforeend', '<span class="toy-own toy-wearing" aria-hidden="true">Wearing</span>');
      grid.appendChild(b);
    }
    if (shop && !list.length) grid.insertAdjacentHTML('beforeend', '<p class="ward-hint">You have everything here! Look in another tab.</p>');
    grid.insertAdjacentHTML('beforeend', shop
      ? '<p class="ward-hint">Coins: 1 for every 10 XP you journal (up to 20 a day), 5 for opening the app each day, 2 to 5 per level-up and 50 for 7 days in a row. Diamonds: 1 for 7 days in a row.</p>'
      : '<p class="ward-hint">Want more clothes? Buy them in the shop (bag button at the bottom).</p>');
    renderWardTotal();
    // The button under Buddy: buy what he's trying on.
    // Two buttons: pay in coins, or pay less in diamonds.
    const act = $('#wardAction'), dia = $('#wardActionDia'), pick = wardPick && ITEM[wardPick];
    act.hidden = dia.hidden = !pick || owns(pick.id) || locked(pick.id);
    if (pick && !owns(pick.id) && !locked(pick.id)) {
      const short = pick.price - coins(), dp = E.diamondPrice(pick.price), dshort = dp - diamonds();
      act.disabled = short > 0;
      act.innerHTML = short > 0 ? `Need ${short} more <span class="coin"></span>` : `Buy <span class="coin"></span> ${pick.price}`;
      dia.disabled = dshort > 0;
      dia.innerHTML = dshort > 0 ? `Need ${dshort} more <span class="diamond"></span>` : `Buy <span class="diamond"></span> ${dp}`;
      dia.setAttribute('aria-label', dshort > 0 ? `Need ${dshort} more diamonds` : `Buy for ${dp} diamonds`);
    }
    drawStage(performance.now());
  }
  // Shop pieces he's trying on but doesn't own (one per slot).
  const triedOn = () => Object.keys(tryOn).filter(s => tryOn[s] && !owns(tryOn[s])).map(s => tryOn[s]);
  // Two or more: show what they cost together, with an x in the middle that takes them all off.
  function renderWardTotal() {
    const box = $('#wardTotal'), ids = triedOn();
    box.hidden = wardMode !== 'shop' || ids.length < 2;
    if (box.hidden) return;
    const t = E.total(ids.filter(id => !locked(id)));        // pieces that can only be won have no price
    $('#wardTotalCoins').textContent = t.coins;
    $('#wardTotalDiamonds').textContent = t.diamonds;
    box.setAttribute('aria-label', `Trying on ${ids.length} pieces: ${t.coins} coins or ${t.diamonds} diamonds in all`);
  }
  function takeOffTried() {
    const real = wardrobe().wear;
    for (const s of Object.keys(tryOn)) if (tryOn[s] && !owns(tryOn[s])) tryOn[s] = real[s] || undefined;
    wardPick = null; standId = '';
    LU.Sfx.play('toggleOff');
    renderWardrobe();
  }
  $('#wardTotalOff').addEventListener('click', takeOffTried);
  function wear(slot, id) {
    fresh();
    wardrobe().wear = Object.assign({}, wardrobe().wear, { [slot]: id || undefined });
    wardrobe().at = Date.now();                           // newest outfit wins when devices sync
    save(); renderCharacter();
  }
  function openWardrobe(mode) {
    closeSettings();
    wardMode = mode === 'shop' ? 'shop' : 'wardrobe';
    wardOpener = wardMode === 'shop' ? shopBtn : wardBtn;
    ward.classList.toggle('is-shop', wardMode === 'shop');
    $('#wardTitle').textContent = wardMode === 'shop' ? 'Shop' : 'Wardrobe';
    $('#closeWardrobe').setAttribute('aria-label', wardMode === 'shop' ? 'Close shop' : 'Close wardrobe');
    tryOn = Object.assign({}, wardrobe().wear); wardPick = null; standId = '';
    ward.hidden = false; wardBtn.setAttribute('aria-expanded', 'true');
    renderWardrobe();
    clearInterval(wardTimer); wardTimer = setInterval(() => drawStage(performance.now()), 120);   // he blinks
    LU.Sfx.play('open');
    $('#closeWardrobe').focus();
  }
  function closeWardrobe() {
    if (ward.hidden) return;
    ward.hidden = true; wardBtn.setAttribute('aria-expanded', 'false');
    clearInterval(wardTimer); wardTimer = null;
    renderCharacter();                                    // back to what he really wears
    (wardOpener || wardBtn).focus();
  }
  const shopBtn = $('#openShop');
  wardBtn.addEventListener('click', () => (ward.hidden ? openWardrobe('wardrobe') : closeWardrobe()));
  shopBtn.addEventListener('click', () => (ward.hidden ? openWardrobe('shop') : closeWardrobe()));
  $('#closeWardrobe').addEventListener('click', closeWardrobe);
  document.querySelectorAll('.ward-tab').forEach(b => b.addEventListener('click', () => { wardSlot = b.dataset.slot; renderWardrobe(); }));
  $('#wardGrid').addEventListener('click', e => {
    const b = e.target.closest('.ward-item'); if (!b) return;
    const id = b.dataset.id, cur = wardrobe().wear[wardSlot] || '';
    if (won(id) && !(wardrobe().seen || []).includes(id)) { fresh(); R.markSeen(wardrobe(), id); save(); renderWardDot(); }
    if (owns(id)) {
      // Owned: wear it at once. Tapping what he already wears takes it off (not the skin).
      const next = id === cur && OPTIONAL.includes(wardSlot) ? '' : id;
      wear(wardSlot, next); tryOn[wardSlot] = next || undefined; wardPick = null; standId = next;
      if (!next || tierRank(next) < 0) LU.Sfx.play(next ? 'chip' : 'toggleOff');   // rarer pieces get their own blip below
    } else { tryOn[wardSlot] = id; wardPick = id; standId = id; }
    if (tierRank(standId) >= 0) LU.Sfx.play('tierTap', tierRank(standId));
    renderWardrobe();
  });
  /* ---------------- Inventory ----------------
   * Opened from the profile. Everything the player owns, with its rarity and where it came from (rules: js/inventory.js).
   * It only shows: clothes are put on in the wardrobe. The line at the bottom opens the second
   * view, "Still to collect", with the missing pieces as grey shadows. */
  const INV = LU.Inventory, inv = $('#inventory'), invBtn = $('#openInventory'), invOver = $('#invOver');
  let invTab = 'all', invSort = 'rarity', invMissing = false, invPick = null, invTimer = null, invTodo = [], invCardOpener = null;
  const stampGot = () => { if (INV.stamp(state, ITEMS)) save(); };
  const invTier = it => { const r = INV.rank(it); return r < 0 ? { name: 'Basic', color: '#c9a77a' } : CH.TIERS[r]; };
  // A piece on its own. Its picture may still be loading: then it returns false and is tried again.
  function drawPiece(cv, id, shadow) {
    const w = cv.width, h = cv.height, c = cv.getContext('2d');
    LU.Sprite.renderItem(cv, id);
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0);
    const px = c.getImageData(0, 0, w, h).data;
    let any = false;
    for (let i = 3; i < px.length; i += 4) if (px[i]) { any = true; break; }
    if (any && shadow) { c.globalCompositeOperation = 'source-in'; c.fillStyle = '#b3aa9f'; c.fillRect(0, 0, w, h); }
    c.restore();
    return any;
  }
  // Only the cards on screen (and the next rows): drawing all 200 at once froze the page for a second.
  function drawPieces() {
    const grid = $('#invGrid'), end = grid.scrollTop + grid.clientHeight + 260, start = grid.scrollTop - 260;
    const near = new Set(invTodo.filter(([cv]) => {
      const card = cv.closest('.ward-item');
      return !card || (card.offsetTop < end && card.offsetTop + card.offsetHeight > start);
    }));
    invTodo = invTodo.filter(job => job[0].isConnected && !(near.has(job) && drawPiece(...job)));
  }
  function drawInvStage() {
    if (!invMissing) LU.Sprite.renderOutfit($('#invStage'), wardrobe().wear, { closet: true, t: performance.now(), bg: WARD_BG.wardrobe });
  }
  function renderInventory() {
    const grid = $('#invGrid'), n = INV.collection(state, ITEMS), left = n.total - n.have;
    const list = invMissing ? INV.missing(state, ITEMS, invTab) : INV.list(state, ITEMS, invTab, invSort);
    inv.classList.toggle('is-missing', invMissing);
    $('#invTitle').textContent = invMissing ? 'Still to collect' : 'Inventory';
    $('#closeInventory').setAttribute('aria-label', invMissing ? 'Back to the inventory' : 'Close inventory');
    $('#invLeft').textContent = left ? `${left} ${left === 1 ? 'piece is' : 'pieces are'} waiting for you. Find them in the shop, in chests and at level-ups.` : 'You have every piece!';
    $('#invCoins').textContent = coins(); $('#invDiamonds').textContent = diamonds();
    const today = E.today(state, G.today(state));
    $('#invToday').textContent = `${today.coins}/${today.cap} today`;
    document.querySelectorAll('.inv-tab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === invTab)));
    $('#invCount').textContent = `${list.length} ${list.length === 1 ? 'piece' : 'pieces'}`;
    $('#invSort').textContent = `Sort: ${invSort}`;
    $('#invCollNum').textContent = `${n.have} / ${n.total}`;
    $('#invCollFill').style.width = `${n.total ? n.have / n.total * 100 : 0}%`;
    grid.innerHTML = ''; grid.scrollTop = 0; invTodo = [];
    for (const it of list) {
      const tier = invTier(it), from = INV.source(state, it).tag, b = document.createElement(invMissing ? 'div' : 'button');
      b.className = 'ward-item' + (invMissing ? ' inv-miss' : ''); b.dataset.id = it.id;
      b.style.setProperty('--t', tier.color);
      if (!invMissing) b.setAttribute('aria-label', `${it.name}, ${tier.name}, from: ${from}`);
      b.innerHTML = `<span class="toy-lid" aria-hidden="true">${invMissing ? '?' : tier.name}</span><span class="toy-win"><canvas width="152" height="144" aria-hidden="true"></canvas></span>`
        + `<span class="toy-name">${esc(it.name)}</span>${invMissing ? '' : `<span class="inv-src" data-from="${from}">${from}</span>`}`;
      grid.appendChild(b);
      invTodo.push([b.querySelector('canvas'), it.id, invMissing]);
    }
    if (!list.length) grid.innerHTML = invMissing ? '<p class="ward-hint">You have everything here!</p>'
      : '<div class="inv-empty"><p>Nothing here yet</p><button class="ward-action" data-shop>Go to the shop</button></div>';
    drawPieces(); drawInvStage();
  }
  function openInventory() {
    closeSettings();
    stampGot();
    invTab = 'all'; invMissing = false;
    inv.hidden = false; invBtn.setAttribute('aria-expanded', 'true');
    renderInventory();
    clearInterval(invTimer); invTimer = setInterval(() => { drawInvStage(); if (invTodo.length) drawPieces(); }, 120);   // he blinks
    LU.Sfx.play('open');
    $('#closeInventory').focus();
  }
  function closeInventory() {
    if (inv.hidden) return;
    closeInvCard();
    inv.hidden = true; invBtn.setAttribute('aria-expanded', 'false');
    clearInterval(invTimer); invTimer = null; invTodo = [];
    $('#invGrid').innerHTML = '';
    invBtn.focus();
  }
  // X, Escape and the phone's back button: close the big card, then "Still to collect", then the page.
  function backInventory() {
    if (!invOver.hidden) closeInvCard();
    else if (invMissing) { invMissing = false; renderInventory(); $('#invColl').focus(); }
    else closeInventory();
  }
  function openInvCard(id, opener) {
    const it = ITEM[id]; if (!it) return;
    const tier = invTier(it), day = INV.gotDay(state, it);
    invPick = id; invCardOpener = opener;
    invOver.style.setProperty('--t', tier.color);
    $('#invPopName').textContent = it.name; $('#invPopTier').textContent = tier.name;
    $('#invPopFrom').textContent = INV.source(state, it).label;
    $('#invPopDate').textContent = day == null ? '-' : LU.Days.label(day, { weekday: undefined, month: 'long', year: 'numeric' });
    invOver.hidden = false;
    if (!drawPiece($('#invPopPic'), id)) invTodo.push([$('#invPopPic'), id, false]);
    if (INV.rank(it) >= 0) LU.Sfx.play('tierTap', INV.rank(it)); else LU.Sfx.play('chip');
    $('#invPopWear').focus();
  }
  function closeInvCard() {
    if (invOver.hidden) return;
    invOver.hidden = true; invPick = null;
    if (invCardOpener && invCardOpener.isConnected) invCardOpener.focus();
  }
  function invToShop() {
    const slot = invTab === 'all' ? 'hat' : invTab;
    closeInventory(); closeProfile(); wardSlot = slot; openWardrobe('shop');
  }
  invBtn.addEventListener('click', openInventory);
  $('#closeInventory').addEventListener('click', backInventory);
  document.querySelectorAll('.inv-tab').forEach(b => b.addEventListener('click', () => { invTab = b.dataset.tab; LU.Sfx.play('chip'); renderInventory(); }));
  $('#invSort').addEventListener('click', () => { invSort = INV.SORTS[(INV.SORTS.indexOf(invSort) + 1) % INV.SORTS.length]; LU.Sfx.play('chip'); renderInventory(); });
  $('#invColl').addEventListener('click', () => { invMissing = true; LU.Sfx.play('open'); renderInventory(); $('#closeInventory').focus(); });
  $('#invShopBtn').addEventListener('click', invToShop);
  $('#invGrid').addEventListener('scroll', () => { if (invTodo.length) drawPieces(); }, { passive: true });
  $('#invGrid').addEventListener('click', e => {
    if (e.target.closest('[data-shop]')) return invToShop();
    const b = e.target.closest('.ward-item');
    if (b && !invMissing) openInvCard(b.dataset.id, b);
  });
  invOver.addEventListener('click', e => { if (e.target === invOver) closeInvCard(); });
  $('#invPopWear').addEventListener('click', () => {
    const it = ITEM[invPick]; if (!it) return;
    closeInventory(); closeProfile(); wardSlot = it.slot; openWardrobe('wardrobe');
  });

  /* Chests (shop only): bought with coins, each gives one clothes piece. The odds are on the card.
   * Opening shakes the chest, then the "New clothes!" pop-up shows the piece and its tier. */
  const chestArt = (kind, open) => CH.ART[kind][open ? 'open' : 'closed'];   // SpriteCook pixel art (js/chests.js)
  function renderChests(grid) {
    $('#wardAction').hidden = $('#wardActionDia').hidden = $('#wardTotal').hidden = true;
    tryOn = Object.assign({}, wardrobe().wear); wardPick = null; standId = '';
    const have = coins();
    for (const c of CH.CHESTS) {
      const card = document.createElement('div');
      card.className = 'ward-chest'; card.dataset.kind = c.id;
      const odds = CH.TIERS.map((t, i) => c.odds[i] ? `<li style="--t:${t.color}">${t.name} ${c.odds[i]}%</li>` : '').join('');
      const short = c.price - have;
      // A mystery box: the band on top, the chest in the window, the name, price, odds and button beside it.
      card.innerHTML = `<div class="toy-lid" aria-hidden="true">Mystery box · ${esc(c.name.split(' ')[0])}</div>
        <div class="ward-chest-art"><img src="${chestArt(c.id)}" alt=""></div>
        <div class="ward-chest-info"><h3>${esc(c.name)}</h3><span class="ward-price"><span class="coin"></span>${c.price}</span>
        <ul class="ward-odds" aria-label="Odds">${odds}</ul>
        <button class="ward-action" data-open="${c.id}" ${short > 0 ? 'disabled' : ''}>${short > 0 ? `Need ${short} more <span class="coin"></span>` : 'Open'}</button></div>`;
      grid.appendChild(card);
    }
    grid.insertAdjacentHTML('beforeend', `<p class="ward-hint">Each chest gives one clothes piece. A piece you already have gives back ${CH.REFUND * 100}% of the price. A Legendary or better is sure within ${CH.CHEST.gold.pity} gold or ${CH.CHEST.diamond.pity} diamond chests.</p>`);
    drawStage(performance.now());
  }
  $('#wardGrid').addEventListener('click', e => {
    const btn = e.target.closest('[data-open]'); if (!btn || btn.disabled) return;
    const kind = btn.dataset.open, card = btn.closest('.ward-chest');
    fresh();
    const rec = CH.open(state, kind, ITEMS);
    if (!rec) return;
    INV.stamp(state, ITEMS);
    save();
    document.querySelectorAll('[data-open]').forEach(b => { b.disabled = true; });
    playChestOpen(rec, () => {
      renderWardrobe(); renderWardDot();
      prizeQueue.push({ id: rec.id, chest: rec });
      if (!prizeShown) showPrize();
    });
  });
  // Full-screen opening: shake (0.8 s), lid pops open with a glow and sparkles in the tier colour, then the prize.
  /* Opening a chest, full screen: it rattles, the lid opens (SpriteCook animation where there is one,
   * else the closed picture swaps to the open one with a bounce), then glow and sparkles in the tier colour. */
  function playChestOpen(rec, then) {
    const box = $('#chestOpen'), t = CH.TIERS[CH.RANK[rec.tier]], big = CH.RANK[rec.tier] >= CH.RANK.epic;
    const reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const art = CH.ART[rec.kind], anim = !reduced && art.anim, sprite = box.querySelector('.co-sprite');
    const show = (src, frames, i, w, h) => {
      Object.assign(sprite.style, { backgroundImage: `url("${src}")`, backgroundSize: `${frames * 100}% 100%`,
        backgroundPosition: `${frames > 1 ? i / (frames - 1) * 100 : 0}% 0`, width: `${w * 4}px`, height: `${h * 4}px` });
    };
    const STEP = 115, openAt = anim ? anim.open * STEP : reduced ? 100 : 800;
    if (anim) show(anim.src, anim.frames, 0, anim.w, anim.h); else show(art.closed, 1, 0, 40, 47);
    box.style.setProperty('--t', t.color);
    const sparks = box.querySelector('.co-sparks'); sparks.innerHTML = '';
    box.className = 'chest-open'; box.hidden = false;
    void box.offsetWidth;                                         // restart the CSS animations
    box.classList.add(anim ? 'playing' : 'shaking'); LU.Sfx.play('chestShake'); buzz(60);
    let frame = 0;
    const tick = anim && setInterval(() => {
      if (++frame >= anim.frames) return clearInterval(tick);
      show(anim.src, anim.frames, frame, anim.w, anim.h);
    }, STEP);
    setTimeout(() => {
      box.classList.remove('shaking'); box.classList.add('opened');
      if (!anim) show(art.open, 1, 0, 40, 47);
      LU.Sfx.play('chestOpen', big); buzz(big ? [40, 60, 80] : 50);
      const n = big ? 44 : 28, colors = [t.color, t.color, '#ffffff', '#ffe680'];
      for (let i = 0; i < n; i++) {
        const a = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.5, r = 70 + Math.random() * (big ? 150 : 110);
        const sp = document.createElement('span');
        sp.className = 'co-spark';
        sp.style.cssText = `--c:${colors[i % 4]};--x:${Math.cos(a) * r}px;--y:${Math.sin(a) * r + 30}px;--d:${0.6 + Math.random() * 0.6}s;animation-delay:${Math.random() * 0.12}s`;
        sparks.appendChild(sp);
      }
    }, openAt);
    setTimeout(() => { clearInterval(tick); box.hidden = true; box.className = 'chest-open'; sparks.innerHTML = ''; then(); },
      reduced ? 500 : openAt + 1300);
  }

  function buyPick(currency) {
    const it = ITEM[wardPick]; if (!it || owns(it.id) || locked(it.id)) return;
    fresh();
    if (!E.buy(state, it.id, it.price, currency)) return;
    const w = wardrobe();
    w.wear = Object.assign({}, w.wear, { [it.slot]: it.id });
    w.at = Date.now();
    INV.stamp(state, ITEMS);
    save(); renderCharacter();
    tryOn[it.slot] = it.id; wardPick = null;
    LU.Sfx.play('coin'); buzz(30);
    renderWardrobe();                                     // it leaves the shop: now it's in the wardrobe
    $('#wardGrid').insertAdjacentHTML('afterbegin', `<p class="ward-hint ward-bought">${esc(it.name)} is in your wardrobe now!</p>`);
  }
  $('#wardAction').addEventListener('click', () => buyPick('coins'));
  $('#wardActionDia').addEventListener('click', () => buyPick('diamonds'));

  /* Coins that arrive on their own: the first opening of the day, and new levels (each pays 2 to 5). */
  function payDaily() {
    const day = G.today(state), paidLogin = E.login(state, day), levels = E.notePeak(state);
    const got = (paidLogin ? E.RULES.free.login : 0) + levels.reduce((t, l) => t + E.levelCoins(l), 0);
    if (!got) return false;
    save();
    setTimeout(() => { floatText(`+${got} coins`, 'coins'); LU.Sfx.play('coin'); }, 900);
    return true;
  }
  /* ---------------- Level rewards ----------------
   * After a random 2 to 5 levels the player wins a clothes piece (LU.Rewards). It goes straight
   * into the wardrobe, free; the "New clothes!" pop-up shows Buddy already wearing it, one piece
   * at a time when a big entry wins several. "Wear it" puts it on, "Later" (or tapping outside) doesn't. */
  const prize = $('#prize'), prizeQueue = [];
  let prizeShown = null, sparkTimer = null;
  function grantRewards() {
    fresh();
    const level = G.overallLevel(state).level;
    const got = R.check(wardrobe(), level);
    INV.stamp(state, ITEMS);
    save();
    payDaily();
    if (!got.length) return;
    renderWardDot();
    prizeQueue.push(...got);
    if (!prizeShown) setTimeout(showPrize, 1400);         // after the LEVEL UP text
  }
  function showPrize() {
    const next = prizeQueue.shift(), chest = next && next.chest, id = chest ? next.id : next, it = ITEM[id];
    if (!it) { prizeShown = null; return; }
    prizeShown = id;
    const tierEl = $('#prizeTier');
    if (chest) {
      const t = CH.TIERS[CH.RANK[chest.tier]];
      $('#prizeLevel').textContent = chest.dup ? `You already had it: ${chest.refund} coins back.` : `From your ${CH.CHEST[chest.kind].name.toLowerCase()}.`;
      tierEl.textContent = t.name; tierEl.style.setProperty('--t', t.color); tierEl.hidden = false;
    } else {
      $('#prizeLevel').textContent = `You reached level ${wardrobe().won[id]}.`;
      tierEl.hidden = true;
    }
    $('#prizeName').textContent = it.name;
    // A chest prize shows Buddy in that piece only (his skin, no other clothes), so it is easy to see.
    const base = chest ? { skin: wardrobe().wear.skin || 'peach' } : wardrobe().wear;
    const look = Object.assign({}, base, { [it.slot]: id }), stand = tierColor(id);
    const drawPrize = () => LU.Sprite.renderOutfit($('#prizeStage'), look, { stand, t: performance.now() });
    drawPrize();
    let f = 0; const spark = $('#prizeSpark');
    clearInterval(sparkTimer); sparkTimer = setInterval(() => { spark.src = ICON['sparkle' + (f++ % 3 + 1)]; drawPrize(); }, 120);   // the stand glows
    spark.src = ICON.sparkle1;
    prize.hidden = false;
    LU.Sfx.play('reveal', tierRank(id)); buzz(30);
    $('#prizeWear').focus();
  }
  function closePrize(wearIt) {
    if (prize.hidden) return;
    const id = prizeShown, it = ITEM[id];
    prize.hidden = true; clearInterval(sparkTimer); sparkTimer = null;
    if (wearIt && it) { wear(it.slot, id); fresh(); R.markSeen(wardrobe(), id); save(); renderWardDot(); }
    if (!ward.hidden) { tryOn = Object.assign({}, wardrobe().wear); renderWardrobe(); }
    prizeShown = null;
    if (prizeQueue.length) setTimeout(showPrize, 300);
  }
  $('#prizeWear').addEventListener('click', () => closePrize(true));
  $('#prizeLater').addEventListener('click', () => closePrize(false));
  prize.addEventListener('click', e => { if (e.target === prize) closePrize(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closePrize(false); });
  // A journal that has never had a reward level gets one now (current level + 2..5).
  R.schedule(wardrobe(), G.overallLevel(state).level); INV.stamp(state, ITEMS); save();

  // Browsers only play sound after the first tap: start the music then, pause it while the app is hidden.
  document.addEventListener('pointerdown', () => LU.Sfx.resumeMusic(), { once: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden) LU.Sfx.pauseMusic(); else LU.Sfx.resumeMusic(); });

  /* ---------------- Cloud account + sync ---------------- */
  // Stable JSON (sorted keys): the database stores the document with its keys reordered.
  const stable = v => Array.isArray(v) ? '[' + v.map(stable).join(',') + ']'
    : v && typeof v === 'object' ? '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}'
    : JSON.stringify(v);
  // (sync state is declared at the top: save() can schedule a sync while the app is still starting)
  let lastSync = 0;
  try { lastSync = +localStorage.getItem('levelup.lastSync') || 0; } catch (e) { /* ignore */ }

  function scheduleSync(ms = 2000) {
    if (!LU.Cloud.signedIn()) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(syncNow, ms);
  }

  // Pull the cloud copy, merge it with this device's journal, push the result.
  // The push fails if another device saved in between; then we go around again.
  function syncNow() {
    if (!LU.Cloud.signedIn() || !navigator.onLine) return Promise.resolve();
    if (state.dayOffset) { syncError = 'Sync is paused while the test day offset is on (Settings > Back to real date).'; renderAccount(); return Promise.resolve(); }
    if (syncing) { syncAgain = true; return syncing; }
    renderAccount('Syncing…');
    syncing = (async () => {
      try {
        for (let attempt = 0; attempt < 3; attempt++) {
          const remote = await LU.Cloud.pull();
          fresh();
          if (remote.doc) {
            const merged = LU.Store.upgrade(LU.Cloud.merge(state, remote.doc));
            G.applyPenalties(merged);
            if (stable(merged) !== stable(state)) {
              state = merged; lastSettingsSig = settingsSig();
              save({ fromSync: true }); renderAll();
            }
            if (stable(LU.Cloud.toDoc(state)) === stable(remote.doc)) { done(); return; } // already the same
          }
          if (await LU.Cloud.push(LU.Cloud.toDoc(state), remote.rev) != null) { done(); return; }
        }
        syncError = 'Another device kept saving at the same moment. Trying again soon.';
        scheduleSync(15000);
      } catch (e) {
        syncError = !LU.Cloud.signedIn() ? '' : e.network ? "Offline. Your journal will sync when you're back." : 'Sync failed: ' + e.message;
      } finally {
        syncing = null;
        renderAccount();
        if (syncAgain) { syncAgain = false; scheduleSync(500); }
      }
    })();
    return syncing;
  }
  function done() {
    syncError = ''; lastSync = Date.now();
    try { localStorage.setItem('levelup.lastSync', String(lastSync)); } catch (e) { /* ignore */ }
  }

  /* Each account has its own journal on this device, and so does guest mode
   * ("continue without an account"). The open journal lives in the usual storage key
   * and remembers its owner (state.owner: user id, null = guest); the others wait in
   * levelup.stash.<owner>. Switching account stashes the open one and opens the other
   * (or a fresh one, which the cloud sync then fills). */
  const stashKey = owner => 'levelup.stash.' + (owner || 'guest');
  function switchJournal(owner) {
    owner = owner || null;
    if ((state.owner || null) === owner) return;
    try { localStorage.setItem(stashKey(state.owner), JSON.stringify(state)); } catch (e) { /* ignore */ }
    let next = null;
    try { next = JSON.parse(localStorage.getItem(stashKey(owner))); localStorage.removeItem(stashKey(owner)); } catch (e) { /* ignore */ }
    state = LU.Store.upgrade(Object.assign(LU.Store.fresh(), next || {}, { owner }));
    LU.Store.applyTuning(state);
    G.applyPenalties(state);
    lastSettingsSig = settingsSig(); lastResult = null;
    save({ fromSync: true });
    $('#result').hidden = true;
    renderAll();
  }
  // Older saves don't know their owner yet.
  if (state.owner === undefined) {
    let synced = 0;
    try { synced = +localStorage.getItem('levelup.lastSync') || 0; } catch (e) { /* ignore */ }
    // Signed in: it's this account's. Signed out but synced before: some account's ('legacy',
    // kept aside the moment anyone signs in or goes guest). Never synced: the guest journal.
    state.owner = LU.Cloud.signedIn() ? LU.Cloud.userId() : synced ? 'legacy' : null;
    save({ fromSync: true });
  }
  let adoptGuest = false;   // set while creating an account: the guest journal becomes the new account's

  // Sync runs by itself. Settings shows "Sign out" while signed in, and "Sign in" in guest mode.
  function renderAccount() {
    const inAcct = LU.Cloud.signedIn();
    $('#signOut').hidden = $('#rankRow').hidden = !inAcct;
    $('#deleteAccount').hidden = !inAcct;
    $('#signInLink').hidden = inAcct;
  }

  function acctMsg(text, bad) {
    const el = $('#acctMsg');
    el.textContent = text || '';
    el.classList.toggle('bad', !!bad);
  }

  async function busyButton(form, fn) {
    const btn = form.querySelector('button[type=submit]'), label = btn.textContent;
    btn.disabled = true; btn.textContent = 'Please wait…'; acctMsg('');
    try { await fn(); } catch (e) { acctMsg(e.message, true); LU.Sfx.play('error'); }
    finally { btn.disabled = false; btn.textContent = label; }
  }

  $('#signInForm').addEventListener('submit', e => {
    e.preventDefault();
    busyButton(e.target, async () => {
      await LU.Cloud.signIn($('#siId').value, $('#siPw').value);
      $('#siPw').value = '';
      acctMsg('Signed in. Syncing your journal…');
    });
  });
  $('#signUpForm').addEventListener('submit', e => {
    e.preventDefault();
    busyButton(e.target, async () => {
      adoptGuest = true;   // a brand-new account takes the journal written so far as a guest
      const r = await LU.Cloud.signUp($('#suEmail').value, $('#suPw').value, $('#suUser').value).finally(() => { adoptGuest = false; });
      $('#suPw').value = '';
      acctMsg(r.confirmEmail ? 'Almost done: open the link we emailed you to confirm your account, then sign in.' : 'Account created. Syncing your journal…');
    });
  });
  $('#googleSignIn').addEventListener('click', () => {
    LU.Cloud.signInWithGoogle().catch(e => acctMsg(e.message, true));
  });
  // Phone app: Google sign-in finished in the browser and came back through the app link.
  LU.Native.onReturn(url => LU.Cloud.finishRedirect(url).catch(e => { showView('auth'); acctMsg(e.message, true); }));

  // "Continue without an account": use the app on this device only, until the app is closed.
  const GUEST_KEY = 'levelup.guest';
  const isGuest = () => { try { return sessionStorage.getItem(GUEST_KEY) === '1'; } catch (e) { return false; } };
  $('#skipAuth').addEventListener('click', () => {
    try { sessionStorage.setItem(GUEST_KEY, '1'); } catch (e) { /* ignore */ }
    switchJournal(null);   // the guest journal, never an account's
    showView('home');
  });
  // Guest mode: Settings > "Sign in" goes back to the sign-in screen.
  $('#signInLink').addEventListener('click', () => {
    try { sessionStorage.removeItem(GUEST_KEY); } catch (e) { /* ignore */ }
    closeSettings();
    acctMsg(''); setAuthMode(false); showView('auth');
  });

  // The sign-in card has two modes: sign in / create account, or "pick your username"
  // (a Google account that hasn't chosen one yet).
  const picking = () => !$('#authPick').hidden;
  function setAuthMode(pick) {
    $('#authPick').hidden = !pick;
    $('#authSignIn').hidden = pick;
    $('#authSkipRow').hidden = pick;
  }
  function loadProfile() {
    if (!LU.Cloud.signedIn()) return Promise.resolve();
    return LU.Cloud.profile().then(p => {
      if (!p || !LU.Cloud.signedIn()) return;
      setProfile({ id: LU.Cloud.userId(), username: p.username, chosen: p.chosen });
      acctName = p.username;
      if (!p.chosen) { acctMsg(''); setAuthMode(true); showView('auth'); return; }
      if (view === 'auth') { setAuthMode(false); showView('home'); }
      save(); renderAll(); // the character takes the username as its name
    }).catch(() => {}).finally(() => renderAccount());
  }

  $('#pickUserForm').addEventListener('submit', e => {
    e.preventDefault();
    busyButton(e.target, async () => {
      const name = await LU.Cloud.claimUsername($('#puUser').value);
      setProfile({ id: LU.Cloud.userId(), username: name, chosen: true });
      acctName = name;
      setAuthMode(false); showView('home');
      save(); renderAll();
    });
  });
  $('#pickSignOut').addEventListener('click', () => LU.Cloud.signOut());

  LU.Cloud.onChange(() => {
    if (!LU.Cloud.signedIn()) {
      acctName = null; syncError = ''; setProfile(null); setAuthMode(false);
      try { sessionStorage.removeItem(GUEST_KEY); } catch (e) { /* ignore */ }
      switchJournal(null);              // the account's journal is put away; guest mode gets its own
      showView('auth');                 // signed out: back to the sign-in screen
    } else {
      const uid = LU.Cloud.userId();
      if (adoptGuest && !state.owner) { state.owner = uid; save({ fromSync: true }); }
      else switchJournal(uid);          // this account's journal (the sync fills it from the cloud)
      try { sessionStorage.removeItem(GUEST_KEY); } catch (e) { /* ignore */ }
      if (!acctName) loadProfile();
      if (view === 'auth' && !picking()) { acctMsg(''); showView('home'); }
      LU.Net.check();                   // the owner account has no AI cap: refresh the quota
      syncNow();
    }
    renderAccount(); renderSettings();
  });

  /* ---------------- Sound effects ---------------- */
  // Every button/tab/chip/checkbox gets a sound. Capture phase so it plays before confirm() dialogs open.
  document.addEventListener('click', e => {
    const el = e.target.closest('button, label.btn, summary, input[type=checkbox]');
    if (!el || el.classList.contains('switch')) return;      // switches play their own on/off sound
    let s = 'click';
    if (el.matches('input[type=checkbox]')) s = el.checked ? 'toggleOn' : 'toggleOff';
    else if (el.matches('summary')) s = el.parentElement.open ? 'close' : 'open';
    else if (el.classList.contains('primary')) s = 'primary';
    else if (el.classList.contains('danger')) s = 'danger';
    else if (el.classList.contains('nav-btn') || el.classList.contains('icon-btn')) s = 'tab';
    else if (el.classList.contains('btn-chip')) s = 'chip';
    else if (el.classList.contains('link')) s = 'link';
    LU.Sfx.play(s);
  }, true);
  document.addEventListener('change', e => { if (e.target.matches('select, input[type=number], input[type=file]')) LU.Sfx.play('chip'); });


  /* ---------------- Ragdoll reactions ---------------- */
  const SAY = {
    grab: ['Hey! Put me down!', 'Whoa whoa whoa!', 'Where are we going?!', 'Not the face!'],
    throw: ['AAAAAA!', 'Wheeeee!', 'I can fly!', 'Nooooo!'],
    land: ['Ow… my diaper.', 'Everything is spinning…', 'Did I level up?', 'I saw stars. Literally.'],
    getup: ["I'm okay!", 'Again! Again!', 'Ta-da!', 'Totally meant to do that.'],
    launch: ['To infinity!', 'Bye-bye ceiling!', 'I believe I can fly!', 'Houston, we have a problem!'],
    fly: ['Wheeee!', "I'm flying!", 'Look, no hands!', 'So high!', 'Is that a bird?', 'Weeeee!', 'Up up and away!', 'I can see my house!'],
  };
  const pick = a => a[Math.floor(Math.random() * a.length)];
  // From the moment he's grabbed until he is back on his feet, the bubble only shows his
  // flying / falling lines (a new flying line every few seconds); the journal reply comes back
  // once he has got up. 'fly' while held or in the air, 'down' after he lands, null otherwise.
  let sayTimer;
  function say(text, ms = 2200) {
    clearTimeout(sayTimer);
    $('#bubble').textContent = text; $('#bubble').hidden = false;
    placeBubble();
    sayTimer = setTimeout(() => {
      if (tumble === 'fly') say(pick(SAY.fly), 2600);
      else if (tumble === 'down') say(pick(SAY.land), 3000);
      else renderCharacter();
    }, ms);
  }
  // The speech bubble sits just above Buddy's head (the sprite reports where it is), its tail
  // pointing at him. It never rises into the header.
  let head = null;
  function placeBubble() {
    const b = $('#bubble');
    if (!head || b.hidden) return;
    const stage = b.offsetParent; if (!stage) return;
    const hudBottom = view === 'home' ? hud.offsetHeight + 10 : 10;
    b.style.top = Math.max(hudBottom, head.y - 18 - b.offsetHeight) + 'px';
    const left = (stage.clientWidth - b.offsetWidth) / 2;
    b.style.setProperty('--tail-x', Math.min(b.offsetWidth - 18, Math.max(18, head.x - left)) + 'px');
  }
  if ('ResizeObserver' in window) new ResizeObserver(placeBubble).observe($('#bubble'));
  let fallFrom = null, falling = false, fallTop = 0;            // last height in meters, if the fall sound played, where it began
  LU.Sprite.on((type, v) => {
    if (type === 'head') { head = v; placeBubble(); return; }
    if (type === 'grab') { tumble = 'fly'; LU.Sfx.play('grab'); buzz(15); say(pick(SAY.grab)); }
    else if (type === 'throw') { LU.Sfx.play('throw', v); if (v > 2.5) say(pick(SAY.throw)); }
    else if (type === 'bonk') { if (fallFrom == null) LU.Sfx.stopFall(); LU.Sfx.play('bonk', v); buzz(Math.min(60, 10 + v * 8)); }   // back in the room: the fall wind stops
    else if (type === 'smash') { LU.Sfx.play('bonk', v === 'paper' || v === 'foam' ? 2 : 6); buzz(60); }   // broke through the ceiling
    else if (type === 'patch') LU.Sfx.play('tap');                       // the ceiling being patched up, tap by tap
    else if (type === 'launch') { LU.Sfx.play('throw', 9); buzz(40); say(pick(SAY.launch), 1600); }
    else if (type === 'floor') document.documentElement.style.setProperty('--floor-img', `url(${v})`);
    else if (type === 'altitude') {                            // the meter while he's out of the room
      $('#altMeter').hidden = !v;
      if (v) { $('#altM').textContent = v.m; $('#altZone').textContent = v.zone; }
      // Falling from high up: the sound plays once as he starts to drop from 6 m or more.
      if (!v) { fallFrom = null; falling = false; }
      else {
        if (fallFrom != null && v.m < fallFrom && !falling && fallFrom >= 6) { falling = true; fallTop = fallFrom; LU.Sfx.play('fall'); }
        if (falling) LU.Sfx.fallLevel(1 - v.m / fallTop);              // louder as the ground gets close
        if (fallFrom == null || v.m > fallFrom) falling = false;      // going up again: ready for the next fall
        fallFrom = v.m;
      }
    }
    else if (type === 'land') { LU.Sfx.stopFall(); tumble = 'down'; LU.Sfx.play('dizzy'); say(pick(SAY.land), 3000); }
    else if (type === 'getup') { tumble = null; LU.Sfx.play('getUp'); say(pick(SAY.getup)); }
  });

  /* ---------------- Boot ---------------- */
  // Migrate older saves: generic poses -> each skill's own animation, drop the old default name.
  for (const t of state.topics) if (LU.Sprite.has(t.id) && ['desk', 'workout', 'run', 'idle', 'lazy'].includes(t.pose) && t.pose !== t.id) t.pose = t.id;
  if (state.name === 'Qwen Buddy') state.name = 'Buddy';
  LU.Sprite.init($('#scene'));
  const penalties = G.applyPenalties(state);
  save();
  renderAll();
  payDaily();
  if (penalties.length) setTimeout(() => showPenalty(penalties), 400);

  restoreDraft();

  // Connection changes: re-render the badge, and send waiting entries when we're back.
  LU.Net.on(net => { renderSettings(); notifyAiStatus(); if (net === 'online' || net === 'slow') drainOutbox(); });
  LU.Net.check();

  // Another tab (or the home-screen app next to Safari) saved: take its copy instead of overwriting it later.
  window.addEventListener('storage', e => {
    if (e.key === C.STORAGE_KEY && e.newValue) { fresh(); renderAll(); }
    if (e.key === 'levelup.session') LU.Cloud.reloadSession(); // signed in or out in another tab
  });
  // A phone can kill a hidden app without warning: save the draft and stop timers when hidden.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { saveDraft(); clearTimeout(drainTimer); clearTimeout(syncTimer); } else { drainOutbox(); scheduleSync(500); }
  });
  window.addEventListener('online', () => scheduleSync(500));

  // Back from Google sign-in or an email confirmation link? Finish signing in, then sync.
  // The loading screen stays until we know who you are (at least briefly, so it doesn't flicker).
  renderAccount();
  const loaderShownAt = performance.now();
  function hideLoader() {
    const el = $('#loader');
    setTimeout(() => {
      el.classList.add('done');
      setTimeout(() => { el.remove(); notifyAiStatus(); }, 400);
    }, Math.max(0, 700 - (performance.now() - loaderShownAt)));
  }
  // Signed in, but another journal is open (e.g. guest mode last time): open this account's.
  if (LU.Cloud.signedIn() && state.owner !== LU.Cloud.userId()) switchJournal(LU.Cloud.userId());
  LU.Cloud.finishRedirect()
    .then(() => {
      // First screen: sign-in, unless signed in or "continue without an account" was chosen.
      if (!LU.Cloud.signedIn() && !isGuest()) showView('auth');
    })
    .catch(e => { showView('auth'); acctMsg(e.message, true); })
    .finally(() => {
      hideLoader();
      loadProfile();
      syncNow();
    });
  window.addEventListener('pagehide', saveDraft);

  // Ask the browser not to clear our storage under pressure (granted silently or ignored).
  if (state.entries.length && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  // Keep the app itself on the device so it opens offline (needs https or localhost; not in the desktop app).
  // The phone app carries its files inside it, so it needs no offline cache.
  if ('serviceWorker' in navigator && window.isSecureContext && location.hostname !== 'levelup.local' && !LU.NATIVE) {
    navigator.serviceWorker.register('sw.js').catch(e => console.warn('Offline cache unavailable:', e.message));
  }

  // Re-check at midnight / while the tab stays open.
  setInterval(() => {
    const p = G.applyPenalties(state);
    if (p.length) { save(); renderAll(); showPenalty(p); } else renderDate();
    payDaily();
  }, 60000);
})();
