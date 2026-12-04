/* Art kit sheet: renders every sprite from js/sprite.js, plus a mock-up of the proposed
 * inventory (categories, rarity, layout). Local tool only (tools/ is not served when hosted). */
(function () {
  const S = LU.Sprite, $ = s => document.querySelector(s);
  const ITEMS = S.items(), PROPS = S.props(), CATS = S.CATEGORIES;
  const cv = (w, h, cls) => Object.assign(document.createElement('canvas'), { width: w, height: h, className: cls || '' });
  const cell = (canvas, label) => { const d = document.createElement('div'); d.className = 'cell'; d.append(canvas, label); return d; };
  const NAMES = { rooms: { home: 'Home', bedroom: 'Bedroom', library: 'Library', office: 'Office', studio: 'Art studio', outdoor: 'Park', gym: 'Gym', zen: 'Zen room', musicroom: 'Music room', kitchen: 'Kitchen', livingroom: 'Living room' } };
  const sceneName = id => NAMES.rooms[id] || id;

  // ---- 1. Ramps ----
  const BASES = [['Red', '#e53935'], ['Orange', '#f57c00'], ['Gold', '#ffc107'], ['Leaf', '#43a047'], ['Teal', '#26a69a'], ['Sky', '#3f6fd8'],
    ['Violet', '#7e57c2'], ['Pink', '#ff4f9a'], ['Wood', '#8d5a36'], ['Skin', '#ffad60'], ['Steel', '#78909c'], ['Ink', '#2b2b3a']];
  for (const [name, base] of BASES) {
    const r = S.ramp(base), d = document.createElement('div');
    d.className = 'ramp';
    d.innerHTML = ['o', 'd', 'b', 'l', 'g'].map(k => `<span class="sw" style="background:${r[k]}" title="${k} ${r[k]}"></span>`).join('') + `<span>${name}</span>`;
    $('#ramps').append(d);
  }

  // ---- 2. Characters ----
  const outfitCanvas = (o, w = 96, h = 160) => { const c = cv(w, h); S.renderOutfit(c, o); return c; };
  for (const it of ITEMS.filter(i => i.slot === 'skin')) $('#skins').append(cell(outfitCanvas({ skin: it.id, shirt: 'tee', pants: 'denim' }), it.name));
  const LOOKS = [
    ['Starter', { hat: 'cap', glasses: 'round', shirt: 'tee', pants: 'denim', skin: 'peach' }],
    ['Cozy', { hat: 'beanie', shirt: 'hoodie', pants: 'cargo', skin: 'light' }],
    ['Gentleman', { hat: 'tophat', glasses: 'monocle', shirt: 'suit', pants: 'blackpants', skin: 'brown' }],
    ['Wizard', { hat: 'wizard', glasses: 'stars', shirt: 'sweater', pants: 'plaid', skin: 'tan' }],
    ['Beach day', { hat: 'bob', glasses: 'shades', shirt: 'hawaii', pants: 'swim', skin: 'mint' }],
    ['Cyber', { hat: 'phones', glasses: 'visor', shirt: 'jacket', pants: 'redshorts', skin: 'sky' }],
    ['Royal', { hat: 'crown', glasses: 'hearts', shirt: 'star', pants: 'plaid', skin: 'peach' }],
    ['Sailor', { hat: 'spiky', shirt: 'stripes', pants: 'denim', skin: 'tan' }],
    ['Artist', { hat: 'beret', shirt: 'stripes', pants: 'blackpants', skin: 'light' }],
    ['Party', { hat: 'party', shirt: 'star', pants: 'swim', skin: 'brown' }],
    ['Curly', { hat: 'curly', glasses: 'round', shirt: 'sweater', pants: 'cargo', skin: 'peach' }],
  ];
  for (const [name, o] of LOOKS) $('#outfits').append(cell(outfitCanvas(o), name));

  // ---- 3. Clothing / 4. Objects ----
  // Icons are drawn at twice their CSS size so the pixels stay sharp on high-density screens.
  const sized = (w, h) => { const c = cv(w * 2, h * 2); c.style.width = w + 'px'; c.style.height = h + 'px'; return c; };
  const itemIcon = (id, size = 72) => { const c = sized(size, size); S.renderItem(c, id); return c; };
  const propIcon = (id, size = 72) => { const c = sized(size, size); S.renderProp(c, id); return c; };
  const sceneIcon = (id, w = 160, h = 112, night) => { const c = sized(w, h); S.renderScene(c, id, { night, buddy: false }); return c; };
  const thingsIn = cat => (cat === 'rooms' ? S.SCENES.map(id => ({ id, cat, name: sceneName(id), scene: true }))
    : ITEMS.filter(i => i.cat === cat).concat(PROPS.filter(p => p.cat === cat).map(p => Object.assign({ prop: true }, p))));
  const iconFor = (t, size) => (t.scene ? sceneIcon(t.id, size * 2, Math.round(size * 1.4)) : t.prop ? propIcon(t.id, size) : itemIcon(t.id, size));
  for (const [host, group] of [['#wear', 'wear'], ['#objects', 'room']]) {
    for (const c of CATS.filter(k => k.group === group && k.id !== 'rooms')) {
      const h = document.createElement('h3'); h.innerHTML = `${c.name} <small>${thingsIn(c.id).length}</small>`;
      const row = document.createElement('div'); row.className = 'row';
      for (const t of thingsIn(c.id)) row.append(cell(iconFor(t, 72), t.name));
      $(host).append(h, row);
    }
  }
  // Wearables on Buddy, so the fit is visible too.
  const h = document.createElement('h3'); h.innerHTML = 'On Buddy <small>each wearable worn over the starter outfit</small>';
  const row = document.createElement('div'); row.className = 'row';
  for (const it of ITEMS.filter(i => i.slot !== 'skin')) row.append(cell(outfitCanvas({ shirt: 'tee', pants: 'denim', [it.slot]: it.id }, 96, 160), it.name));
  $('#wear').append(h, row);

  // ---- 5. Backgrounds ----
  for (const id of S.SCENES) for (const night of [false, true]) {
    const c = cv(320, 224); S.renderScene(c, id, { night, outfit: { shirt: 'tee', pants: 'denim' } });
    $('#scenes').append(cell(c, `${sceneName(id)}${night ? ' · night' : ''}`));
  }

  // ---- 6. Inventory ----
  const RARITY = [['Starter', 'starter', 0], ['Common', 'common', 1], ['Rare', 'rare', 50], ['Epic', 'epic', 90], ['Legendary', 'legend', 130]];
  const rarity = t => (t.price ? RARITY.slice().reverse().find(r => t.price >= r[2]) : RARITY[0]);
  const SLOT_NOTE = { hair: 'worn in the hat slot', hats: 'hat slot', face: 'glasses slot (+ headphones)', tops: 'shirt slot', bottoms: 'shorts slot', skin: 'body',
    rooms: 'whole background', furniture: 'floor items', decor: 'wall and shelf items', gear: 'desk items' };
  const state = { group: 'wear', sel: 'cap', coins: 240, owned: new Set(['beanie', 'spiky', 'shades', 'hoodie', 'redshorts', 'mint']),
    wear: { hat: 'cap', glasses: 'round', shirt: 'tee', pants: 'denim', skin: 'peach' } };
  const find = id => ITEMS.find(i => i.id === id) || PROPS.find(p => p.id === id) || (S.SCENES.includes(id) ? { id, name: sceneName(id), scene: true, cat: 'rooms' } : null);
  const owns = t => !t.price || state.owned.has(t.id);
  const isOn = t => t.slot && state.wear[t.slot] === t.id;

  for (const [name, cls] of RARITY.map(r => [r[0], r[1]])) $('#legend').insertAdjacentHTML('beforeend', `<span><i style="background:var(--r-${cls})"></i>${name}</span>`);

  function renderRail() {
    const rail = $('#rail'); rail.innerHTML = '';
    for (const c of CATS.filter(k => k.group === state.group)) {
      const things = thingsIn(c.id), b = document.createElement('button');
      b.className = 'chip'; b.dataset.cat = c.id;
      b.append(iconFor(things[0], 32), c.name);
      b.insertAdjacentHTML('beforeend', `<span class="n">${things.length}</span>`);
      b.addEventListener('click', () => { const sec = document.getElementById('cat-' + c.id); $('#list').scrollTop = sec.offsetTop - $('#list').offsetTop - 4; mark(c.id); });
      rail.append(b);
    }
  }
  function mark(cat) { document.querySelectorAll('.chip').forEach(b => b.setAttribute('aria-current', String(b.dataset.cat === cat))); }
  function renderList() {
    const list = $('#list'); list.innerHTML = '';
    for (const c of CATS.filter(k => k.group === state.group)) {
      const things = thingsIn(c.id), have = things.filter(owns).length;
      const sec = document.createElement('div'); sec.id = 'cat-' + c.id;
      sec.innerHTML = `<div class="group-h"><b>${c.name}</b><span>${have}/${things.length} owned</span></div>`;
      const grid = document.createElement('div'); grid.className = 'grid';
      for (const t of things) {
        const b = document.createElement('button'), r = rarity(t);
        b.className = 'tile' + (t.scene ? ' wide' : '') + (isOn(t) ? ' on' : '') + (owns(t) ? '' : ' locked');
        b.setAttribute('aria-pressed', String(state.sel === t.id));
        b.setAttribute('aria-label', `${t.name}, ${r[0]}${owns(t) ? '' : `, ${t.price} coins`}${isOn(t) ? ', wearing' : ''}`);
        b.append(t.scene ? sceneIcon(t.id, 160, 80) : iconFor(t, 64));
        if (!owns(t)) b.insertAdjacentHTML('beforeend', `<span class="tag"><span class="coin"></span>${t.price}</span>`);
        b.insertAdjacentHTML('beforeend', `<span class="bar" style="background:var(--r-${r[1]})"></span>`);
        b.addEventListener('click', () => { state.sel = t.id; renderList(); renderDetail(); });
        grid.append(b);
      }
      sec.append(grid); list.append(sec);
    }
    mark(CATS.find(k => k.group === state.group).id);
  }
  function renderDetail() {
    const t = find(state.sel), d = $('#detail'), r = rarity(t);
    d.innerHTML = '';
    const pic = cv(96, 160);
    if (t.slot) S.renderOutfit(pic, Object.assign({}, state.wear, { [t.slot]: t.id }));
    else if (t.prop) S.renderProp(pic, t.id); else S.renderScene(pic, t.id, {});
    const info = document.createElement('div');
    const cat = CATS.find(k => k.id === t.cat);
    info.innerHTML = `<b>${t.name}</b><div class="meta">${cat.name} · ${SLOT_NOTE[t.cat]}</div><span class="rar" style="background:var(--r-${r[1]})">${r[0]}</span>`;
    const btn = document.createElement('button');
    btn.textContent = !t.slot ? 'Place' : isOn(t) ? 'Wearing' : owns(t) ? 'Wear' : `Buy ${t.price}`;
    btn.addEventListener('click', () => {
      if (!t.slot) return;
      if (!owns(t)) { if (state.coins < t.price) return; state.coins -= t.price; state.owned.add(t.id); $('#coins').textContent = state.coins; }
      state.wear[t.slot] = t.id; renderList(); renderDetail();
    });
    d.append(pic, info, btn);
  }
  document.querySelectorAll('.seg button').forEach(b => b.addEventListener('click', () => {
    state.group = b.dataset.group;
    document.querySelectorAll('.seg button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    state.sel = thingsIn(CATS.find(k => k.group === state.group).id)[0].id;
    renderRail(); renderList(); renderDetail(); $('#list').scrollTop = 0;
  }));
  $('#list').addEventListener('scroll', () => {
    const list = $('#list'); let cur = null;
    for (const sec of list.children) if (sec.offsetTop - list.offsetTop - 10 <= list.scrollTop) cur = sec.id.slice(4);
    if (cur) mark(cur);
  });
  renderRail(); renderList(); renderDetail();

  // Category map: each category with its count, slot and first few things.
  for (const c of CATS) {
    const things = thingsIn(c.id), d = document.createElement('div');
    d.className = 'cat';
    d.innerHTML = `<b><span>${c.name}</span><span>${things.length}</span></b><div class="slot">${SLOT_NOTE[c.id]}</div>`;
    const th = document.createElement('div'); th.className = 'thumbs';
    for (const t of things.slice(0, 4)) th.append(t.scene ? sceneIcon(t.id, 48, 34) : iconFor(t, 34));
    d.append(th);
    $(c.group === 'wear' ? '#mapWear' : '#mapRoom').append(d);
  }
})();
