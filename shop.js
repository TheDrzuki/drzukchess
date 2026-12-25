// shop, DrzukCoins and item locks. Items the admin has not listed stay free for everyone
const $ = id => document.getElementById(id);
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const COIN = '<svg class="coin" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="#f5c542" stroke="#9a6b08" stroke-width="2"/><circle cx="12" cy="12" r="6" fill="none" stroke="#9a6b08"/><path d="M10 8h2q4 0 4 4t-4 4h-2z" fill="#9a6b08"/></svg>';
const SELECT = { board: 'boardTheme', pieces: 'pieces', banner: 'pBanner', sound: 'soundPack', title: 'titlePick', clothes: 'ccClothes', accessory: 'ccAccessory' };
const api = (path, options) => window.dz.call('/rest/v1/' + path, options);
const rpc = (name, body) => api('rpc/' + name, { method: 'POST', body });
const el = (tag, text = '', props = {}) => Object.assign(document.createElement(tag), { textContent: text, ...props });
const guard = fn => async () => { try { await fn(); } catch (e) { $('shopMsg').textContent = e.message; alert(e.message); } };
let items = [], owned = new Set(), coins = 0;
const usable = i => i.free || owned.has(i.id);
const valueOf = i => i.kind === 'board' && i.ref.startsWith('#') ? `${i.ref},custom` : i.kind === 'banner' ? i.name : i.ref;

// add shop-only things to their menus once owned, and remember what is locked
function unlock() {
  const locked = [];
  for (const i of items) {
    const select = $(SELECT[i.kind]), value = valueOf(i);
    if (usable(i)) {
      if (i.kind === 'banner') window.dispatchEvent(new CustomEvent('banner', { detail: { name: i.name, css: i.ref } }));
      else if (![...select.options].some(o => o.value === value)) select.add(new Option(i.kind === 'title' ? i.ref : i.name.replace(/^Title: /, ''), value));
    } else locked.push(`${SELECT[i.kind]}:${value}`);
  }
  localStorage.setItem('locked', JSON.stringify(locked));
  $('soundPack').value = localStorage.getItem('soundPack') || '';
  $('titlePick').value = localStorage.getItem('title') || '';
  $('myTitle').textContent = localStorage.getItem('title') || '';
  markLocks();
}
function markLocks() {
  const locked = new Set(read('locked', []));
  for (const id of ['boardTheme', 'pieces']) {
    const options = [...$(id).options];
    [...$(id + 'Grid').children].forEach((b, n) => b.classList.toggle('shopLocked', locked.has(`${id}:${options[n]?.value}`)));
  }
}
for (const id of ['boardThemeGrid', 'piecesGrid']) {
  new MutationObserver(markLocks).observe($(id), { childList: true });
  $(id).addEventListener('click', e => { if (e.target.closest('.shopLocked')) { e.stopPropagation(); alert('Locked. You can buy this in the Shop.'); } }, true);
}

async function load() {
  if (!window.dz?.me()?.approved) { $('shopMsg').textContent = 'Log in with an approved account to use the shop.'; return; }
  await rpc('earn', { reason: 'daily' });
  // rewards for things done in the app; the server pays each one only once
  const chapters = Math.floor(((read('puzzles', { level: 1 }).level) - 1) / 20);
  const wins = read('history', []).filter(g => g.elo >= 1000 && g.pgn.includes(`[Result "${g.color === 'w' ? '1-0' : '0-1'}"]`)).map(g => `bot:${g.id}`);
  const claimed = new Set(read('claimed', []));
  for (const reason of [...Array.from({ length: chapters }, (_, i) => `chapter:${i + 1}`), ...wins]) if (!claimed.has(reason)) { await rpc('earn', { reason }); claimed.add(reason); }
  localStorage.setItem('claimed', JSON.stringify([...claimed]));
  const [list, mine, [profile]] = await Promise.all([api('shop_items?select=*&order=kind,price'), api('inventory?select=item_id'), api(`profiles?id=eq.${window.dz.me().id}&select=coins`)]);
  items = list; owned = new Set(mine.map(x => x.item_id)); coins = profile.coins;
  unlock(); render();
}
function render() {
  $('coins').innerHTML = `${COIN} <b>${coins}</b> DrzukCoins`;
  $('shopMsg').textContent = '';
  $('shopList').innerHTML = '';
  for (const i of items.filter(x => !x.free && (!x.until || Date.parse(x.until) > Date.now()))) {
    const price = Math.ceil(i.price * (100 - i.discount) / 100), card = el('div', '', { className: 'item' });
    const art = el('i');
    if (i.kind === 'board' && i.ref.startsWith('#')) { const [l, d] = i.ref.split(','); art.style.background = `conic-gradient(${d} 25%,${l} 0 50%,${d} 0 75%,${l} 0)`; }
    else if (i.kind === 'banner') art.style.background = i.ref;
    else art.textContent = { title: '🏷', sound: '🔊', pieces: '♞', board: '▦' }[i.kind];
    const button = el('button', '', { disabled: owned.has(i.id) });
    button.innerHTML = owned.has(i.id) ? 'Owned' : `${COIN} ${price}`;
    button.onclick = guard(async () => { if (confirm(`Buy ${i.name} for ${price} DrzukCoins?`)) { await rpc('buy', { item: i.id }); await load(); } });
    card.append(art, el('b', i.name), el('small', [i.discount ? `${i.discount}% off` : '', i.until ? `until ${new Date(i.until).toLocaleDateString()}` : ''].filter(Boolean).join(' · ')), button);
    $('shopList').append(card);
  }
}

async function admin() {
  const box = $('adminShop'); box.innerHTML = '';
  if (!window.dz?.me()?.is_admin) return;
  const [list, people] = await Promise.all([api('shop_items?select=*&order=id'), api('profiles?select=id,username&order=username')]);
  const input = (props) => el('input', '', props);
  const button = (text, fn) => el('button', text, { onclick: guard(async () => { await fn(); await admin(); await load(); }) });
  box.append(el('h3', 'Shop items (name, price, % off, sale end, free)'));
  for (const i of list) {
    const row = el('div', '', { className: 'person' });
    const name = input({ value: i.name }), price = input({ type: 'number', value: i.price }), off = input({ type: 'number', value: i.discount }), until = input({ type: 'date', value: i.until?.slice(0, 10) || '' }), free = input({ type: 'checkbox', checked: i.free });
    row.append(el('span', i.kind), name, price, off, until, free,
      button('Save', () => api(`shop_items?id=eq.${i.id}`, { method: 'PATCH', body: { name: name.value, price: +price.value, discount: +off.value, until: until.value || null, free: free.checked } })),
      button('Delete', async () => { if (confirm(`Delete ${i.name}? Owners lose it.`)) await api(`shop_items?id=eq.${i.id}`, { method: 'DELETE' }); }));
    box.append(row);
  }
  const kind = el('select'); for (const k of Object.keys(SELECT)) kind.add(new Option(k));
  const name = input({ placeholder: 'Item name' }), ref = input({ placeholder: 'Value' }), price = input({ type: 'number', placeholder: 'Price' });
  box.append(el('h3', 'Add an item'), el('p', 'Value: board = #light,#dark · pieces = set id · banner = CSS color or gradient · title = the text · sound = deep, arcade or glass'), kind, name, ref, price,
    button('Add', () => api('shop_items', { method: 'POST', body: { kind: kind.value, name: name.value.trim(), ref: ref.value.trim(), price: +price.value } })));
  const who = el('select'); for (const p of people) who.add(new Option(p.username, p.id));
  const amount = input({ type: 'number', placeholder: 'Coins (negative removes)' }), what = el('select'); for (const i of list) what.add(new Option(i.name, i.id));
  box.append(el('h3', 'Players'), who, amount, button('Change coins', () => rpc('admin_coins', { target: who.value, amount: +amount.value })), what,
    button('Unlock item', () => api('inventory', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates' }, body: { user_id: who.value, item_id: +what.value } })));
}
$('soundPack').onchange = () => localStorage.setItem('soundPack', $('soundPack').value);
$('titlePick').onchange = () => { localStorage.setItem('title', $('titlePick').value); $('myTitle').textContent = $('titlePick').value; };
$('tab-shop').addEventListener('click', guard(load));
$('tab-admin').addEventListener('click', guard(admin));
setTimeout(() => load().catch(() => {}), 4000);
markLocks();
