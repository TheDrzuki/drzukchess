// weekly challenges and admin-made events. Progress comes from what the app already records
const $ = id => document.getElementById(id);
const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const el = (tag, text = '', props = {}) => Object.assign(document.createElement(tag), { textContent: text, ...props });
const api = (path, options) => window.dz.call('/rest/v1/' + path, options);
const online = () => window.dz?.me()?.approved;
const guard = fn => async () => { try { await fn(); } catch (e) { alert(e.message); } };
const won = g => g.pgn.includes(`[Result "${g.color === 'w' ? '1-0' : '0-1'}"]`);
const perDay = (key, since) => Object.entries(read('days', {})).filter(([d]) => Date.parse(d) >= new Date(since).setHours(0, 0, 0, 0)).reduce((a, [, v]) => a + (v[key] || 0), 0);
// kind: [text, weekly target choices, how to count since a time]
const KINDS = {
  puzzles: ['Solve {n} puzzles', [10, 15, 25], t => perDay('puzzles', t)],
  reviews: ['Review {n} games', [2, 3, 5], t => perDay('reviews', t)],
  botWins: ['Beat bots {n} times', [2, 3, 5], t => read('history', []).filter(g => g.id >= t && won(g)).length],
  botGames: ['Play {n} bot games', [3, 5, 8], t => read('history', []).filter(g => g.id >= t).length],
  onlineGames: ['Play {n} online games', [2, 3, 5], t => read('matches', []).filter(g => g.time >= t).length],
  onlineWins: ['Win {n} online games', [1, 2, 3], t => read('matches', []).filter(g => g.time >= t && g.res === 'Win').length]
};
// weeks start on Monday 00:00 UTC; everyone gets the same three challenges
function week() {
  const now = new Date(), start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - (now.getUTCDay() + 6) % 7);
  let seed = start / 864e5;
  const random = n => (seed = (seed * 9301 + 49297) % 233280) % n;
  const keys = Object.keys(KINDS), picks = [];
  while (picks.length < 3) {
    const [kind] = keys.splice(random(keys.length), 1);
    picks.push({ kind, target: KINDS[kind][1][random(3)] });
  }
  return { start, ends: start + 7 * 864e5, picks };
}
function card(box, title, have, target, note, claim) {
  const row = el('div', '', { className: 'goal' });
  const bar = el('progress', '', { max: target, value: Math.min(have, target) });
  row.append(el('b', title), el('span', `${Math.min(have, target)} / ${target}`), bar, el('small', note));
  if (claim && have >= target) row.append(el('button', 'Claim reward', { onclick: guard(claim) }));
  box.append(row);
}
async function show() {
  const box = $('eventList'); box.innerHTML = '';
  const { start, ends, picks } = week();
  let rewards = {}, events = [];
  if (online()) {
    const [config, list] = await Promise.all([api('app_config?key=eq.rewards&select=value'), api(`events?select=*&ends=gt.${new Date().toISOString()}&order=ends`)]);
    rewards = config[0]?.value || {}; events = list;
  }
  const claim = body => async () => { await api('rpc/claim', { method: 'POST', body }); alert('Reward claimed!'); await show(); };
  box.append(el('h3', `This week, until ${new Date(ends).toLocaleDateString()}`));
  for (const { kind, target } of picks)
    card(box, KINDS[kind][0].replace('{n}', target), KINDS[kind][2](start), target, online() ? `${rewards[kind] || 0} DrzukCoins` : 'Log in to claim rewards', online() && claim({ p_kind: kind }));
  box.append(el('h3', 'Events'));
  for (const e of events) if (KINDS[e.kind] && Date.parse(e.starts) <= Date.now())
    card(box, e.title, KINDS[e.kind][2](Date.parse(e.starts)), e.target, `${KINDS[e.kind][0].replace('{n}', e.target)} · ${e.reward} DrzukCoins${e.item_id ? ' and an item' : ''} · ends ${new Date(e.ends).toLocaleDateString()}`, claim({ p_event: e.id }));
  if (!events.length) box.append(el('p', 'No events right now.'));
}
async function admin() {
  const box = $('adminEvents'); box.innerHTML = '';
  if (!window.dz?.me()?.is_admin) return;
  const [events, items, config] = await Promise.all([api('events?select=*&order=ends.desc'), api('shop_items?select=id,name'), api('app_config?key=eq.rewards&select=value')]);
  const rewards = config[0]?.value || {};
  box.append(el('h3', 'Weekly challenge rewards'));
  const inputs = Object.entries(KINDS).map(([kind, [text]]) => {
    const input = el('input', '', { type: 'number', value: rewards[kind] || 0 }), label = el('label', text.replace('{n}', '…'));
    label.append(input); box.append(label); return [kind, input];
  });
  box.append(el('button', 'Save rewards', { onclick: guard(async () => { await api('app_config?key=eq.rewards', { method: 'PATCH', body: { value: Object.fromEntries(inputs.map(([k, i]) => [k, Math.max(0, +i.value)])) } }); }) }), el('h3', 'Events'));
  for (const e of events) {
    const row = el('div', '', { className: 'person' });
    row.append(el('span', `${e.title} (until ${new Date(e.ends).toLocaleDateString()})`), el('button', 'Delete', { onclick: guard(async () => { await api(`events?id=eq.${e.id}`, { method: 'DELETE' }); await admin(); }) }));
    box.append(row);
  }
  const title = el('input', '', { placeholder: 'Event title', maxLength: 80 }), kind = el('select'), target = el('input', '', { type: 'number', placeholder: 'Target' });
  const reward = el('input', '', { type: 'number', placeholder: 'Coins' }), end = el('input', '', { type: 'date' }), item = el('select');
  for (const [k, [text]] of Object.entries(KINDS)) kind.add(new Option(text.replace('{n}', '…'), k));
  item.add(new Option('No item', '')); for (const i of items) item.add(new Option(i.name, i.id));
  box.append(title, kind, target, reward, item, end, el('button', 'Create event', { onclick: guard(async () => {
    if (!title.value.trim() || !(+target.value > 0) || !end.value) throw new Error('Add a title, a target and an end date.');
    await api('events', { method: 'POST', body: { title: title.value.trim(), kind: kind.value, target: +target.value, reward: +reward.value || 0, item_id: +item.value || null, ends: end.value + 'T23:59:59Z' } });
    await admin();
  }) }));
}
$('tab-events').addEventListener('click', () => show().catch(e => $('eventList').textContent = e.message));
$('tab-admin').addEventListener('click', () => admin().catch(e => $('adminEvents').textContent = e.message));
