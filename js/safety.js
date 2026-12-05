/* =====================================================================
 * Crisis safety net. A journal is where people write about their worst
 * days, so when an entry talks about suicide or self-harm the app shows a
 * fixed, gentle message with where to find help. The message is written
 * here, never by the AI, so it is always the same and always shown.
 *  - flags(text): a keyword check that works offline too (English + Arabic).
 *  - The AI also reads each entry and sets "crisis" when the meaning is
 *    there without these words (see ai-prompt.txt and js/qwen.js).
 * Best effort only: it can miss things and it can show up when it isn't
 * needed. It never blocks the entry or changes the XP.
 * ===================================================================== */
LU.Safety = (function () {
  const PATTERNS = [
    /\bsuicid(e|al)\b/i,
    /\bkill(ing)? my ?self\b/i,
    /\b(end|ending|take|taking) my (own )?life\b/i,
    /\b(want|wanna|ready) (to )?die\b/i,          // not "going to die": phones and exams "die" too
    /\bwish (that )?i (was|were) (dead|never born)\b/i,
    /\bbetter off (dead|without me)\b/i,
    /\bself[- ]?harm/i,
    /\b(hurt|hurting|cut|cutting|harm|harming) my ?self\b/i,
    /\b(don'?t|do not) want to (live|be alive|exist|wake up)\b/i,
    /\bno (reason|point) (to|in) (live|living|going on)\b/i,
    /\bnot want(ing)? to be alive\b/i,
    // Arabic
    /انتحار|انتحر|أنتحر/,
    /[اأ]قتل نفسي/,
    /[اأ]ريد [اأ]ن [اأ]موت|[اأ]بي [اأ]موت|[اأ]بغى [اأ]موت|ودي [اأ]موت|نفسي [اأ]موت/,
    /[اأ]ؤذي نفسي|[اأ]ذي نفسي|[اأ]جرح نفسي/,
  ];
  const flags = text => PATTERNS.some(p => p.test(String(text || '')));

  // The card. name = the companion's name (Buddy by default).
  function show(name) {
    if (typeof document === 'undefined') return;
    let card = document.getElementById('safetyCard');
    if (!card) {
      card = document.createElement('div');
      card.id = 'safetyCard';
      card.className = 'safety-card';
      card.setAttribute('role', 'dialog');
      card.setAttribute('aria-modal', 'true');
      card.setAttribute('aria-labelledby', 'safetyTitle');
      card.innerHTML = `
        <div class="safety-box">
          <h2 id="safetyTitle"></h2>
          <p>You don't have to carry this alone. If you might hurt yourself, please talk to someone right now.</p>
          <ul>
            <li>In danger right now: call your local emergency number.</li>
            <li>Free, private helplines in your country: <a href="https://findahelpline.com" target="_blank" rel="noopener">findahelpline.com</a></li>
            <li>In the US: call or text <a href="tel:988">988</a>.</li>
          </ul>
          <p>Telling someone you trust, like a friend, family member or teacher, helps too.</p>
          <button class="btn" type="button" data-safety-close>Okay</button>
        </div>`;
      card.addEventListener('click', e => {
        if (e.target === card || e.target.closest('[data-safety-close]')) card.hidden = true;
        const a = e.target.closest('a[href^="https:"]');
        if (a && LU.NATIVE && LU.Native) { e.preventDefault(); LU.Native.openBrowser(a.href); }
      });
      card.addEventListener('keydown', e => { if (e.key === 'Escape') card.hidden = true; });
      document.body.appendChild(card);
    }
    card.querySelector('#safetyTitle').textContent = `${name || 'Buddy'} is worried about you`;
    card.hidden = false;
    card.querySelector('[data-safety-close]').focus();
  }

  return { flags, show };
})();
