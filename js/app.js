/* =====================================================================
 * UI wiring: renders state, handles the journal, tables and settings.
 * ===================================================================== */
(function () {
  const C = LU.CONFIG, G = LU.Game;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const FACE_NAMES = { neutral: 'Neutral', smile: 'Smiling', sad: 'Sad', lazy: 'Lazy', sleep: 'Asleep', effort: 'Effort', focus: 'Focused', calm: 'Calm', talk: 'Talking', shock: 'Shocked', dizzy: 'Dizzy' };
  const SKILL_COLORS = ['#ff9f43', '#4fc3f7', '#ab47bc', '#66bb6a', '#ef5350', '#ffca28', '#26a69a', '#8d6e63'];

  let state = LU.Store.load();
  LU.Store.applyTuning(state);
  let qwen = { ok: false };
  let lastResult = null;

  const save = () => LU.Store.save(state);

  /* ---------------- Rendering ---------------- */
  function renderCharacter() {
    const cs = G.characterState(state);
    LU.Sprite.set(cs.pose, cs.face, cs.alert);
    $('#status').textContent = cs.pose === 'showcase'
      ? `Showing off every move — ${cs.caption}`
      : `${LU.Sprite.label(cs.pose)} · ${FACE_NAMES[cs.face] || cs.face} — ${cs.caption}`;
    $('#status').classList.toggle('alert', cs.alert);
    $('#bubble').textContent = cs.say || '';
    $('#bubble').hidden = !cs.say;
    $('#charName').textContent = state.name;
  }

  function renderLevel() {
    const L = G.overallLevel(state);
    $('#lvNum').textContent = L.level;
    $('#xpText').textContent = `${L.into} / ${L.need} XP · total ${Math.round(state.xp)}`;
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
    const shown = state.topics.filter(t => t.tracked).sort((a, b) => (state.topicXp[b.id] || 0) - (state.topicXp[a.id] || 0));
    const recent = new Set(lastResult ? lastResult.entry.activities.map(a => a.topicId) : []);
    $('#topicList').innerHTML = shown.map((t) => {
      const L = G.topicLevel(state, t.id);
      const color = SKILL_COLORS[state.topics.indexOf(t) % SKILL_COLORS.length];
      return `<li class="${recent.has(t.id) ? 'flash' : ''}">
        <span class="t-name">${esc(t.name)}</span>
        <span class="t-lv">LV ${L.level}</span>
        <div class="bar small"><div class="bar-fill" style="width:${(L.progress * 100).toFixed(1)}%;background:${color}"></div></div>
        <span class="t-xp">${L.into}/${L.need}</span>
      </li>`;
    }).join('') || '<li class="muted">No skills shown. Turn some on in the XP table.</li>';
  }

  function renderHistory() {
    const items = [
      ...state.entries.map(e => ({ kind: 'entry', day: e.day, ts: e.ts, e })),
      ...state.missed.map(m => ({ kind: 'miss', day: m.day, ts: 0, m })),
    ].sort((a, b) => (b.day - a.day) || (b.ts - a.ts)).slice(0, 80);

    $('#history').innerHTML = items.map(it => {
      if (it.kind === 'miss') {
        return `<li class="miss"><div class="h-date">${LU.Days.label(it.day)}</div>
          <div>Missed day — no entry. <b>−${it.m.xp} XP</b>${it.m.topicLoss ? `, skills −${it.m.topicLoss}` : ''} (${it.m.streak} in a row)</div></li>`;
      }
      const e = it.e;
      const chips = e.activities.map(a => {
        const t = G.topicById(state, a.topicId);
        return `<span class="chip">${esc(t ? t.name : a.topicId)} · ${G.fmtMinutes(a.minutes)} · +${a.xp}</span>`;
      }).join('');
      return `<li><div class="h-date">${LU.Days.label(e.day)} · ${new Date(e.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
          <span class="h-xp">+${e.total} XP</span></div>
        <p class="h-text">${esc(e.text)}</p>
        <div class="chips">${chips}</div>
        ${e.reply ? `<p class="h-reply">${esc(state.name)}: “${esc(e.reply)}”</p>` : ''}</li>`;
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
        <td><input type="checkbox" data-f="tracked" ${t.tracked ? 'checked' : ''} aria-label="Show in skills"></td>
        <td><button class="link danger" data-del="${i}" aria-label="Delete">✕</button></td>
      </tr>`).join('');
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

  function renderSettings() {
    $('#nameInput').value = state.name;
    $('#useQwen').checked = state.useQwen;
    $('#offsetLabel').textContent = state.dayOffset;
    const badge = $('#qwenBadge');
    const on = qwen.ok && state.useQwen;
    badge.textContent = on ? 'AI: online' : qwen.ok ? 'AI: off · offline reader' : 'Offline reader';
    badge.classList.toggle('on', on);
    $('#qwenNote').innerHTML = qwen.ok && qwen.quota
      ? `You get ${qwen.quota.limit} AI replies per day; after that the offline reader takes over. Your journal is stored only on this device. Each entry is sent to the AI to get a reply and is not saved on the server.`
      : qwen.ok
      ? 'The AI is connected. Your key stays in the .env file, never in the page.'
      : location.protocol === 'file:'
        ? 'You opened the file directly, so the built-in offline reader handles your entries. For AI replies use the desktop app or run <code>node server.js</code> with a key in <code>.env</code>.'
        : 'No API key found in <code>.env</code>, so the built-in offline reader is used. See README.';
    $('#parserHint').textContent = !on ? 'Offline reader'
      : qwen.quota ? `AI replies left today: ${qwen.quota.remaining}/${qwen.quota.limit}`
      : 'Your buddy reads and replies';
  }

  function renderDate() {
    const t = G.today(state);
    $('#todayLabel').textContent = LU.Days.label(t) + (state.dayOffset ? ` (+${state.dayOffset}d test)` : '');
    $('#entryDate').textContent = 'Dear diary — ' + LU.Days.label(t, { weekday: 'long', month: 'long' });
  }

  function renderAll() {
    renderDate(); renderCharacter(); renderLevel(); renderDays(); renderTopics(); renderHistory(); renderTable(); renderTuning(); renderSettings();
  }

  /* ---------------- Effects ---------------- */
  function floatText(text, cls) {
    const el = document.createElement('div');
    el.className = 'float ' + (cls || '');
    el.textContent = text;
    $('#fx').appendChild(el);
    setTimeout(() => el.remove(), 2200);
  }

  function showPenalty(list) {
    const total = list.reduce((s, p) => s + p.xp, 0);
    LU.Sprite.burst('down');
    LU.Sfx.play('penalty');
    floatText(`−${total} XP · ${list.length} missed day${list.length > 1 ? 's' : ''}`, 'bad');
  }

  /* ---------------- Journal ---------------- */
  let previewTimer;
  function updatePreview() {
    const text = $('#entry').value.trim();
    if (!text) { $('#preview').innerHTML = ''; return; }
    const parsed = LU.Parser.parse(text, state.topics);
    const rows = G.preview(state, parsed);
    $('#preview').innerHTML = rows.length
      ? '<span class="muted">Detected:</span> ' + rows.map(r =>
        `<span class="chip">${esc(r.name)} · ${G.fmtMinutes(r.minutes)}${r.assumed ? '?' : ''}${r.feeling !== 'neutral' ? ' · ' + r.feeling : ''} · ~+${r.xp}</span>`).join('')
        + ` <span class="chip mood">mood: ${parsed.mood}</span>`
      : '<span class="muted">No activity detected yet: try “studied 2 hours” or “ran 20 min”.</span>';
  }

  async function submit() {
    const box = $('#entry'), btn = $('#submitEntry');
    const text = box.value.trim();
    if (!text) { LU.Sfx.play('error'); box.classList.add('shake'); setTimeout(() => box.classList.remove('shake'), 400); return; }
    btn.disabled = true; btn.textContent = 'Thinking…';

    let parsed, limitHit = false;
    if (qwen.ok && state.useQwen && !(qwen.quota && qwen.quota.remaining === 0)) {
      try { parsed = await LU.Qwen.parse(text, state.topics, state.name); if (parsed.quota) qwen.quota = parsed.quota; }
      catch (e) {
        console.warn('AI failed, using offline reader:', e.message);
        if (e.quota) qwen.quota = e.quota;
        limitHit = e.status === 429;
      }
    } else if (qwen.quota && qwen.quota.remaining === 0) limitHit = true;
    if (!parsed) parsed = LU.Parser.parse(text, state.topics);

    const res = G.addEntry(state, text, parsed);
    if (limitHit) res.entry.reply += ' (AI replies are used up for today, so this one came from my offline brain.)';
    lastResult = res;
    save();
    box.value = ''; $('#preview').innerHTML = '';
    btn.disabled = false; btn.textContent = 'Write entry';

    renderAll();
    renderResult(res);
    floatText(`+${res.entry.total} XP`, 'good');
    setTimeout(() => LU.Sfx.play('coin'), 150);
    if (res.levelUp || res.topicUps.length) setTimeout(() => LU.Sfx.play('levelUp'), 450);
    if (res.levelUp) { LU.Sprite.burst('up'); setTimeout(() => floatText(`LEVEL UP! LV ${res.levelUp}`, 'up'), 500); }
    for (const u of res.topicUps) {
      const t = G.topicById(state, u.topicId);
      setTimeout(() => floatText(`${t.name} LV ${u.level}!`, 'up'), 1000);
    }
  }

  function renderResult(res) {
    const e = res.entry;
    const rows = e.activities.map(a => {
      const t = G.topicById(state, a.topicId), b = a.breakdown;
      return `<tr><td>${esc(t.name)}</td><td>${G.fmtMinutes(a.minutes)}${a.assumed ? ' <span class="muted">(assumed)</span>' : ''}</td>
        <td class="mono">${C.XP.BASE_PER_HOUR}×${b.effHours.toFixed(2)}h × ${b.diff} × ${b.personal} × ${b.feelMult} × ${b.rarity}</td>
        <td><b>+${a.xp}</b>${b.rarityLabel ? ` <span class="muted">${esc(b.rarityLabel)}</span>` : ''}</td></tr>`;
    }).join('');
    $('#result').hidden = false;
    $('#result').innerHTML = `
      <div class="result-head">+${e.total} XP <span class="muted">via ${e.source === 'qwen' ? 'AI' : 'offline reader'} · mood ${e.mood}</span></div>
      ${rows ? `<table class="breakdown"><thead><tr><th>Skill</th><th>Time</th><th>base × hours × difficulty × hard-for-me × feeling × rarity</th><th>XP</th></tr></thead><tbody>${rows}</tbody></table>` : ''}
      ${e.bonus ? `<p class="muted">+${e.bonus} daily journal bonus</p>` : ''}`;
  }

  /* ---------------- Events ---------------- */
  $('#entry').addEventListener('input', () => { clearTimeout(previewTimer); previewTimer = setTimeout(updatePreview, 150); });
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

  document.querySelectorAll('.tab').forEach(tab => tab.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t === tab));
    document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === 'panel-' + tab.dataset.tab));
  }));
  $('#manageTopics').addEventListener('click', () => document.querySelector('.tab[data-tab="table"]').click());

  // XP table edits
  $('#topicRows').addEventListener('change', e => {
    const tr = e.target.closest('tr'); if (!tr) return;
    const t = state.topics[+tr.dataset.i], f = e.target.dataset.f;
    if (f === 'keywords') t.keywords = e.target.value.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
    else if (f === 'tracked') t.tracked = e.target.checked;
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
    state.topics.push({ id, name, difficulty: 3, feel: 3, pose: 'desk', tracked: true, basis: 'Custom skill', keywords: kw.split(',').map(s => s.trim().toLowerCase()).filter(Boolean) });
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

  // Settings
  $('#nameInput').addEventListener('change', e => { state.name = e.target.value.trim() || 'Buddy'; save(); renderCharacter(); });
  $('#useQwen').addEventListener('change', e => { state.useQwen = e.target.checked; save(); renderSettings(); });
  $('#skipDay').addEventListener('click', () => {
    state.dayOffset++;
    const p = G.applyPenalties(state); save(); renderAll();
    if (p.length) showPenalty(p);
  });
  $('#resetOffset').addEventListener('click', () => {
    state.dayOffset = 0; state.penalizedThrough = Math.min(state.penalizedThrough, G.today(state) - 1);
    save(); renderAll();
  });
  $('#exportData').addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' }));
    a.download = 'level-up-journal.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $('#importData').addEventListener('change', async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!Array.isArray(data.entries) || !Array.isArray(data.topics)) throw new Error('not a Level Up export');
      state = Object.assign(LU.Store.fresh(), data);
      LU.Store.applyTuning(state); save(); renderAll();
    } catch (err) { alert('Import failed: ' + err.message); }
    e.target.value = '';
  });
  $('#resetAll').addEventListener('click', () => {
    if (!confirm('Delete ALL entries, XP and settings? This cannot be undone.')) return;
    state = LU.Store.fresh(); LU.Store.applyTuning(state); lastResult = null; save(); renderAll();
    $('#result').hidden = true;
  });

  /* ---------------- Sound effects ---------------- */
  // Every button/tab/chip/checkbox gets a sound. Capture phase so it plays before confirm() dialogs open.
  document.addEventListener('click', e => {
    const el = e.target.closest('button, label.btn, summary, input[type=checkbox]');
    if (!el || el.id === 'sfxToggle') return;
    let s = 'click';
    if (el.matches('input[type=checkbox]')) s = el.checked ? 'toggleOn' : 'toggleOff';
    else if (el.matches('summary')) s = el.parentElement.open ? 'close' : 'open';
    else if (el.classList.contains('primary')) s = 'primary';
    else if (el.classList.contains('danger')) s = 'danger';
    else if (el.classList.contains('tab')) s = 'tab';
    else if (el.classList.contains('btn-chip')) s = 'chip';
    else if (el.classList.contains('link')) s = 'link';
    LU.Sfx.play(s);
  }, true);
  document.addEventListener('change', e => { if (e.target.matches('select, input[type=number], input[type=file]')) LU.Sfx.play('chip'); });

  const sfxBtn = $('#sfxToggle');
  const renderSfx = () => { const on = !LU.Sfx.isMuted(); sfxBtn.textContent = on ? 'SFX ON' : 'SFX OFF'; sfxBtn.setAttribute('aria-pressed', String(on)); };
  sfxBtn.addEventListener('click', () => { LU.Sfx.setMuted(!LU.Sfx.isMuted()); renderSfx(); LU.Sfx.play('toggleOn'); });
  renderSfx();

  /* ---------------- Ragdoll reactions ---------------- */
  const SAY = {
    grab: ['Hey! Put me down!', 'Whoa whoa whoa!', 'Where are we going?!', 'Not the face!'],
    throw: ['AAAAAA!', 'Wheeeee!', 'I can fly!', 'Nooooo!'],
    land: ['Ow… my diaper.', 'Everything is spinning…', 'Did I level up?', 'I saw stars. Literally.'],
    getup: ["I'm okay!", 'Again! Again!', 'Ta-da!', 'Totally meant to do that.'],
  };
  const pick = a => a[Math.floor(Math.random() * a.length)];
  let sayTimer;
  function say(text, ms = 2200) {
    clearTimeout(sayTimer);
    $('#bubble').textContent = text; $('#bubble').hidden = false;
    sayTimer = setTimeout(renderCharacter, ms);
  }
  LU.Sprite.on((type, v) => {
    if (type === 'grab') { LU.Sfx.play('grab'); say(pick(SAY.grab)); }
    else if (type === 'throw') { LU.Sfx.play('throw', v); if (v > 2.5) say(pick(SAY.throw)); }
    else if (type === 'bonk') LU.Sfx.play('bonk', v);
    else if (type === 'land') { LU.Sfx.play('dizzy'); say(pick(SAY.land), 3000); }
    else if (type === 'getup') { LU.Sfx.play('getUp'); say(pick(SAY.getup)); }
  });

  /* ---------------- Boot ---------------- */
  // Migrate older saves: generic poses -> each skill's own animation, drop the old default name.
  for (const t of state.topics) if (LU.Sprite.has(t.id) && ['desk', 'workout', 'run', 'idle', 'lazy'].includes(t.pose) && t.pose !== t.id) t.pose = t.id;
  if (state.name === 'Qwen Buddy') state.name = 'Buddy';
  LU.Sprite.init($('#scene'));
  const penalties = G.applyPenalties(state);
  save();
  renderAll();
  if (penalties.length) setTimeout(() => showPenalty(penalties), 400);

  LU.Qwen.health().then(h => { qwen = h; renderSettings(); });

  // Re-check at midnight / while the tab stays open.
  setInterval(() => {
    const p = G.applyPenalties(state);
    if (p.length) { save(); renderAll(); showPenalty(p); } else renderDate();
  }, 60000);
})();
