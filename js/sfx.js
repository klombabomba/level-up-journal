/* =====================================================================
 * Sound effects: real instruments recorded in LMMS (ui/sfx-sprite.mp3, made by
 * scripts/make-sfx.py). Until that file is loaded, or if it is missing, each sound
 * falls back to its synth recipe in SOUNDS below (oscillators and noise bursts).
 * The background song is ui/music-rayig.mp3.
 * Mute state is remembered per browser.
 * ===================================================================== */
LU.Sfx = (function () {
  const KEY = 'levelup.sfx.muted';
  let ac = null, master = null, noiseBuf = null;
  let muted = false;
  try { muted = localStorage.getItem(KEY) === '1'; } catch (e) { /* storage blocked */ }

  function audio() {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ac = new AC();
      master = ac.createGain(); master.gain.value = 0.32;
      const comp = ac.createDynamicsCompressor();
      master.connect(comp); comp.connect(ac.destination);
      noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ac.state === 'suspended') ac.resume();
    return ac;
  }

  /* One oscillator note with a pitch sweep and a quick envelope. */
  function tone({ type = 'square', f0 = 440, f1 = f0, dur = 0.1, vol = 0.25, delay = 0, slide = 'exp' }) {
    const a = audio(); if (!a) return;
    const t = a.currentTime + delay;
    const o = a.createOscillator(), g = a.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) slide === 'exp' ? o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + dur) : o.frequency.linearRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(master);
    o.start(t); o.stop(t + dur + 0.02);
  }

  /* Filtered noise burst (whooshes, thuds, sparkle). */
  function noise({ dur = 0.15, vol = 0.2, f0 = 1500, f1 = f0, q = 1.2, delay = 0, type = 'bandpass' }) {
    const a = audio(); if (!a) return;
    const t = a.currentTime + delay;
    const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    s.buffer = noiseBuf;
    f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(f1, 20), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(master);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.02);
  }

  const arp = (notes, step, opts = {}) => notes.forEach((f, i) => tone(Object.assign({ f0: f, dur: step * 1.6, delay: i * step }, opts)));

  /* ---------- Sound recipes ---------- */
  const SOUNDS = {
    // UI
    click: () => { tone({ f0: 900, f1: 1500, dur: 0.05, vol: 0.18 }); tone({ type: 'triangle', f0: 1800, dur: 0.04, vol: 0.1, delay: 0.03 }); },
    tab: () => { tone({ type: 'square', f0: 660, dur: 0.05, vol: 0.16 }); tone({ type: 'square', f0: 990, dur: 0.07, vol: 0.16, delay: 0.045 }); },
    chip: () => { tone({ type: 'triangle', f0: 1400, f1: 2200, dur: 0.06, vol: 0.2 }); noise({ dur: 0.04, vol: 0.05, f0: 6000, delay: 0.01 }); },
    link: () => tone({ type: 'triangle', f0: 1200, f1: 800, dur: 0.05, vol: 0.15 }),
    open: () => arp([520, 780, 1040], 0.04, { type: 'triangle', vol: 0.16 }),
    close: () => arp([1040, 780, 520], 0.04, { type: 'triangle', vol: 0.16 }),
    toggleOn: () => { tone({ f0: 500, f1: 1000, dur: 0.08, vol: 0.18 }); tone({ type: 'triangle', f0: 1500, dur: 0.06, vol: 0.12, delay: 0.07 }); },
    toggleOff: () => tone({ f0: 900, f1: 350, dur: 0.1, vol: 0.18 }),
    primary: () => { arp([523, 659, 784, 1047], 0.045, { vol: 0.17 }); noise({ dur: 0.25, vol: 0.06, f0: 3000, f1: 9000, delay: 0.1, type: 'highpass' }); },
    danger: () => { tone({ type: 'sawtooth', f0: 220, f1: 90, dur: 0.25, vol: 0.18 }); tone({ type: 'square', f0: 233, f1: 95, dur: 0.25, vol: 0.1 }); },
    error: () => { tone({ type: 'square', f0: 180, dur: 0.08, vol: 0.18 }); tone({ type: 'square', f0: 140, dur: 0.12, vol: 0.18, delay: 0.09 }); },
    type: () => noise({ dur: 0.05, vol: 0.025, f0: 3200, q: 0.8 }),                        // a soft pen scratch

    // Game events
    coin: () => { tone({ f0: 988, dur: 0.07, vol: 0.2 }); tone({ f0: 1319, dur: 0.25, vol: 0.2, delay: 0.07 }); },
    levelUp: () => {
      arp([523, 659, 784, 1047, 784, 1047, 1319, 1568], 0.075, { vol: 0.18 });
      arp([262, 330, 392, 523], 0.15, { type: 'triangle', vol: 0.2 });
      for (let i = 0; i < 6; i++) tone({ type: 'sine', f0: 2500 + Math.random() * 2000, dur: 0.08, vol: 0.06, delay: 0.5 + i * 0.06 });
    },
    penalty: () => arp([523, 466, 392, 311, 233], 0.11, { type: 'square', vol: 0.16 }),
    // Chest opening (shop): wooden rattles while it shakes, then a pop, a rising chime and sparkles.
    // `big` (Epic or better) adds a second, higher fanfare.
    chestShake: () => [0, 0.14, 0.28, 0.42, 0.56].forEach((d, i) => {
      noise({ dur: 0.06, vol: 0.1 + i * 0.03, f0: 700, f1: 250, type: 'lowpass', delay: d });
      tone({ type: 'square', f0: 120 + i * 18, f1: 70, dur: 0.06, vol: 0.08, delay: d });
    }),
    chestOpen: big => {
      tone({ type: 'square', f0: 1700, f1: 900, dur: 0.03, vol: 0.12 });                       // the latch clicks
      tone({ type: 'sawtooth', f0: 140, f1: 260, dur: 0.22, vol: 0.07, delay: 0.03, slide: 'lin' });   // the lid creaks up
      tone({ type: 'sawtooth', f0: 150, f1: 300, dur: 0.18, vol: 0.05, delay: 0.12, slide: 'lin' });
      noise({ dur: 0.08, vol: 0.14, f0: 400, f1: 150, type: 'lowpass', delay: 0.24 });           // and knocks open
      noise({ dur: 0.18, vol: 0.22, f0: 300, f1: 4000, q: 1.5 });
      tone({ type: 'triangle', f0: 200, f1: 900, dur: 0.16, vol: 0.2 });
      arp([523, 659, 784, 1047, 1319], 0.06, { vol: 0.16 });
      if (big) arp([1047, 1319, 1568, 2093], 0.08, { type: 'triangle', vol: 0.14 });
      for (let i = 0; i < 8; i++) tone({ type: 'sine', f0: 2400 + Math.random() * 2200, dur: 0.07, vol: 0.05, delay: 0.25 + i * 0.05 });
    },

    // A piece's rarity, 0 Common .. 4 Unsellable: the prize reveal grows with it.
    reveal: rank => {
      rank = Math.max(0, Math.min(4, rank | 0));
      if (rank === 0) { tone({ type: 'triangle', f0: 880, dur: 0.1, vol: 0.18 }); tone({ type: 'triangle', f0: 1175, dur: 0.18, vol: 0.16, delay: 0.09 }); return; }
      if (rank === 1) { arp([784, 988, 1319], 0.07, { type: 'triangle', vol: 0.18 }); tone({ type: 'sine', f0: 2637, dur: 0.25, vol: 0.06, delay: 0.22 }); return; }
      if (rank === 2) {                                             // Epic: a shimmering run up
        arp([659, 831, 988, 1319, 1661], 0.06, { vol: 0.15 });
        noise({ dur: 0.5, vol: 0.06, f0: 4000, f1: 9000, type: 'highpass', delay: 0.15 });
        for (let i = 0; i < 6; i++) tone({ type: 'sine', f0: 2000 + i * 300, dur: 0.08, vol: 0.05, delay: 0.3 + i * 0.05 });
        return;
      }
      if (rank === 3) {                                             // Legendary: a little fanfare and bells
        arp([523, 659, 784, 1047], 0.08, { vol: 0.17 });
        arp([784, 1047, 1319, 1568, 2093], 0.09, { type: 'triangle', vol: 0.15, delay: 0.35 });
        arp([262, 392, 523], 0.2, { type: 'triangle', vol: 0.18 });
        for (let i = 0; i < 10; i++) tone({ type: 'sine', f0: 2200 + Math.random() * 2500, dur: 0.09, vol: 0.05, delay: 0.5 + i * 0.06 });
        return;
      }
      // Unsellable: something strange and rare: a low swell, a minor run and a glassy ring.
      tone({ type: 'sawtooth', f0: 55, f1: 110, dur: 0.6, vol: 0.12, slide: 'lin' });
      arp([440, 523, 622, 880, 1047, 1245], 0.09, { type: 'square', vol: 0.12, delay: 0.2 });
      for (let i = 0; i < 4; i++) tone({ type: 'sine', f0: 1760 * (1 + i * 0.5), f1: 1760 * (1 + i * 0.5) * 0.98, dur: 0.6, vol: 0.05, delay: 0.75 + i * 0.04 });
    },
    // Trying a piece on in the shop or wardrobe: a short blip that rises with its rarity.
    tierTap: rank => {
      rank = Math.max(0, Math.min(4, rank | 0));
      tone({ type: 'triangle', f0: 700 + rank * 160, f1: 1000 + rank * 260, dur: 0.06, vol: 0.14 });
      if (rank >= 2) tone({ type: 'sine', f0: 1800 + rank * 300, dur: 0.08, vol: 0.06, delay: 0.05 });
      if (rank >= 3) tone({ type: 'sine', f0: 2600 + rank * 300, dur: 0.1, vol: 0.05, delay: 0.1 });
    },

    // Ragdoll
    grab: () => { tone({ type: 'triangle', f0: 250, f1: 800, dur: 0.14, vol: 0.28 }); tone({ type: 'square', f0: 1200, f1: 1600, dur: 0.05, vol: 0.06, delay: 0.1 }); },
    throw: v => { noise({ dur: 0.3, vol: Math.min(0.25, 0.08 + v * 0.03), f0: 400, f1: 3000, q: 2 }); if (v > 4) tone({ type: 'sine', f0: 600, f1: 1400, dur: 0.35, vol: 0.12, slide: 'lin' }); },
    bonk: v => {
      const k = Math.min(1, v / 6);
      tone({ type: 'square', f0: 140 + k * 120, f1: 50, dur: 0.12 + k * 0.08, vol: 0.12 + k * 0.2 });
      noise({ dur: 0.08, vol: 0.06 + k * 0.18, f0: 900, f1: 200, type: 'lowpass' });
      if (k > 0.55) tone({ type: 'triangle', f0: 700 + Math.random() * 300, f1: 300, dur: 0.15, vol: 0.12, delay: 0.02 });
    },
    tap: () => tone({ type: 'triangle', f0: 950 + Math.random() * 150, f1: 620, dur: 0.05, vol: 0.08 }),   // ceiling patched, a trowel tap
    squeak: () => tone({ type: 'sine', f0: 1400, f1: 2400, dur: 0.09, vol: 0.12 }),
    dizzy: () => [0, 0.16, 0.32].forEach(d => { tone({ type: 'sine', f0: 2200, f1: 2800, dur: 0.07, vol: 0.09, delay: d }); tone({ type: 'sine', f0: 2600, f1: 2000, dur: 0.06, vol: 0.07, delay: d + 0.07 }); }),
    getUp: () => arp([392, 523, 659], 0.06, { type: 'triangle', vol: 0.18 }),
    fall: () => { tone({ type: 'sine', f0: 1400, f1: 500, dur: 1.2, vol: 0.1 }); noise({ dur: 1.4, vol: 0.06, f0: 500, f1: 1400, q: 0.9 }); },
  };

  /* ---------- Recorded sounds: real instruments from LMMS (scripts/make-sfx.py), all in one file.
   * ui/sfx-sprite.json says where each sound starts and how long it is. Until the file is
   * ready (or if it fails) the synth recipes above play instead. ---------- */
  let spriteBytes = null, sprite = null, spriteMap = null, spriteDecoding = false;
  try {
    Promise.all([fetch('ui/sfx-sprite.json').then(r => r.json()), fetch('ui/sfx-sprite.mp3').then(r => r.arrayBuffer())])
      .then(([map, bytes]) => { spriteMap = map; spriteBytes = bytes; decodeSprite(); })
      .catch(() => { /* offline without the file: keep the synth */ });
  } catch (e) { /* no fetch */ }
  // Decoded right away, before the first tap, so even the first click sounds recorded.
  // An offline context needs no tap; its buffer plays fine in the live one.
  function decodeSprite() {
    if (sprite || spriteDecoding || !spriteBytes) return;
    const Off = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const ctx = ac || (Off ? new Off(2, 1, 44100) : null);
    if (!ctx) return;
    spriteDecoding = true;
    const done = buf => { sprite = buf; spriteBytes = null; }, fail = () => { spriteDecoding = false; };
    const p = ctx.decodeAudioData(spriteBytes.slice(0), done, fail);
    if (p && p.catch) p.catch(fail);
  }
  const clampRank = r => Math.max(0, Math.min(4, r | 0));
  // Which recorded sound a call plays, how loud (0..1) and at what speed (pitch).
  function pick(name, arg) {
    const wobble = 0.97 + Math.random() * 0.06;                  // a little different every time
    switch (name) {
      case 'reveal': return [name + clampRank(arg), 1, 1];
      case 'tierTap': return [name + clampRank(arg), 1, 1];
      case 'chestOpen': return [arg ? 'chestOpenBig' : 'chestOpen', 1, 1];
      case 'bonk': { const k = Math.min(1, (+arg || 0) / 6); return [k > 0.55 ? 'bonkHard' : 'bonk', 0.5 + 0.5 * k, wobble]; }
      case 'throw': { const v = +arg || 0; return [v > 4 ? 'throwHard' : 'throw', Math.min(1, 0.5 + v * 0.06), wobble]; }
      case 'type': return ['pen' + (Math.random() * 3 | 0), 1, 0.92 + Math.random() * 0.16];   // one of three pen scratches
      case 'click': case 'tab': case 'tap': case 'grab': case 'chestShake': case 'squeak': return [name, 1, wobble];
      default: return [name, 1, 1];
    }
  }
  function playRecorded(name, arg) {
    const a = audio(); if (!a) return false;
    decodeSprite();
    if (!sprite || a.state === 'closed') return false;       // on the first tap it starts as the audio wakes
    const [key, vol, rate] = pick(name, arg), spot = spriteMap[key];
    if (!spot) return false;
    const s = a.createBufferSource(), g = a.createGain();
    s.buffer = sprite; s.playbackRate.value = rate; g.gain.value = vol;
    s.connect(g); g.connect(master);
    s.start(a.currentTime, spot[0], spot[1]);
    return true;
  }

  let lastPlay = {};
  function play(name, arg) {
    if (muted || !SOUNDS[name]) return;
    const now = performance.now();
    if (lastPlay[name] && now - lastPlay[name] < 35) return;     // avoid stacking the same sound
    lastPlay[name] = now;
    try { if (!playRecorded(name, arg)) SOUNDS[name](arg); } catch (e) { /* audio not available */ }
    if (name === 'fall') startFallWind();
  }

  /* Falling from the sky: wind that loops until he lands. fallLevel(0..1) makes it louder as the
   * ground gets close; stopFall() fades it out (the game calls it when he hits the ground). */
  let fallSrc = null, fallGain = null, fallTimer = 0;
  function startFallWind() {
    const a = audio(), spot = spriteMap && spriteMap.fallWind;
    if (muted || !a || !sprite || !spot) return;
    stopFall(0.05);
    const s = a.createBufferSource(), g = a.createGain(), t = a.currentTime;
    s.buffer = sprite; s.loop = true; s.loopStart = spot[0]; s.loopEnd = spot[0] + spot[1];
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.2, t + 1.2);
    s.connect(g); g.connect(master); s.start(t, spot[0]);
    fallSrc = s; fallGain = g;
    clearTimeout(fallTimer); fallTimer = setTimeout(() => stopFall(), 90000);   // never forever
  }
  function fallLevel(k) {
    if (!fallGain) return;
    k = Math.max(0, Math.min(1, +k || 0));
    fallGain.gain.setTargetAtTime(0.2 + 0.3 * k, ac.currentTime + 1.2, 0.3);
  }
  function stopFall(fade = 0.25) {
    clearTimeout(fallTimer);
    if (!fallSrc) return;
    const s = fallSrc, g = fallGain, t = ac.currentTime;
    fallSrc = fallGain = null;
    g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), t);
    g.gain.linearRampToValueAtTime(0, t + fade);
    try { s.stop(t + fade + 0.05); } catch (e) { /* already stopped */ }
  }

  function setMuted(m) {
    muted = !!m;
    if (muted) stopFall();
    try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch (e) { /* ignore */ }
  }

  /* ---------- Background music: "Rayig", a calm lo-fi loop (ui/music-rayig.mp3, made in LMMS by
   * scripts/make-music.py). It loops with no seam on the audio clock. ---------- */
  const MUSIC_KEY = 'levelup.music';
  const SONG = { src: 'ui/music-rayig.mp3', loop: 48 };     // loop length in seconds
  let musicOn = true;
  try { musicOn = localStorage.getItem(MUSIC_KEY) !== '0'; } catch (e) { /* storage blocked */ }
  let musicGain = null, songBuf = null, songLoad = null, songSrc = null, songStart = 0, playing = false;
  function loadSong(a) {
    if (!songLoad) songLoad = fetch(SONG.src).then(r => r.arrayBuffer())
      .then(b => new Promise((ok, no) => a.decodeAudioData(b, ok, no)))
      .then(buf => {
        // MP3 adds a few silent samples at the start; begin the loop at the first sound.
        const d = buf.getChannelData(0); let i = 0;
        while (i < d.length && Math.abs(d[i]) < 1e-4) i++;
        songStart = i / buf.sampleRate; songBuf = buf; return buf;
      }).catch(() => { songLoad = null; });
    return songLoad;
  }
  function resumeMusic() {
    if (!musicOn || playing || document.hidden) return;
    try {
      const a = audio(); if (!a) return;
      if (!musicGain) { musicGain = a.createGain(); musicGain.gain.value = 0.7; musicGain.connect(master); }
      playing = true;
      loadSong(a).then(buf => {
        if (!buf) { playing = false; return; }                // load failed: the next tap tries again
        if (!playing || songSrc) return;
        const s = a.createBufferSource();
        s.buffer = buf; s.loop = true;
        s.loopStart = songStart; s.loopEnd = Math.min(buf.duration, songStart + SONG.loop);
        s.connect(musicGain);
        const t = a.currentTime + 0.05;                     // fade in softly
        musicGain.gain.cancelScheduledValues(t); musicGain.gain.setValueAtTime(0.0001, t);
        musicGain.gain.exponentialRampToValueAtTime(0.7, t + 1.5);
        s.onended = () => {                                  // it loops forever; if it stops anyway, start again
          if (songSrc !== s) return;
          songSrc = null; playing = false; resumeMusic();
        };
        s.start(t, songStart); songSrc = s;
      });
    } catch (e) { playing = false; /* audio not available */ }
  }
  function pauseMusic() {
    playing = false;
    if (songSrc) { const s = songSrc; songSrc = null; try { s.stop(); } catch (e) { /* already stopped */ } }
  }
  function setMusic(on) {
    musicOn = !!on;
    try { localStorage.setItem(MUSIC_KEY, musicOn ? '1' : '0'); } catch (e) { /* ignore */ }
    if (musicOn) resumeMusic(); else pauseMusic();
  }

  // Any tap or key starts the music if it is not playing yet (browsers need one first).
  document.addEventListener('pointerdown', () => resumeMusic(), true);
  document.addEventListener('keydown', () => resumeMusic(), true);

  // Writing in the journal: a calm pen scratch as you type (not more than about 11 a second).
  let lastPen = 0;
  document.addEventListener('input', e => {
    if (!e.target || !e.target.matches || !e.target.matches('textarea')) return;
    const now = performance.now();
    if (now - lastPen < 90) return;
    lastPen = now; play('type');
  });

  return { play, stopFall, fallLevel, setMuted, isMuted: () => muted, setMusic, musicOn: () => musicOn, resumeMusic, pauseMusic, SOUNDS: Object.keys(SOUNDS) };
})();
