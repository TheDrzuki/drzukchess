// accounts, progress sync, friends and admin (Supabase REST API)
const URL_ = 'https://dngxwdvzskgydxnyzgsj.supabase.co';
const KEY = 'sb_publishable_QDJfuP9cpHvuEyTA8dR_1w_Rgh3Unm-';
const $ = id => document.getElementById(id);
const read = (k, d = null) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
let session = read('session'), me = null;

async function call(path, { method = 'GET', body, headers = {} } = {}) {
  if (session?.expires_at * 1000 < Date.now() + 60000) await token('refresh_token', { refresh_token: session.refresh_token });
  const r = await fetch(URL_ + path, { method, body: body && JSON.stringify(body), headers: { apikey: KEY, 'Content-Type': 'application/json', ...(session && { Authorization: 'Bearer ' + session.access_token }), ...headers } });
  const text = await r.text(), data = text ? JSON.parse(text) : null;
  if (!r.ok) throw new Error(data?.msg || data?.error_description || data?.message || 'Server error ' + r.status);
  return data;
}
async function token(type, body) {
  const old = session; session = null;
  try { session = await call('/auth/v1/token?grant_type=' + type, { method: 'POST', body }); write('session', session); }
  catch (e) { session = old; throw e; }
}
// players log in with a username; Supabase needs an email, so one is made from the name
const email = name => `${name.toLowerCase()}@players.drzukchess.app`;

// ---- progress sync ----
const PROGRESS = ['claimed', 'matches', 'mp', 'done', 'phases', 'tally', 'days', 'visits', 'history', 'mistakes', 'puzzles', 'crowns', 'unlocked', 'playtime', 'best'];
const PREFS = ['character', 'showcase', 'soundPack', 'title', 'profile', 'user', 'flame', 'pieces', 'boardTheme', 'appTheme', 'hand', 'fx', 'volume', 'customSet', 'customBoard'];
const snapshot = () => Object.fromEntries([...PROGRESS, ...PREFS].map(k => [k, localStorage.getItem(k)]).filter(x => x[1] !== null));
// keep the best of both sides: nothing earned offline or elsewhere gets lost
function merge(a, b) {
  if (a === undefined) return b;
  if (b === undefined) return a;
  if (typeof a === 'number') return Math.max(a, b);
  if (typeof a === 'boolean') return a || b;
  if (Array.isArray(a)) {
    const all = new Map();
    for (const x of [...a, ...b]) { const k = x.id ?? x.fen ?? JSON.stringify(x); all.set(k, all.has(k) ? { ...all.get(k), ...x, solved: all.get(k).solved || x.solved, acc: x.acc ?? all.get(k).acc } : x); }
    return [...all.values()].sort((x, y) => (y.id || 0) - (x.id || 0)).slice(0, 500);
  }
  if (a && typeof a === 'object') {
    if ('level' in a) return a.level > b.level || (a.level === b.level && a.solved > b.solved) ? a : b;
    return Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map(k => [k, merge(a[k], b[k])]));
  }
  return a;
}
const parse = s => { try { return JSON.parse(s); } catch { return s; } };
async function pull() {
  const [row] = await call(`/rest/v1/saves?user_id=eq.${me.id}&select=data`);
  const server = row?.data || {}, before = JSON.stringify(snapshot());
  // a different account on this PC must not inherit the previous player's progress
  const owner = localStorage.getItem('owner');
  if (owner && owner !== me.id) for (const k of [...PROGRESS, ...PREFS]) localStorage.removeItem(k);
  localStorage.setItem('owner', me.id);
  const local = snapshot();
  for (const k of PROGRESS) if (server[k] !== undefined) localStorage.setItem(k, JSON.stringify(merge(local[k] === undefined ? undefined : parse(local[k]), parse(server[k]))));
  for (const k of PREFS) if (server[k] !== undefined) localStorage.setItem(k, server[k]);
  await push();
  if (JSON.stringify(snapshot()) !== before) location.reload();
}
let sent = '';
// bot rating: same formula as multiplayer, starting at 100
function botStats() {
  let elo = 100, played = 0, wins = 0, white = 0;
  for (const g of [...read('history', [])].reverse()) {
    const result = g.pgn.match(/\[Result "(1-0|0-1|1\/2-1\/2)"/)?.[1];
    if (!result) continue;
    played++; if (g.color === 'w') white++;
    if (result === '1/2-1/2') continue;
    const e = 1 / (1 + 10 ** ((g.elo - elo) / 400)), won = result === (g.color === 'w' ? '1-0' : '0-1');
    if (won) wins++;
    elo = Math.max(100, Math.min(5000, elo + (won ? Math.min(75, Math.round(80 * (1 - e))) : -Math.min(75, Math.round(70 * e)))));
  }
  return { elo, played, winrate: played ? Math.round(100 * wins / played) : 0, color: !played ? '-' : white * 2 >= played ? 'White' : 'Black' };
}
let chess = null;
async function push() {
  const data = snapshot(), text = JSON.stringify(data);
  if (!me?.approved || text === sent) return;
  await call('/rest/v1/saves', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: { user_id: me.id, data, updated_at: new Date().toISOString() } });
  await call(`/rest/v1/profiles?id=eq.${me.id}`, { method: 'PATCH', body: { card: { ...read('profile', {}), title: localStorage.getItem('title') || '', bot: botStats(), ...(chess && { chess }) }, playtime: +(localStorage.getItem('playtime') || 0) } });
  sent = text;
}

// ---- interface ----
const el = (tag, text, props = {}) => Object.assign(document.createElement(tag), { textContent: text, ...props });
const box = el('div', '', { id: 'account' });
($('user').closest('.page') || $('settings')).prepend(box);
const friendsBox = $('friends'), adminBox = $('admin');
const fail = e => { $('accMsg').textContent = e.message; };
const run = fn => () => fn().catch(fail);

function loginForm() {
  box.innerHTML = '<label>Account name<input id="accName" maxlength="20"></label><label>Password<input id="accPass" type="password"></label><p><button id="login" class="primary">Log in</button> <button id="register">Register</button></p><p id="accMsg"></p>';
  friendsBox.innerHTML = '<p>Log in (Settings) to add friends.</p>'; adminBox.innerHTML = '';
  const fields = () => {
    const name = $('accName').value.trim(), password = $('accPass').value;
    if (!/^[A-Za-z0-9_]{3,20}$/.test(name)) throw new Error('Names are 3 to 20 letters, numbers or _.');
    if (password.length < 8) throw new Error('Passwords need at least 8 characters.');
    return { name, password };
  };
  const login = async () => { const f = fields(); await token('password', { email: email(f.name), password: f.password }); await start(); };
  $('login').onclick = run(login);
  $('register').onclick = run(async () => {
    const f = fields();
    await call('/rest/v1/rpc/register', { method: 'POST', body: { p_name: f.name, p_password: f.password } });
    await login();
  });
}
function signedIn() {
  box.innerHTML = '<p></p><p><button id="sync">Sync now</button> <button id="logout">Log out</button></p><p id="accMsg"></p>';
  box.firstChild.textContent = `Logged in as ${me.username}${me.approved ? '' : '. Waiting for the admin to approve you.'}`;
  $('sync').onclick = run(async () => { await start(); $('accMsg').textContent = 'Synced.'; });
  $('logout').onclick = run(async () => { await push(); await call('/auth/v1/logout', { method: 'POST' }); session = me = null; localStorage.removeItem('session'); $('tab-admin').hidden = true; loginForm(); });
}
function entry(parent, text, actions) {
  const row = el('div', '', { className: 'person' });
  row.append(el('span', text), ...actions.map(([label, fn]) => el('button', label, { onclick: run(async () => { await fn(); await social(); }) })));
  parent.append(row);
}
window.dz = { call, me: () => me, cards: () => window.dzCards(), friends: async () => {
  const [people, links] = await Promise.all([call('/rest/v1/profiles?select=id,username'), call('/rest/v1/friends?accepted=is.true&select=*')]);
  const ids = links.map(l => l.from_id === me.id ? l.to_id : l.from_id);
  return people.filter(p => ids.includes(p.id));
} };
async function heartbeat() {
  if (!me?.approved) return;
  await call('/rest/v1/rpc/ping', { method: 'POST', body: {} });
  const [quick] = await call('/rest/v1/app_config?key=eq.quick&select=value');
  if (quick) window.dispatchEvent(new CustomEvent('quick', { detail: quick.value }));
  const seen = +(localStorage.getItem('newsSeen') || 0);
  for (const n of await call(`/rest/v1/announcements?id=gt.${seen}&select=id,text&order=id`)) {
    window.dispatchEvent(new CustomEvent('news', { detail: n.text })); localStorage.setItem('newsSeen', n.id);
  }
}
async function adminExtras() {
  const stats = await call('/rest/v1/rpc/admin_stats', { method: 'POST', body: {} });
  const [quick] = await call('/rest/v1/app_config?key=eq.quick&select=value'), list = quick?.value || [];
  adminBox.append(el('p', `Online now: ${stats.online} · Matches played: ${stats.total} · Active: ${stats.active.length}`), ...stats.active.map(x => el('p', x)));
  const news = el('input', '', { placeholder: 'Announcement to everyone', maxLength: 300 });
  adminBox.append(el('h3', 'Announcements'), news, el('button', 'Publish', { onclick: run(async () => {
    if (!news.value.trim()) return;
    await call('/rest/v1/announcements', { method: 'POST', body: { text: news.value.trim() } }); news.value = ''; await heartbeat();
  }) }));
  const save = value => call(`/rest/v1/app_config?key=eq.quick`, { method: 'PATCH', body: { value } });
  adminBox.append(el('h3', 'Quick messages'));
  for (const text of list) entry(adminBox, text, [['Remove', () => save(list.filter(x => x !== text))]]);
  const add = el('input', '', { placeholder: 'One more message', maxLength: 40 });
  adminBox.append(add, el('button', 'Add', { onclick: run(async () => { if (add.value.trim()) { await save([...list, add.value.trim()]); await social(); } }) }));
}
window.dzCards = () => call('/rest/v1/profiles?approved=is.true&select=username,card');
async function social() {
  $('tab-admin').hidden = !me?.is_admin;
  if (!me?.approved) return;
  const [people, links] = await Promise.all([call('/rest/v1/profiles?select=id,username,approved,rapid_elo,blitz_elo,last_seen&order=username'), call('/rest/v1/friends?select=*')]);
  const byId = Object.fromEntries(people.map(p => [p.id, p])), pair = l => `/rest/v1/friends?from_id=eq.${l.from_id}&to_id=eq.${l.to_id}`;
  friendsBox.innerHTML = '<input id="find" placeholder="Search players"><div id="found"></div><div id="list_"></div>';
  for (const l of links) {
    const other = byId[l.from_id === me.id ? l.to_id : l.from_id];
    if (!other) continue;
    const remove = ['Remove', () => call(pair(l), { method: 'DELETE' })];
    if (l.accepted) entry($('list_'), `${Date.now() - Date.parse(other.last_seen) < 120000 ? '🟢' : '⚪'} ${other.username} · rapid ${other.rapid_elo} · blitz ${other.blitz_elo}`, [remove]);
    else if (l.to_id === me.id) entry($('list_'), `${other.username} wants to be friends`, [['Accept', () => call(pair(l), { method: 'PATCH', body: { accepted: true } })], remove]);
    else entry($('list_'), `${other.username} (request sent)`, [remove]);
  }
  const known = new Set(links.flatMap(l => [l.from_id, l.to_id]));
  $('find').oninput = () => {
    const q = $('find').value.toLowerCase(); $('found').innerHTML = '';
    if (q) for (const p of people) if (p.approved && p.id !== me.id && !known.has(p.id) && p.username.toLowerCase().includes(q))
      entry($('found'), p.username, [['Add friend', () => call('/rest/v1/friends', { method: 'POST', body: { to_id: p.id } })]]);
  };
  const mine = byId[me.id];
  if (mine) $('myElo').textContent = `Online rating: rapid ${mine.rapid_elo} · blitz ${mine.blitz_elo}`;
  adminBox.innerHTML = '';
  if (!me.is_admin) return;
  adminBox.append(el('h3', `Admin panel · ${people.length} registered`));
  const act = (target, action, value) => call('/rest/v1/rpc/admin_action', { method: 'POST', body: { target, action, value } });
  for (const p of people) {
    const input = el('input', '', { placeholder: 'Elo or new password' });
    const value = () => input.value;
    entry(adminBox, `${p.username}${p.approved ? '' : ' (waiting)'} · ${p.rapid_elo}/${p.blitz_elo}`, [
      ...(p.approved ? [] : [['Approve', () => act(p.id, 'approve')]]),
      ['Set rapid', () => act(p.id, 'rapid', value())], ['Set blitz', () => act(p.id, 'blitz', value())], ['Set password', () => act(p.id, 'password', value())],
      ...(p.id === me.id ? [] : [['Remove', async () => { if (confirm(`Remove ${p.username}?`)) await act(p.id, 'remove'); }]])
    ]);
    adminBox.lastChild.insertBefore(input, adminBox.lastChild.children[1]);
  }
  await adminExtras();
}
async function start() {
  const user = await call('/auth/v1/user');
  [me] = await call(`/rest/v1/profiles?id=eq.${user.id}&select=*`);
  signedIn();
  if (me.approved) {
    await pull();
    const user_ = localStorage.getItem('user');
    if (user_) window.sf.stats(user_).then(s => chess = { rapid: s.chess_rapid?.last.rating, blitz: s.chess_blitz?.last.rating, bullet: s.chess_bullet?.last.rating }).catch(() => {});
    await heartbeat().catch(fail); await social();
  }
}
loginForm();
if (session) start().catch(fail);
for (const t of ['tab-profile', 'tab-admin']) $(t).addEventListener('click', () => social().catch(fail));
setInterval(() => { push().catch(() => {}); heartbeat().catch(() => {}); }, 60000);
