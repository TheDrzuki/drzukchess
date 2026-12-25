import { Chess } from './node_modules/chess.js/dist/esm/chess.js';
const $ = id => document.getElementById(id);
const GLYPH = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' };
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const TYPES = { Brilliant: ['!!', '#1baca6'], Great: ['!', '#5c8bb0'], Best: ['★', '#81b64c'], Excellent: ['👍', '#81b64c'], Good: ['✓', '#77915f'], Book: ['📖', '#a88865'], Forced: ['→', '#777'], Inaccuracy: ['?!', '#d9a520'], Miss: ['✗', '#e8705f'], Mistake: ['?', '#e8872b'], Blunder: ['??', '#ca3431'] };
const MARKS = { Brilliant: 'M8 4v11M16 4v11M8 20h0M16 20h0', Great: 'M12 4v11M12 20h0', Best: 'M12 3l2.7 5.8 6.3.7-4.7 4.3 1.3 6.2L12 16.8 6.4 20l1.3-6.2L3 9.5l6.3-.7z', Excellent: 'M4 11h4v9H4zM8 12l4-8q3 0 2 5h5q2 1 0 9l-2 2H8', Good: 'M4 13l5 5L20 6', Book: 'M12 6C9 4 6 4 3 5v13q5-2 9 1 4-3 9-1V5q-3-1-9 1zv13', Forced: 'M4 12h15M13 5l7 7-7 7', Inaccuracy: 'M4 8q1-5 6-4t1 7q-2 1-2 4M9 20h0M18 4v11M18 20h0', Miss: 'M6 6l12 12M18 6L6 18', Mistake: 'M7 8q1-5 6-4t2 7q-3 2-3 5M12 21h0', Blunder: 'M3 8q0-4 4-4t3 5q-3 2-3 6M7 20h0M14 8q0-4 4-4t3 5q-3 2-3 6M18 20h0' };
const badge = t => `<i class="mt" style="background:${TYPES[t][1]}"><svg viewBox="0 0 24 24"><path d="${MARKS[t]}"/></svg></i>`;
let book = null, openings = [];
async function loadBook() {
  if (book) return;
  const text = await sf.book();
  if (!text) throw new Error('Click Install Stockfish to get the engine and opening book');
  book = new Map();
  for (const line of text.split('\n')) {
    const [eco, name, pgn] = line.split('\t');
    if (!pgn || eco === 'eco') continue;
    const san = pgn.trim().replace(/\d+\.\s*/g, '').split(' ');
    san.forEach((_, i) => { const k = san.slice(0, i + 1).join(' '); if (!book.has(k)) book.set(k, ''); });
    book.set(san.join(' '), name);
  }
}
const START = new Chess().fen();
const bookKey = (i, moves_ = moves) => moves_[0].before === START ? moves_.slice(0, i + 1).map(m => m.san).join(' ') : '';
let view = null, pz = null, paused = false, line = null, turnStart = 0;
let game = new Chess(), moves = [], rated = [], evals = [], ply = 0;
let sel = null, flipped = false, playing = false, thinking = false, token = 0;

let sprite = false;
const icon = (c, t) => sprite ? `<svg class="pc p${c}" viewBox="0 0 40 40"><use href="#${c}${t}"/></svg>` : `<span class="pc ${c}">${GLYPH[t]}\uFE0E</span>`;
function draw() {
  const pos = playing && view !== null ? new Chess(game.history({ verbose: true })[view]?.before) : active();
  const last = pz ? pz.chess.history({ verbose: true }).at(-1) : playing ? game.history({ verbose: true }).at(-1) : line?.history({ verbose: true }).at(-1) || moves[ply - 1];
  $('board').innerHTML = '';
  for (let i = 0; i < 64; i++) {
    const j = flipped ? 63 - i : i, sq = 'abcdefgh'[j % 8] + (8 - Math.floor(j / 8));
    const p = pos.get(sq), el = document.createElement('div');
    el.className = 's' + ((Math.floor(j / 8) + j) % 2 ? ' d' : '') + (sq === last?.from || sq === last?.to ? ' last' : '');
    el.dataset.sq = sq;
    if (p) el.innerHTML = icon(p.color, p.type);
    if (i % 8 === 0) el.innerHTML += `<u class="cr">${sq[1]}</u>`;
    if (i > 55) el.innerHTML += `<u class="cf">${sq[0]}</u>`;
    if (!playing && !line && ply && sq === last.to && rated[ply - 1]) el.innerHTML += badge(rated[ply - 1]);
    el.onpointerdown = e => press(e, el, sq);
    el.oncontextmenu = e => e.preventDefault();
    $('board').append(el);
  }
  mark();
  const names = playing ? [game.getHeaders().White, game.getHeaders().Black] : players;
  $('top').textContent = names[flipped ? 0 : 1];
  $('bottom').textContent = names[flipped ? 1 : 0];
  showClocks();
}
const reds = new Set(), arrows = new Set();
// pick the arrow colour that stands out most from the current board
function arrowColour() {
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const board = (localStorage.getItem('boardTheme') || '#e9edcc,#739552').split(',').slice(0, 2).map(rgb);
  const gap = c => Math.min(...board.map(b => Math.hypot(...rgb(c).map((v, i) => v - b[i]))));
  return ['#ffaa00', '#1f6fe5', '#e0342b', '#8e2fd0'].sort((x, y) => gap(y) - gap(x))[0];
}
function drawArrows() {
  const xy = s => { const x = 'abcdefgh'.indexOf(s[0]), y = 8 - s[1]; return flipped ? [7.5 - x, 7.5 - y] : [x + .5, y + .5]; };
  const colours = { '': arrowColour(), green: '#1f9d3a', red: '#e0342b', blue: '#1f6fe5' };
  $('arrows').innerHTML = Object.entries(colours).map(([k, c]) => `<marker id="head${k}" viewBox="0 0 4 4" refX="2.5" refY="2" markerWidth="2.6" markerHeight="2.6" orient="auto"><path d="M0 0L4 2L0 4z" fill="${c}" stroke="#fff" stroke-width=".25"/></marker>`).join('') +
    [...arrows].map(a => {
      const [move, k = ''] = a.split(':'), p = xy(move), q = xy(move.slice(2)), dx = Math.abs(q[0] - p[0]), dy = Math.abs(q[1] - p[1]);
      // knight moves bend: long leg first
      const bend = Math.min(dx, dy) === 1 && Math.max(dx, dy) === 2 ? (dx === 2 ? [q[0], p[1]] : [p[0], q[1]]) : null;
      const points = [p, ...(bend ? [bend] : []), q].map(v => v.join(',')).join(' ');
      const line = (colour, width, extra = '') => `<polyline points="${points}" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round" ${extra}/>`;
      return line('#ffffffaa', .24) + line(colours[k], .16, `marker-end="url(#head${k})"`);
    }).join('');
}
function mark() {
  drawArrows();
  const to = sel ? active().moves({ square: sel, verbose: true }).map(m => m.to) : [];
  for (const c of $('board').children) {
    c.classList.toggle('red', reds.has(c.dataset.sq));
    c.classList.toggle('sel', c.dataset.sq === sel);
    c.classList.toggle('pre', c.dataset.sq === premove?.from || c.dataset.sq === premove?.to);
    c.classList.toggle('dot', to.includes(c.dataset.sq));
  }
}
function press(e, el, sq) {
  if (e.button === 2) {
    if (premove) { premove = sel = null; return mark(); }
    addEventListener('pointerup', v => {
      const to = document.elementFromPoint(v.clientX, v.clientY)?.closest('.s')?.dataset.sq;
      if (!to) return;
      const set = to === sq ? reds : arrows, key = to === sq ? sq : sq + to;
      set.delete(key) || set.add(key); mark();
    }, { once: true });
    return;
  }
  if (e.button) return;
  reds.clear(); arrows.clear(); mark();
  const exploring = reviewing(), now = exploring || canMove();
  if (!now && !canPremove()) return;
  if (active().get(sq)?.color !== (exploring ? active().turn() : $('side').value)) {
    if (now) return click(sq);
    return sel ? setPre(sel, sq) : undefined;
  }
  premove = null; sel = sq; mark();
  const piece = el.querySelector('.pc'), ghost = piece.cloneNode(true);
  ghost.classList.add('ghost');
  const move = v => { ghost.style.left = v.clientX + 'px'; ghost.style.top = v.clientY + 'px'; };
  const hand = handImage();
  const follow = v => { move(v); if (hand) { hand.style.left = v.clientX + 'px'; hand.style.top = v.clientY + 'px'; } };
  follow(e); document.body.append(ghost); if (hand) document.body.append(hand); piece.style.opacity = .25;
  const up = v => {
    removeEventListener('pointermove', follow); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
    ghost.remove(); hand?.remove(); piece.style.opacity = 1;
    const target = document.elementFromPoint(v.clientX, v.clientY)?.closest('.s')?.dataset.sq;
    if (!target || target === sq) return;
    if (exploring || canMove()) { sel = sq; click(target); } else if (canPremove()) setPre(sq, target);
  };
  addEventListener('pointermove', follow); addEventListener('pointerup', up); addEventListener('pointercancel', up);
}
let premove = null, flagged = false, clock = null, last = 0;
const over = () => flagged || game.isGameOver();
const canMove = () => playing && view === null && !thinking && game.turn() === $('side').value && !over();
const canPremove = () => playing && game.turn() !== $('side').value && !over();
function setPre(from, to) { premove = { from, to }; sel = null; mark(); }
async function click(sq) {
  if (pz) return solve(sq).then(lesson);
  if (reviewing()) return explore(sq);
  if (!canMove()) return;
  if (sel && game.moves({ square: sel, verbose: true }).some(m => m.to === sq)) {
    const from = sel, t = token;
    let promotion;
    if (game.moves({ square: from, verbose: true }).some(m => m.to === sq && m.promotion)) {
      promotion = await choosePiece();
      if (!promotion || t !== token) return;
    }
    if (!canMove()) return;
    makeMove({ from, to: sq, promotion });
    sel = null; draw(); bot();
  } else { sel = game.get(sq)?.color === game.turn() ? sq : null; mark(); }
}

function choosePiece() {
  const d = $('promo'); d.returnValue = ''; d.showModal();
  return new Promise(done => d.addEventListener('close', () => done(d.returnValue), { once: true }));
}
const parse = u => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
function showClocks() {
  for (const [id, c] of [['ctop', flipped ? 'w' : 'b'], ['cbottom', flipped ? 'b' : 'w']]) {
    const s = playing && clock ? Math.max(0, clock[c]) : null;
    $(id).textContent = s === null ? '' : s < 10 ? s.toFixed(1) : `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  }
}
function newClock() {
  const [base, inc] = $('tc').value.split('+').map(Number);
  clock = base ? { w: base, b: base, inc } : null;
  if (base) game.setHeader('TimeControl', $('tc').value);
  turnStart = performance.now(); flagged = false; premove = null; last = performance.now();
}
setInterval(() => {
  const now = performance.now(), dt = (now - last) / 1000; last = now;
  if (!playing || !clock || over()) return;
  const c = game.turn();
  clock[c] -= dt;
  if (clock[c] <= 0 && !online) {
    flagged = true; thinking = false; premove = sel = null; token++;
    game.setHeader('Result', c === 'w' ? '0-1' : '1-0');
    $('info').textContent = `${c === 'w' ? 'Black' : 'White'} wins on time`;
    saveBot(); draw(); autoReview();
  }
  showClocks();
}, 100);
function ended() {
  if (!over()) return false;
  if (game.isGameOver()) {
    const mate = game.isCheckmate();
    game.setHeader('Result', mate ? (game.turn() === 'w' ? '0-1' : '1-0') : '1/2-1/2');
    $('info').textContent = mate ? `Checkmate, ${game.turn() === 'w' ? 'Black' : 'White'} wins` : 'Draw';
    saveBot();
  }
  autoReview();
  return true;
}
let audio;
function tone(freq, at, len, type = 'sine', vol = 0.2) {
  const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + at;
  const pack = localStorage.getItem('soundPack');
  o.type = pack === 'arcade' ? 'square' : type; o.frequency.value = freq * ({ deep: 0.6, glass: 2.6, arcade: 1.5 }[pack] || 1);
  g.gain.setValueAtTime(vol * volume(), t); g.gain.exponentialRampToValueAtTime(0.0001, t + len);
  o.connect(g).connect(audio.destination); o.start(t); o.stop(t + len);
}
// filtered noise gives the wooden knock of a piece
function knock(at, freq, vol) {
  const len = 0.12, buf = audio.createBuffer(1, audio.sampleRate * len, audio.sampleRate), data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;
  const src = audio.createBufferSource(), filter = audio.createBiquadFilter(), g = audio.createGain();
  src.buffer = buf; filter.type = 'lowpass'; filter.frequency.value = freq * 0.3 * ({ deep: 0.5, glass: 4, arcade: 2 }[localStorage.getItem('soundPack')] || 1); g.gain.value = vol * volume();
  src.connect(filter).connect(g).connect(audio.destination); src.start(audio.currentTime + at);
  tone(85, at, 0.2, 'sine', 0.1 * vol);
}
function volume() { const v = localStorage.getItem('volume'); return v === null ? 1 : +v; }
function sound(san) {
  audio ||= new AudioContext();
  const notes = (list, step, len, type) => list.forEach((f, i) => tone(f, i * step, len, type));
  if (san === 'win') return notes([196, 247, 294, 392], 0.12, 0.4, 'sine');
  if (san === 'loss') return notes([196, 165, 131, 98], 0.18, 0.45, 'sine');
  if (san === 'draw') return notes([196, 196], 0.22, 0.3, 'sine');
  if (san.startsWith('O-O')) { knock(0, 900, 2); return knock(0.13, 700, 2); }
  if (san.includes('x')) { knock(0, 2200, 2.5); knock(0.03, 500, 3); tone(110, 0, 0.12); } else knock(0, 1100, 2.2);
  if (san.includes('=')) notes([262, 330, 440], 0.07, 0.15, 'sine');
  if (san.includes('#')) notes([294, 220, 147], 0.1, 0.35, 'sine');
  else if (san.includes('+')) { tone(330, 0.05, 0.35); tone(440, 0.05, 0.25); }
}
let reviewed;
function autoReview() {
  const id = botId;
  if (reviewed === id) return;
  reviewed = id;
  award();
  const end = game.getHeaders().Result;
  setTimeout(() => sound(end === '1/2-1/2' ? 'draw' : end === ($('side').value === 'w' ? '1-0' : '0-1') ? 'win' : 'loss'), 500);
  if (coachGame) return coachSummary();
  setTimeout(() => { if (id === botId && playing) analyze(game.pgn(), $('side').value === 'b'); }, 900);
}
function makeMove(m) {
  const c = game.turn();
  reds.clear(); arrows.clear();
  view = null;
  const made = game.move(m);
  sound(made.san); react(made); effect(made.to);
  const now = performance.now(), used = (now - turnStart) / 1000; turnStart = now;
  if (clock) {
    const t = Math.max(0, clock[c] + clock.inc);
    game.setComment(`[%clk ${Math.floor(t / 3600)}:${Math.floor(t / 60) % 60}:${(t % 60).toFixed(1)}]`);
  } else game.setComment(`[%emt ${used.toFixed(1)}]`);
  if (clock) clock[c] += clock.inc;
}
// seconds the bot "thinks": longer for stronger bots and longer clocks
function thinkTime(elo, legal) {
  if (legal === 1) return 0.3;
  const base = clock ? clock[game.turn()] / 40 + clock.inc * 0.8 : 1.5;
  let t = base * (0.35 + elo / 2000) * (0.4 + Math.random() * 1.2);
  if (game.history().length < 10) t *= 0.4;
  return Math.max(0.1, Math.min(t, 6, clock ? clock[game.turn()] / 20 : 1.5));
}
async function bot() {
  $('pgn').value = game.pgn();
  saveBot();
  if (ended() || game.turn() === $('side').value) return;
  if (coachGame) {
    try { if (!(await coachCheck())) return; } catch (e) { thinking = false; $('info').textContent = e.message; return; }
  }
  const t = token, elo = +$('elo').value, started = performance.now();
  thinking = true; $('info').textContent = 'Bot is thinking…';
  try {
    const legal = game.moves({ verbose: true }), wait = thinkTime(elo, legal.length) * 1000;
    const r = await sf.go(game.fen(), { Threads: 1, MultiPV: 4, UCI_LimitStrength: true, UCI_Elo: Math.max(elo, 1320) }, `movetime ${Math.round(Math.max(50, Math.min(wait, 1500)))}`);
    await new Promise(done => setTimeout(done, Math.max(0, wait - (performance.now() - started))));
    if (t !== token) return;
    const random = Math.random() < (1320 - elo) / 1320;
    makeMove(choose(legal, r, random));
    thinking = false; $('info').textContent = '';
    const next = premove && game.moves({ verbose: true }).find(m => m.from === premove.from && m.to === premove.to);
    premove = null;
    if (next) { makeMove({ from: next.from, to: next.to, promotion: next.promotion && 'q' }); sel = null; draw(); return bot(); }
    $('pgn').value = game.pgn(); saveBot(); ended(); draw(); afterReply();
  } catch (e) { thinking = false; $('info').textContent = e.message; }
}

const win = cp => 1 / (1 + Math.exp(-0.00368208 * cp));
const cache = new Map();
async function warm(fens, limit, alive, progress) {
  let next = 0, done = 0;
  await Promise.all(Array.from({ length: +$('threads').value }, async () => {
    while (next < fens.length && alive()) {
      await evaluate(fens[next++], limit);
      progress?.(++done, fens.length);
    }
  }));
}
async function evaluate(fen, limit = `depth ${$('depth').value}`) {
  const key = limit + fen;
  if (!cache.has(key)) {
    cache.set(key, await search(fen, limit));
    if (cache.size > 4000) cache.delete(cache.keys().next().value);
  }
  return cache.get(key);
}
async function search(fen, limit) {
  const c = new Chess(fen);
  if (c.isCheckmate()) return { w: 0, lines: [] };
  if (c.isDraw()) return { w: 0.5, lines: [] };
  const r = await sf.go(fen, { Threads: +$('threads').value, Hash: 256, UCI_LimitStrength: false, MultiPV: 2 }, limit);
  return { w: win(r.lines[0].cp), lines: r.lines, best: r.best };
}

function classify(i, loss, moves, evals, rated) {
  const m = moves[i], e = evals[i], uci = m.from + m.to + (m.promotion || '');
  const after = new Chess(m.after), isBest = uci === e.best;
  const second = e.lines[1] ? win(e.lines[1].cp) : null;
  if (book.has(bookKey(i, moves))) return 'Book';
  if (new Chess(m.before).moves().length === 1) return 'Forced';
  if (isBest || loss < 0.02) {
    const takers = after.moves({ verbose: true }).filter(x => x.to === m.to);
    const sacrifice = m.piece !== 'p' && takers.length && VAL[m.piece] - (VAL[m.captured] || 0) >= 2 &&
      (!after.isAttacked(m.to, m.color) || takers.some(x => VAL[x.piece] < VAL[m.piece]));
    if (sacrifice && 1 - evals[i + 1].w > 0.45 && (second ?? 0) < 0.9) return 'Brilliant';
    const recapture = m.captured && moves[i - 1]?.to === m.to;
    if (isBest && !recapture && second !== null && e.w - second > 0.2) return 'Great';
    return isBest ? 'Best' : 'Excellent';
  }
  if (loss < 0.05) return 'Good';
  if (loss >= 0.1 && e.w > 0.7 && ['Mistake', 'Blunder'].includes(rated[i - 1])) return 'Miss';
  return loss < 0.1 ? 'Inaccuracy' : loss < 0.2 ? 'Mistake' : 'Blunder';
}

async function review() {
  const g = new Chess();
  try { g.loadPgn($('pgn').value.trim()); } catch { return $('info').textContent = 'That PGN could not be read. Check the pasted text.'; }
  const list = g.history({ verbose: true });
  if (!list.length) return $('info').textContent = 'Paste a game with at least one move.';
  const h = g.getHeaders();
  players = [`${h.White || 'White'} ${h.WhiteElo || ''}`, `${h.Black || 'Black'} ${h.BlackElo || ''}`];
  $('graph').innerHTML = '';
  const t = ++token; playing = thinking = false; sel = null;
  const times = timesOf(g, list);
  moves = list; rated = []; evals = []; ply = 0; $('moves').innerHTML = ''; draw();
  const acc = { w: [], b: [] };
  $('counts').innerHTML = ''; $('cards').innerHTML = '';
  try {
    await loadBook(); openings = [];
    await warm([moves[0].before, ...moves.map(m => m.after)], `depth ${$('depth').value}`, () => t === token,
      (n, total) => { if (t === token) $('info').textContent = `Analyzing position ${n} of ${total}…`; });
    if (t !== token) return;
    evals[0] = await evaluate(moves[0].before);
    for (let i = 0; i < moves.length; i++) {
      evals[i + 1] = await evaluate(moves[i].after);
      if (t !== token) return;
      const loss = Math.max(0, evals[i].w - (1 - evals[i + 1].w));
      rated[i] = classify(i, loss, moves, evals, rated);
      openings[i] = book.get(bookKey(i)) || openings[i - 1] || '';
      acc[moves[i].color].push(Math.max(0, Math.min(100, 103.17 * Math.exp(-4.354 * loss) - 3.17)));
      if (i % 2 === 0) $('moves').insertAdjacentHTML('beforeend', `<b>${i / 2 + 1}.</b>`);
      const s = document.createElement('span');
      s.className = 'mv';
      s.innerHTML = `${badge(rated[i])}${moves[i].san}`;
      s.title = rated[i];
      if (times[i]) s.innerHTML += `<small>${times[i].spent.toFixed(1)}s</small>`;
      s.onclick = () => go(i + 1);
      $('moves').append(s);
    }
    const avg = a => a.length ? (a.reduce((x, y) => x + y) / a.length).toFixed(1) : '–';
    $('cards').innerHTML = ['w', 'b'].map((c, i) => `<div class="card"><span></span><b>${avg(acc[c])}</b>accuracy</div>`).join('');
    $('cards').querySelectorAll('span').forEach((s, i) => s.textContent = players[i]);
    const n = (t, c) => rated.filter((x, i) => x === t && moves[i].color === c).length;
    $('counts').innerHTML = Object.keys(TYPES).filter(t => rated.includes(t)).map(t => `<tr><td>${badge(t)}${t}</td><td>${n(t, 'w')}</td><td>${n(t, 'b')}</td></tr>`).join('');
    const rec = history.find(x => x.pgn === $('pgn').value);
    if (rec) { rec.acc = avg(acc[rec.color]); keep(); }
    const pts = evals.map((e, i) => `${i / rated.length * 300},${60 - whiteWin(i) * 60}`).join(' ');
    $('graph').innerHTML = `<polygon points="0,60 ${pts} 300,60"/><line class="mid" x1="0" x2="300" y1="30" y2="30"/><line id="cursor" y1="0" y2="60"/>`;
    const max = Math.max(1, ...times.map(t => t?.spent || 0));
    const bad = rated.map((x, i) => ['Mistake', 'Blunder', 'Miss'].includes(x) ? i : -1).filter(i => i >= 0);
    $('times').innerHTML = times.some(Boolean) ? `<p>Time per move (red is a mistake). ${bad.filter(i => times[i]?.low).length} of ${bad.length} mistakes came with under 10% of the clock left.</p><div class="days">` +
      times.map((t, i) => `<span style="height:${(t?.spent || 0) / max * 100}%${bad.includes(i) ? ';background:#ca3431' : ''}" title="${moves[i].san}"></span>`).join('') + '</div>' : '';
    record(h, moves, evals, rated); bump('reviews');
    go(0);
    showSummary(h);
  } catch (e) { $('info').textContent = e.message; }
}

const whiteWin = i => (i ? moves[i - 1].after : moves[0].before).split(' ')[1] === 'w' ? evals[i].w : 1 - evals[i].w;
function go(n) {
  if (playing || !rated.length) return;
  const old = ply;
  line = null;
  ply = Math.max(0, Math.min(n, rated.length));
  reds.clear(); arrows.clear();
  if (ply && ply !== old) sound(moves[ply - 1].san);
  const w = whiteWin(ply) * 100;
  $('fill').style.height = w + '%';
  $('cursor')?.setAttribute('x1', ply / rated.length * 300);
  $('cursor')?.setAttribute('x2', ply / rated.length * 300);
  const best = ply && evals[ply - 1].best;
  $('info').innerHTML = (ply ? `${badge(rated[ply - 1])}<b>${moves[ply - 1].san}</b> ${rated[ply - 1]}` : '<b>Start position</b>') +
    `<span id="winpct"><br>White win ${w.toFixed(0)}%</span>` + (best ? `<br>Engine's choice: ${new Chess(moves[ply - 1].before).move(parse(best)).san}` : '') +
    (ply ? `<p class="why">${coach(ply - 1)}</p>` : '') +
    (ply && openings[ply - 1] ? `<br><small>${openings[ply - 1]}</small>` : '');
  if (coachName()) act(coachName(), 'Talking', 4000, ply ? coach(ply - 1) : 'Let’s go through your game.');
  $('moves').querySelectorAll('.mv').forEach((c, i) => {
    c.classList.toggle('on', i === ply - 1);
    if (i === ply - 1) c.scrollIntoView({ block: 'nearest' });
  });
  draw();
}

$('play').onclick = () => {
  token++; game = new Chess(); playing = true; thinking = false; sel = null; online = null; clearTimeout(pollTimer); $('mpGame').hidden = true; coachGame = null; botId = Date.now(); gameBot = persona; takebacks = 0;
  const you = $('side').value, botName = `${persona.name} (${$('elo').value})`;
  game.setHeader('White', you === 'w' ? 'You' : botName); game.setHeader('Black', you === 'b' ? 'You' : botName);
  evals = []; rated = []; $('moves').innerHTML = ''; $('counts').innerHTML = ''; $('info').textContent = '';
  flipped = $('side').value === 'b'; newClock(); draw(); bot();
};
$('review').onclick = () => analyze($('pgn').value, false);
let players = ['White', 'Black'], botId, limit = 100;
let history = [];
try { history = JSON.parse(localStorage.getItem('history')) || []; } catch {}
const keep = () => { localStorage.setItem('history', JSON.stringify(history)); showHistory(); };
function saveBot() {
  if (!game.history().length) return;
  const rec = { id: botId, pgn: game.pgn(), color: $('side').value, elo: $('elo').value };
  const i = history.findIndex(x => x.id === botId);
  if (i < 0) history.unshift(rec); else history[i] = rec;
  history.length = Math.min(history.length, 200);
  keep();
}
function row(box, tag, kind, title, sub, open) {
  const b = document.createElement('button');
  b.className = 'game';
  b.innerHTML = `<em class="${kind}">${tag}</em><div><b></b><small></small></div>`;
  b.querySelector('b').textContent = title; b.querySelector('small').textContent = sub;
  b.onclick = open; box.append(b);
}
let resume = false, back = 'games';
function analyze(pgn, black) {
  resume = playing; back = $('playPanel').hidden ? 'games' : 'play';
  $('pgn').value = pgn; flipped = black; tab('review'); review();
}
function closeReview() {
  if ($('reviewPanel').hidden) return;
  line = null; turnStart = performance.now(); token++; rated = []; evals = []; moves = []; ply = 0; sel = null; thinking = false; playing = resume;
  $('info').textContent = ''; $('graph').innerHTML = $('moves').innerHTML = $('counts').innerHTML = $('cards').innerHTML = '';
  if (playing) flipped = $('side').value === 'b';
  tab(back); draw(); if (playing) bot();
}
function group(box, date) {
  const day = new Date(date).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  if (box.dataset.day !== day) { box.dataset.day = day; box.insertAdjacentHTML('beforeend', `<h4>${day}</h4>`); }
}
function showHistory() {
  const box = $('history');
  box.innerHTML = history.length ? '' : 'No bot games yet.'; box.dataset.day = '';
  for (const h of history) {
    group(box, h.id);
    const result = h.pgn.match(/\[Result "(.*?)"/)?.[1], name = h.pgn.match(new RegExp(`\\[${h.color === 'w' ? 'Black' : 'White'} "(.*?)"`))?.[1] || `Bot (${h.elo})`;
    const res = result === '1/2-1/2' ? 'Draw' : result === (h.color === 'w' ? '1-0' : '0-1') ? 'Win' : result === '1-0' || result === '0-1' ? 'Loss' : 'Unfinished';
    row(box, res === 'Unfinished' ? '…' : res[0], res === 'Unfinished' ? 'Draw' : res, `${res} vs ${name}`,
      `${h.color === 'w' ? 'White' : 'Black'} · ${new Date(h.id).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · ${h.acc ? `accuracy ${h.acc}` : 'not analyzed'}`, () => analyze(h.pgn, h.color === 'b'));
  }
}
for (const id of ['gOnline', 'gBot', 'gMulti']) $(id).onclick = () => {
  $('online').hidden = id !== 'gOnline'; $('history').hidden = id !== 'gBot'; $('multi').hidden = id !== 'gMulti';
  for (const x of ['gOnline', 'gBot', 'gMulti']) $(x).classList.toggle('on', x === id);
};
function tab(t) {
  for (const u of ['games', 'review', 'play', 'stats', 'puzzle', 'opening', 'awards', 'profile', 'coach', 'online', 'admin', 'shop', 'events', 'creator']) { $(u + 'Panel').hidden = u !== t; $('tab-' + u)?.classList.toggle('on', u === t); }
  document.body.classList.toggle('reviewing', t === 'review');
  document.body.classList.toggle('profile', t === 'profile');
  showChar();
}
for (const t of ['games', 'play', 'stats', 'puzzle', 'opening', 'awards', 'profile', 'coach', 'online', 'admin', 'shop', 'events', 'creator']) $('tab-' + t).onclick = () => { closeReview(); leavePuzzle(); tab(t); if (t === 'puzzle') enterPuzzle(); if (t === 'opening') { pauseBoard(); showOpenings(); } if (t === 'awards') showAwards(); if (t === 'stats') showWeak(); if (t === 'profile') showProfile(); if (t === 'coach') showCoach(); if (t === 'stats' && !all) loadStats(); };
$('close').onclick = closeReview;
function graphSetting(off) {
  document.body.classList.toggle('nograph', off);
  localStorage.setItem('nograph', off ? '1' : '');
  $('wg').textContent = off ? 'Show win %' : 'Hide win %';
}
$('wg').onclick = () => graphSetting(!document.body.classList.contains('nograph'));
graphSetting(!!localStorage.getItem('nograph'));
$('graph').onclick = e => go(Math.round(e.offsetX / $('graph').clientWidth * rated.length));
async function load() {
  const user = localStorage.getItem('user');
  if (!user) return $('list').textContent = 'Add your chess.com username in settings (⚙).';
  $('list').textContent = 'Loading games…';
  try {
    const games = await sf.games(user, limit);
    $('list').dataset.day = '';
    $('list').textContent = games.length ? '' : 'No standard games found for this player.';
    for (const g of games) {
      const black = g.black.username.toLowerCase() === user.toLowerCase();
      const [me, them] = black ? [g.black, g.white] : [g.white, g.black];
      const res = me.result === 'win' ? 'Win' : them.result === 'win' ? 'Loss' : 'Draw';
      group($('list'), g.end_time * 1000);
      row($('list'), res[0], res, `${res} vs ${them.username} (${them.rating})`,
        `${g.time_class}, ${black ? 'Black' : 'White'}, ${new Date(g.end_time * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, () => analyze(g.pgn, black));
    }
    $('more').hidden = games.length < limit;
  } catch (e) { $('list').textContent = e.message.replace(/^.*Error: /, ''); }
}
$('load').onclick = load;
$('more').onclick = () => { limit += 200; load(); };
$('gear').onclick = () => { $('user').value = localStorage.getItem('user') || ''; $('settings').showModal(); };
$('save').onclick = () => { localStorage.setItem('user', $('user').value.trim()); $('settings').close(); limit = 100; load(); };
$('analyzeBot').onclick = () => {
  if (!playing || !game.history().length) return $('info').textContent = 'Play some moves first, or pick a game below.';
  analyze(game.pgn(), $('side').value === 'b');
};
// original rounded pieces drawn on a 40x40 grid
const JELLY = { jade: ['#fff8ec', '#d9ccb4', '#4f8f6f', '#163d2e'], bubblegum: ['#ffffff', '#d9d3df', '#ff9fc6', '#d94f8c'], mint: ['#ffffff', '#d5e2dd', '#7fe3c0', '#23906f'], ocean: ['#ffffff', '#d3dbe8', '#7cc4ff', '#2463b0'], royal: ['#ffe9a3', '#d6a52c', '#6a6478', '#1f1b29'] };
function jelly(w1, w2, b1, b2) {
  const base = '<rect x="9" y="31" width="22" height="6" rx="3"/>';
  const shape = {
    p: '<path d="M13 31q0-8 4-12h6q4 4 4 12z"/><circle cx="20" cy="14" r="6.5"/>',
    r: '<path d="M11 8h5v3h2V8h4v3h2V8h5v8q-3 2-3 4l1 11H13l1-11q0-2-3-4z"/>',
    n: '<path d="M13 31q0-8 7-12-4 2-9 1-3-3 1-7l6-6 2-4 3 4q9 4 8 14l-1 10z"/><circle cx="19" cy="12" r="1.3" fill="#3338"/>',
    b: '<path d="M20 8q10 8 7 15-2 3-1 8H14q1-5-1-8-3-7 7-15z"/><circle cx="20" cy="6" r="2.8"/><path d="M20 14v8M16.500 18h7" fill="none"/>',
    q: '<path d="M13 31L9 14l7 7 4-12 4 12 7-7-4 17z"/><circle cx="9" cy="12" r="3"/><circle cx="20" cy="7" r="3"/><circle cx="31" cy="12" r="3"/>',
    k: '<path d="M13 31q-9-10-2-15 5-3 9 3 4-6 9-3 7 5-2 15z"/><path d="M18 3h4v4h4v4h-4v6h-4v-6h-4V7h4z"/>'
  };
  const grad = (id, a, b) => `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="15" cy="10" r="30"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></radialGradient>`;
  return `<svg><defs>${grad('gw', w1, w2)}${grad('gb', b1, b2)}</defs>` + ['w', 'b'].map(c => Object.entries(shape).map(([t, d]) =>
    `<g id="${c}${t}" fill="url(#g${c})" stroke="${c === 'w' ? '#6b6270' : '#4a1c3c'}" stroke-width="1.3" stroke-linejoin="round">${d}${base}<path d="M13 34h8" stroke="#fff9" fill="none" stroke-linecap="round"/></g>`).join('')).join('') + '</svg>';
}
// original piece designs on a 40x40 grid
const PIXEL = {
  p: '.......... .......... ....##.... ...####... ...####... ....##.... ...####... ...####... ..######.. .########.',
  r: '.......... .#.#..#.#. .########. ..######.. ...####... ...####... ...####... ..######.. .########. .########.',
  n: '....#..... ...###.... ..#####... .##.####.. .#######.. .##..####. ....####.. ...####... ..######.. .########.',
  b: '....##.... ....##.... ...##.#... ..##.###.. ..#.####.. ..######.. ...####... ....##.... ..######.. .########.',
  q: '#...##...# .#..##..#. .##.##.##. .########. ..######.. ...####... ...####... ..######.. .########. .########.',
  k: '....##.... ..######.. ....##.... .###..###. ########## .########. ..######.. ...####... .########. .########.'
};
const pixel = map => `<path paint-order="stroke" d="${map.split(' ').flatMap((row, y) => [...row].map((ch, x) => ch === '#' ? `M${3 + x * 3.4} ${3 + y * 3.4}h3.4v3.4h-3.4z` : '')).join('')}"/>`;
const foot = '<path d="M9 37l2-6h18l2 6z"/>';
const GEO = {
  p: '<circle cx="20" cy="15" r="6"/><path d="M14 31l6-11 6 11z"/>', r: '<path d="M12 9h16v8h-3v14H15V17h-3z"/>', n: '<path d="M14 31V19l9-13v7l7 7-4 4-5-3 5 10z"/>',
  b: '<path d="M20 5l8 13-8 13-8-13z"/>', q: '<circle cx="20" cy="9" r="4"/><path d="M10 14l10 6 10-6-5 17H15z"/>', k: '<path d="M17 4h6v5h5v6h-5v3h5l-3 13H15l-3-13h5v-3h-5V9h5z"/>'
};
const GOTHIC = {
  p: '<path d="M20 9l5 7-3 3 5 12H13l5-12-3-3z"/>', r: '<path d="M10 6l4 5 3-6 3 6 3-6 3 6 4-5-2 13-3 2 2 10H13l2-10-3-2z"/>',
  n: '<path d="M13 31l3-9-7 1 4-9 9-10 1 6 6-3-1 8 3 6-4 10z"/>', b: '<path d="M20 3l3 7q9 8 2 15l3 6H12l3-6q-7-7 2-15z"/>',
  q: '<path d="M13 31L7 10l8 9 1-13 4 10 4-10 1 13 8-9-6 21z"/>', k: '<path d="M20 2l3 5-2 2v4q7-7 11 1l-7 10 3 7H12l3-7-7-10q4-8 11-1V9l-2-2z"/>'
};
// name: label, shapes, white fill, white edge, black fill, black edge
const SETS = {
  pix: ['Pixel', PIXEL, '#fff', '#222', '#333', '#eee'], arcade: ['Pixel arcade', PIXEL, '#ffe14d', '#5a3b00', '#ff4f81', '#4a0020'], woodpix: ['Pixel forest', PIXEL, '#e7f5c8', '#2f4a1c', '#3f7a3a', '#10240f'],
  geo: ['Geometric', GEO, '#f7f3ea', '#444', '#3a3f4b', '#111'], sunset: ['Geometric sunset', GEO, '#ffd6a5', '#8a3b12', '#7b4bb7', '#2c1250'],
  gothic: ['Gothic', GOTHIC, '#eee8dc', '#3b342b', '#2b2a33', '#c9c2d6'], crimson: ['Gothic crimson', GOTHIC, '#f3e3c3', '#6b4a14', '#8c1c2b', '#2a0308'],
  neon: ['Neon', GEO, 'none', '#3ff5ff', 'none', '#ff4fd8'], neongothic: ['Neon gothic', GOTHIC, 'none', '#b6ff3f', 'none', '#ff8a2a'], blueprint: ['Blueprint', GOTHIC, '#ffffff', '#1d4f91', '#1d4f91', '#ffffff']
};
function design(key) {
  const [, shapes, wf, we, bf, be] = SETS[key];
  return '<svg>' + [['w', wf, we], ['b', bf, be]].map(([c, fill, edge]) => Object.entries(shapes).map(([t, d]) =>
    `<g id="${c}${t}" fill="${fill}" stroke="${edge}" stroke-width="${shapes === PIXEL ? 2 : fill === 'none' ? 2.2 : 1.4}" stroke-linejoin="round"${fill === 'none' ? ` style="filter:drop-shadow(0 0 2px ${edge})"` : ''}>${shapes === PIXEL ? pixel(d) : EXTRA[key] ? d.split('|').filter(Boolean).map(x => `<path fill-rule="${EXTRA[key].rule || 'nonzero'}" d="${x}"/>`).join('') : d + foot}</g>`).join('')).join('') + '</svg>';
}
const EXTRA = {};
const C = (x, y, r) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`;
const B = '|M9 37v-4h22v4z';
const add = (key, label, shapes, colors, extra = {}) => { SETS[key] = [label, shapes, ...colors]; EXTRA[key] = extra; };
const wick = (x, y) => `|M${x} ${y}q5 5 0 8q-5-3 0-8z`;
add('candle', 'Candles', { p: 'M15 33V21h10v12z' + wick(20, 12) + B, r: 'M10 33V17h5v16zM17.5 33V12h5v21zM25 33V17h5v16z' + wick(12.5, 8) + wick(20, 3) + wick(27.5, 8) + B,
  n: 'M15 33V22q0-9 9-12l8 3-3 6-6-1v15z' + wick(25, 1) + B, b: 'M14 33l3-18h6l3 18z|M20 2q8 9 0 13q-8-4 0-13z|M16 28l8-8' + B,
  q: 'M18 33V22H9V13h4v5h5v-7h4v7h5v-5h4v9h-9v11z' + wick(11, 4) + wick(20, 2) + wick(29, 4) + B, k: 'M15 33V14h10v19z|M18 14V9h-4V5h4V1h4v4h4v4h-4v5z' + B }, ['#fff3d6', '#7a5a20', '#8a2740', '#f4c9a8']);
add('city', 'Architecture', { p: 'M12 33V22l8-8 8 8v11z' + B, r: 'M10 33V9h4v4h4V9h4v4h4V9h4v24h-7v-7h-6v7z' + B, n: 'M14 33l3-17h6l3 17z|M20 14L9 5l4-3 8 9 8-8 4 3-9 9 9 5-3 4z' + B,
  b: 'M13 33V18l7-16 7 16v15h-4v-8h-6v8z' + B, q: 'M8 33V21h5q0-12 7-15q7 3 7 15h5v12z|M20 6V1' + B, k: 'M9 33V17l5-5 3 3V9h-3V5h4V1h4v4h4v4h-3v6l3-3 5 5v16z' + B }, ['#f1e4cf', '#6b4b32', '#3f5a6e', '#dbe7ee']);
const shield = e => `M8 5h24v17q-2 10-12 15Q10 32 8 22z${e}`;
add('shield', 'Heraldry', { p: shield(C(20, 19, 4)), r: shield('M14 13h3v3h2v-3h2v3h2v-3h3v8h-2v8h-8v-8h-2z'), n: shield('M15 30q0-8 6-11l-7 1 9-10v4l5 6-3 3-4-2 3 9z'), b: shield('M20 9q10 9 0 21q-10-12 0-21z'),
  q: shield('M13 27l-2-15 5 6 4-10 4 10 5-6-2 15z'), k: shield('M17 9h6v6h6v6h-6v10h-6V21h-6v-6h6z') }, ['#eef0f4', '#2a3550', '#9c2b2b', '#f5d9a0'], { rule: 'evenodd' });
const disc = e => C(20, 20, 17) + e;
add('token', 'Move tokens', { p: disc('M14 18h12v4H14z'), r: disc('M17 8h6v9h9v6h-9v9h-6v-9H8v-6h9z'), n: disc('M14 10h5v15h10v5H14z'), b: disc('M11 15l4-4 5 5 5-5 4 4-5 5 5 5-4 4-5-5-5 5-4-4 5-5z'),
  q: disc('M20 6l4 10 10 4-10 4-4 10-4-10-10-4 10-4z'), k: disc(C(20, 20, 10) + C(20, 20, 4)) }, ['#f6e7c1', '#7a4a12', '#33312e', '#f6e7c1'], { rule: 'evenodd' });
add('origami', 'Origami', { p: 'M20 9l8 12-5 2 7 14H10l7-14-5-2z', r: 'M9 7l6 5 5-6 5 6 6-5-4 13 5 17H8l5-17z|M13 20h14', n: 'M10 37l6-16-10 3L22 3l1 8 11 9-9 2 6 15z|M22 11l-6 10',
  b: 'M20 2l9 16-6 5 8 14H9l8-14-6-5z|M20 2v21', q: 'M7 7l8 10 5-15 5 15 8-10-4 19 3 11H8l3-11z|M11 26h18', k: 'M20 1l5 6-3 3 12 4-8 9 5 14H9l5-14-8-9 12-4-3-3z|M20 10v27' }, ['#fdfaf3', '#8a8578', '#e2603f', '#6e2413']);
add('balloon', 'Balloons', { p: C(20, 15, 8) + '|M19 23h2v14h-2z', r: 'M10 6h20v18H10z|M19 24h2v13h-2z|M15 6v6M25 6v6', n: 'M12 25q-3-8 6-9l1-10 6-4 2 5 9 4-3 5-8-2 1 8q-3 6-9 3z|M18 26h2v11h-2z',
  b: 'M20 2q12 12 0 26q-12-14 0-26z|M19 28h2v9h-2z|M24 8l-8 9', q: C(13, 15, 6) + '|' + C(27, 15, 6) + '|' + C(20, 8, 6) + '|M13 21h2l5 12 5-12h2l-7 17z', k: 'M20 27C1 15 9 0 20 9C31 0 39 15 20 27zM18.500 11h3v3h3v3h-3v4h-3v-4h-3v-3h3z|M19 27h2v10h-2z' }, ['#ffe9f0', '#b5446e', '#4667d8', '#dfe6ff'], { rule: 'evenodd' });
add('gem', 'Crystals', { p: 'M20 14l8 8-8 15-8-15z|M12 22h16', r: 'M10 9h20l5 9-15 19L5 18z|M5 18h30M14 9l6 28 6-28', n: 'M14 37L8 20 22 3l4 9 9 8-10 3 4 14z|M22 3l-2 34', b: 'M20 2l8 13-3 22H15l-3-22z|M12 15h16M20 2v35',
  q: 'M8 37L5 13l8 9 7-20 7 20 8-9-3 24z|M13 22l7 15 7-15', k: 'M12 37L7 21l8-9h3V8h-4V4h4V1h4v3h4v4h-4v4h3l8 9-5 16z|M7 21h26' }, ['#d8f7ff', '#1d7f99', '#5a2ea6', '#d9c6ff']);
add('shroom', 'Mushrooms', { p: 'M17 22h6l2 15H15z|M10 23q10-17 20 0z', r: 'M14 18h12v19H14z|M6 19V9h28v10z|M13 9v5h4V9M23 9v5h4V9', n: 'M13 37q8-10 5-20l9-1q4 12 1 21z|M7 21Q9 4 24 5l12 9-6 6z', b: 'M16 25h8v12h-8z|M20 2q15 14 10 24H10Q5 16 20 2z|M20 8v11',
  q: 'M7 22h5l3 15H9z|M28 22h5l-2 15h-6z|M17 15h6v22h-6z|M3 23q7-13 14 0z|M23 23q7-13 14 0z|M11 16q9-19 18 0z', k: 'M14 23h12l3 14H11z|M4 25q3-15 16-15t16 15z|M18 10V7h-3V4h3V1h4v3h3v3h-3v3z' }, ['#fff1e0', '#8b5a3c', '#c0392b', '#ffe6d5']);
const HATS = { p: '', r: '|M12 13V4h4v3h2V4h4v3h2V4h4v9z', n: '|M13 13q5-14 19-9l-6 3 4 4-7 0z', b: '|M20 0q10 6 5 13H15Q10 6 20 0z', q: '|M11 13L8 2l7 6 5-8 5 8 7-6-3 11z', k: '|M17 13V8h-4V4h4V0h6v4h4v4h-4v5z' };
const crew = body => Object.fromEntries(Object.entries(HATS).map(([t, hat]) => [t, body + hat]));
add('cat', 'Cats', crew('M10 20l1-9 6 5h6l6-5 1 9q1 9-6 11l4 6H12l4-6q-7-2-6-11z' + C(16, 21, 2) + C(24, 21, 2)), ['#ffe2b8', '#8a5215', '#3d3846', '#f2c14e'], { rule: 'evenodd' });
add('ghost', 'Ghosts', crew('M10 37V22q0-10 10-10t10 10v15l-4-3-3 3-3-3-3 3-3-3z' + C(16, 22, 2.5) + C(24, 22, 2.5) + C(20, 29, 2)), ['#ffffff', '#5b6b8c', '#4a3b72', '#c9b8ff'], { rule: 'evenodd' });
add('robot', 'Robots', crew('M10 13h20v14H10zM14 17h4v4h-4zM22 17h4v4h-4zM15 23h10v2H15z|M17 27h6v2h-6z|M12 29h16v8H12z'), ['#d9e2e8', '#3c5566', '#46505a', '#6ff0c8'], { rule: 'evenodd' });
add('potion', 'Potions', { p: 'M17 14h6v6c10 4 9 17-3 17s-13-13-3-17z|M16 10h8v4h-8z', r: 'M10 14h20v23H10z|M13 8h14v6H13z|M10 24h20', n: 'M12 37q-6-12 8-18l2-10 10-5 4 6-8 4q10 10 2 23z|M14 30h15',
  b: 'M17 4h6v10l9 23H8l9-23z|M13 26h14', q: 'M17 9h6q12 8 5 22l-3 6H15l-3-6Q5 17 17 9z|M15 3h10l-2 6h-6z|M10 22h20', k: 'M16 14h8v2q9 2 9 10v11H7V26q0-8 9-10z|M17 14V9h-3V6h3V1h6v5h3v3h-3v5z|M7 28h26' }, ['#e4ffe8', '#2d6b46', '#6b2f7a', '#f0c8ff']);
add('tree', 'Forest', { p: 'M18 27h4v10h-4z|' + C(20, 21, 9), r: 'M10 37l2-6V12h4v4h3v-4h2v4h3v-4h4v19l2 6z|M16 22v9M24 19v8', n: 'M16 37v-6q-8-4-3-12l12-15 1 8 9 5-4 5-7-2q7 10 0 17z', b: 'M18 30h4v7h-4z|M20 1q13 18 5 30H15Q7 19 20 1z',
  q: 'M18 24h4v13h-4z|' + C(11, 18, 7) + '|' + C(29, 18, 7) + '|' + C(20, 10, 8), k: 'M17 33h6v4h-6z|M20 7l9 10h-4l8 9h-5l7 8H5l7-8H7l8-9h-4z|M18.500 8V5h-3V3h3V0h3v3h3v2h-3v3z' }, ['#d9f0b8', '#46702a', '#2c5c45', '#a8e0b0']);
add('block', 'Blocks', { p: 'M14 26h12v11H14z|M16 16h8v10h-8z', r: 'M9 29h22v8H9z|M12 14h16v15H12z|M9 6h6v8H9z|M17 6h6v8h-6z|M25 6h6v8h-6z', n: 'M10 29h20v8H10z|M13 19h10v10H13z|M13 9h21v10H13z|M17 3h5v6h-5z',
  b: 'M11 29h18v8H11z|M14 20h12v9H14z|M16 13h8v7h-8z|M20 1l6 6-6 6-6-6z', q: 'M9 29h22v8H9z|M15 17h10v12H15z|M9 11h22v6H9z|M9 3h5v8H9z|M18 1h4v10h-4z|M26 3h5v8h-5z', k: 'M9 29h22v8H9z|M12 20h16v9H12z|M15 13h10v7H15z|M18 1h4v12h-4z|M13 4h14v5H13z' }, ['#ffd98a', '#8a5a00', '#2f6fb0', '#d3e9ff']);
const rings = (...a) => a.map(x => C(...x)).join('|');
add('bubble', 'Bubbles', { p: rings([20, 30, 7], [20, 17, 6]), r: rings([20, 27, 10], [11, 12, 4.5], [20, 12, 4.5], [29, 12, 4.5]), n: rings([16, 28, 9], [18, 16, 7], [27, 11, 6], [18, 6, 3]), b: rings([20, 30, 7], [20, 17, 8], [20, 5, 3.5]),
  q: rings([14, 29, 7], [26, 29, 7], [20, 21, 8], [8, 12, 4], [20, 7, 4.5], [32, 12, 4]), k: rings([20, 30, 7], [20, 19, 8]) + '|M17 1h6v4h4v5h-4v3h-6v-3h-4V5h4z' }, ['#e8fbff', '#2b87a8', '#d1477a', '#ffd3e4']);
const stored = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const mySet = stored('customSet'), myBoard = stored('customBoard');
if (mySet) SETS.custom = ['My pieces', { Pixel: PIXEL, Geo: GEO, Gothic: GOTHIC }[mySet[0]], ...mySet.slice(1)];
for (const [key, set] of Object.entries(SETS)) $('pieces').add(new Option(set[0], key));
const BOARDS = [['Slate', '#aeb8c2', '#56616d'], ['Denim', '#c4d3e8', '#45679a'], ['Parchment', '#f4e8c8', '#c2a46d'], ['Carbon', '#8d9096', '#2e3035'], ['Lava', '#f0b27a', '#7a2418'],
  ['Waves', '#d3eef0', '#2f8f9d'], ['Meadow', '#e2efc4', '#5d8a46'], ['Tiles', '#f2efe9', '#b5651d'], ['Cyber', '#283250', '#121626'], ['Treasure', '#f6e3a1', '#a9791c'],
  ['Olive', '#e8e6c3', '#7d8246'], ['Plum', '#ecdcef', '#7b4a86'], ['Coral', '#ffe1d6', '#d86b55'], ['Teal', '#d5f0ea', '#2b7a6f'], ['Graphite', '#c9c9c9', '#565656'], ['Coffee', '#e6d0b3', '#6f4b33'], ['Rose', '#fbe4ea', '#c26d85'], ['Navy', '#ccd6ea', '#2c4270'],
  ['Mustard', '#f7ecb8', '#b99522'], ['Moss', '#dbe6cf', '#56704a'], ['Sky', '#e3f3fd', '#64a7d6'], ['Brick', '#f0d6c4', '#9c4a34'], ['Lavender', '#eeeafc', '#8f86c9'], ['Pine', '#cfe0d4', '#285a43'], ['Peach', '#fdebd8', '#dd9a62']];
for (const [name, l, d] of BOARDS) $('boardTheme').add(new Option(name, `${l},${d},${name.toLowerCase()}`));
if (myBoard) $('boardTheme').add(new Option('My board', `${myBoard[0]},${myBoard[1]},custom`));
const holder = document.body.appendChild(document.createElement('div'));
holder.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
async function theme() {
  const set = localStorage.getItem('pieces') || 'standard';
  const colors = localStorage.getItem('boardTheme') || '#e9edcc,#739552';
  $('pieces').value = set; $('boardTheme').value = colors;
  const [l, d, tx = ''] = colors.split(',');
  document.body.dataset.tx = tx;
  document.body.style.setProperty('--l', l); document.body.style.setProperty('--d', d);
  for (const s of ['sepia', 'bubblegum']) document.body.classList.toggle(s, set === s);
  document.body.classList.toggle('wood', colors.endsWith('wood'));
  document.body.classList.toggle('stone', colors.endsWith('stone'));
  holder.innerHTML = set === 'symbols' ? '' : SETS[set] ? design(set) : JELLY[set] ? jelly(...JELLY[set]) : await sf.pieces(set);
  sprite = !!holder.innerHTML; draw();
}
for (const id of ['pieces', 'boardTheme']) $(id).onchange = () => { localStorage.setItem(id, $(id).value); theme(); };
theme();
function showSummary(h) {
  const end = new Chess(moves.at(-1).after);
  let result = h.Result;
  if (!result || result === '*') result = end.isCheckmate() ? (end.turn() === 'w' ? '0-1' : '1-0') : end.isDraw() ? '1/2-1/2' : '*';
  const title = result === '1-0' ? `${h.White || 'White'} beat ${h.Black || 'Black'}` : result === '0-1' ? `${h.Black || 'Black'} beat ${h.White || 'White'}` : result === '1/2-1/2' ? 'Draw' : 'Unfinished game';
  const count = (t, c) => rated.filter((x, i) => x === t && moves[i].color === c).length;
  const d = $('summary');
  d.innerHTML = `<h2></h2><p>${result}</p>${$('cards').outerHTML.replace('id="cards"', 'id="cards" class="sum"')}<table><tr><td></td><td>White</td><td>Black</td></tr>` +
    ['Brilliant', 'Best', 'Blunder'].map(t => `<tr><td>${badge(t)}${t}</td><td>${count(t, 'w')}</td><td>${count(t, 'b')}</td></tr>`).join('') +
    '</table><form method="dialog"><button class="primary">Start review</button>' + (h.White === 'You' || h.Black === 'You' ? ' <button value="rematch">Rematch</button> <button value="new">New game</button>' : '') + '</form>';
  d.returnValue = '';
  d.onclose = () => {
    if (d.returnValue !== 'rematch' && d.returnValue !== 'new') return;
    const again = d.returnValue === 'rematch';
    closeReview(); tab('play');
    if (again) $('rematch').click();
  };
  d.querySelector('h2').textContent = title;
  d.showModal();
}
showHistory(); load();
$('prev').onclick = () => {
  if (!line) return go(ply - 1);
  line.undo();
  if (!line.history().length) return go(ply);
  draw(); showLine();
};
$('next').onclick = () => go(ply + 1);
$('flip').onclick = () => { flipped = !flipped; draw(); };
$('elo').oninput = () => { $('eloOut').value = $('elo').value; persona = { name: 'Bot' }; showChar(); };
onkeydown = e => { if (e.target.tagName === 'BODY') { if (e.key === 'ArrowLeft') go(ply - 1); if (e.key === 'ArrowRight') go(ply + 1); } };
$('install').onclick = async () => {
  $('install').disabled = true; $('status').textContent = 'Downloading…';
  try { await sf.install(); $('status').textContent = 'Stockfish installed'; }
  catch (e) { $('status').textContent = e.message; }
  $('install').disabled = false;
};
sf.onProgress(t => $('status').textContent = 'Downloading ' + t);
sf.status().then(ok => { $('status').textContent = ok ? 'Stockfish installed' : 'Engine not installed yet'; $('install').disabled = ok; });
draw();

let all = null, ratings = {}, running = false;
let done = {};
try { done = JSON.parse(localStorage.getItem('done')) || {}; } catch {}
const me = () => (localStorage.getItem('user') || '').toLowerCase();
const side = g => g.black.username.toLowerCase() === me() ? 'black' : 'white';
async function loadStats() {
  if (!me()) return $('stats').textContent = 'Add your chess.com username in settings (⚙).';
  $('stats').textContent = 'Loading your full game history…';
  try { [all, ratings] = await Promise.all([sf.games(me(), 1e6), sf.stats(me())]); showStats(); }
  catch (e) { all = null; $('stats').textContent = e.message.replace(/^.*Error: /, ''); }
}
function showStats() {
  if (!all) return;
  const since = Date.now() / 1000 - $('period').value * 86400;
  const recent = all.filter(g => g.end_time >= since);
  const tile = (label, value, note = '') => `<div>${label}<b>${value}</b>${note}</div>`;
  const types = ['bullet', 'blitz', 'rapid', 'daily'].map(t => {
    const list = all.filter(g => g.time_class === t && g.rated).reverse();
    const inside = list.filter(g => g.end_time >= since);
    const before = list.filter(g => g.end_time < since).at(-1) || inside[0];
    const diff = inside.length ? inside.at(-1)[side(inside.at(-1))].rating - before[side(before)].rating : 0;
    return tile(t, ratings['chess_' + t]?.last.rating ?? '–', `${diff > 0 ? '+' : ''}${diff} in period`);
  });
  const res = recent.map(g => g[side(g)].result === 'win' ? 'w' : g[side(g) === 'white' ? 'black' : 'white'].result === 'win' ? 'l' : 'd');
  const n = k => res.filter(x => x === k).length;
  const checked = recent.map(g => done[g.url]).filter(Boolean);
  const sum = k => checked.reduce((a, x) => a + x[k], 0);
  const day = t => new Date(t).toDateString();
  const days = Array.from({ length: 30 }, (_, i) => all.filter(g => day(g.end_time * 1000) === day(Date.now() - (29 - i) * 864e5)).length);
  const max = Math.max(1, ...days);
  $('stats').innerHTML = `<div class="tiles">${types.join('')}${tile('Win / loss / draw', `${n('w')} / ${n('l')} / ${n('d')}`)}${tile('Games today', days[29])}` +
    `${tile('‼ Brilliants', sum('brilliant'), `${checked.length} of ${recent.length} games analyzed`)}${tile('Blunders', sum('blunder'))}${tile('Average accuracy', checked.length ? (sum('acc') / checked.length).toFixed(1) : '–')}</div>` +
    `<p>Games per day, last 30 days (busiest: ${Math.max(...days)})</p><div class="days">${days.map((d, i) => `<span style="height:${d / max * 100}%" title="${new Date(Date.now() - (29 - i) * 864e5).toLocaleDateString()}: ${d}"></span>`).join('')}</div>`;
  for (const c of ['white', 'black']) {
    const by = {};
    for (const g of recent) {
      const slug = g.pgn.match(/openings\/([A-Za-z-]+)/)?.[1];
      if (side(g) !== c || !slug) continue;
      const name = (slug.match(/^.*?(Defense|Game|Opening|Gambit|Attack|System)/)?.[0] || slug).replaceAll('-', ' ');
      const o = by[name] ||= { n: 0, w: 0, acc: [] };
      o.n++; if (g[c].result === 'win') o.w++;
      if (done[g.url]) o.acc.push(done[g.url].acc);
    }
    $('stats').insertAdjacentHTML('beforeend', `<h2>Openings as ${c}</h2><table><tr><td>Opening</td><td>Games</td><td>Win</td><td>Accuracy</td></tr>` +
      Object.entries(by).sort((a, b) => b[1].n - a[1].n).slice(0, 8).map(([k, o]) => `<tr><td>${k}</td><td>${o.n}</td><td>${Math.round(o.w / o.n * 100)}%</td><td>${o.acc.length ? (o.acc.reduce((x, y) => x + y) / o.acc.length).toFixed(1) : '–'}</td></tr>`).join('') + '</table>');
  }
}
async function batch() {
  if (running) return;
  if (!all) await loadStats();
  if (!all) return;
  running = true;
  try {
    await loadBook();
    const todo = all.filter(g => !done[g.url]);
    for (let k = 0; k < todo.length && running; k++) {
      $('progress').textContent = `Analyzing game ${k + 1} of ${todo.length}…`;
      const g = todo[k], chess = new Chess();
      try { chess.loadPgn(g.pgn); } catch { continue; }
      const list = chess.history({ verbose: true });
      if (!list.length) continue;
      await warm([list[0].before, ...list.map(m => m.after)], `depth ${$('bulk').value}`, () => running);
      if (!running) break;
      const ev = [await evaluate(list[0].before, `depth ${$('bulk').value}`)], marks = [];
      let acc = 0, count = 0;
      for (let i = 0; i < list.length && running; i++) {
        ev[i + 1] = await evaluate(list[i].after, `depth ${$('bulk').value}`);
        const loss = Math.max(0, ev[i].w - (1 - ev[i + 1].w));
        marks[i] = classify(i, loss, list, ev, marks);
        if (list[i].color === side(g)[0]) { count++; acc += Math.max(0, Math.min(100, 103.17 * Math.exp(-4.354 * loss) - 3.17)); }
      }
      if (!running || !count) continue;
      record(chess.getHeaders(), list, ev, marks);
      const mine = t => marks.filter((x, i) => x === t && list[i].color === side(g)[0]).length;
      done[g.url] = { acc: acc / count, brilliant: mine('Brilliant'), blunder: mine('Blunder') };
      localStorage.setItem('done', JSON.stringify(done));
      showStats();
    }
    notify(`Bulk analysis: ${Object.keys(done).length} matches analyzed so far.`);
    $('progress').textContent = running ? 'All games analyzed.' : 'Stopped. Finished games are saved.';
  } catch (e) { $('progress').textContent = e.message; }
  running = false;
}
$('batch').onclick = batch;
$('stop').onclick = () => running = false;
$('period').onchange = showStats;
$('refresh').onclick = loadStats;
$('save').addEventListener('click', () => { all = null; running = false; });


function reviewing() { return !!pz || (!playing && rated.length > 0); }
function active() { return pz ? pz.chess : playing ? game : line || new Chess(ply ? moves[ply - 1].after : moves[0]?.before); }
async function explore(sq) {
  const c = active(), from = sel;
  const found = from && c.moves({ square: from, verbose: true }).find(m => m.to === sq);
  if (!found) { sel = c.get(sq)?.color === c.turn() ? sq : null; return mark(); }
  const promotion = found.promotion ? await choosePiece() : undefined;
  if (found.promotion && !promotion) return;
  line = c; sound(line.move({ from, to: sq, promotion }).san); sel = null; arrows.clear(); draw(); showLine();
}
async function showLine() {
  const fen = line.fen();
  try {
    const e = await evaluate(fen);
    if (line?.fen() !== fen) return;
    const w = (line.turn() === 'w' ? e.w : 1 - e.w) * 100;
    $('fill').style.height = w + '%';
    $('info').innerHTML = `<b>Your line:</b> ${line.history().join(' ')}<span id="winpct"><br>White win ${w.toFixed(0)}%</span><br>◀ Back undoes a move.`;
    arrows.clear(); if (e.best) arrows.add(e.best.slice(0, 4)); mark();
  } catch (err) { $('info').textContent = err.message; }
}
function timesOf(g, list) {
  const notes = new Map(g.getComments().map(c => [c.fen, c.comment]));
  const [base, inc = 0] = (g.getHeaders().TimeControl || '').split('+').map(Number);
  const left = { w: base, b: base };
  return list.map(m => {
    const s = notes.get(m.after) || '', emt = s.match(/%emt ([\d.]+)/), k = s.match(/%clk (\d+):(\d+):([\d.]+)/);
    if (emt) return { spent: +emt[1] };
    if (!k || !base) return null;
    const rest = k[1] * 3600 + k[2] * 60 + +k[3], spent = Math.max(0, left[m.color] + inc - rest);
    left[m.color] = rest;
    return { spent, low: rest < base * 0.1 };
  });
}
const running_ = () => playing && !over() && game.history().length > 0;
function finish(result, text) {
  flagged = true; thinking = false; premove = sel = null; token++;
  game.setHeader('Result', result); $('info').textContent = text; saveBot(); draw(); autoReview();
}
$('resign').onclick = () => { if (running_()) finish($('side').value === 'w' ? '0-1' : '1-0', 'You resigned'); };
$('offer').onclick = async () => {
  if (!running_() || !canMove()) return;
  const fen = game.fen(), e = await evaluate(fen, 'depth 10');
  if (game.fen() !== fen || !running_()) return;
  if (1 - e.w <= 0.55) finish('1/2-1/2', 'Draw agreed'); else $('info').textContent = 'The bot declines the draw.';
};
$('takeback').onclick = () => {
  if (!running_()) return;
  token++; thinking = false; premove = sel = null;
  takebacks++;
  game.undo();
  while (game.turn() !== $('side').value && game.history().length) game.undo();
  draw(); bot();
};
$('rematch').onclick = () => { $('side').value = $('side').value === 'w' ? 'b' : 'w'; $('play').click(); };

const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
function coach(i) {
  const m = moves[i], t = rated[i], before = evals[i], after = evals[i + 1];
  const prefer = before.best ? new Chess(m.before).move(parse(before.best)) : null;
  if (t === 'Book') return 'A known opening move.';
  if (t === 'Forced') return 'This was the only legal move.';
  if (t === 'Brilliant') return `A sound sacrifice: you offer the ${NAMES[m.piece]} and keep a good position.`;
  if (t === 'Great') return 'The one move that holds your advantage; the alternatives were clearly worse.';
  if (['Best', 'Excellent', 'Good'].includes(t)) return 'A solid choice that keeps the position under control.';
  const notes = [], c = new Chess(m.after);
  if (after.best) {
    const reply = c.move(parse(after.best));
    if (after.lines[0]?.cp > 9000) notes.push(`This allows a forced mate, starting with ${reply.san}.`);
    else if (reply.captured && !new Chess(m.after).isAttacked(reply.to, m.color)) notes.push(`It leaves your ${NAMES[reply.captured]} on ${reply.to} undefended (${reply.san}).`);
    else {
      const hit = c.board().flat().filter(x => x && x.color === m.color && x.type !== 'p' && c.attackers(x.square, reply.color).includes(reply.to));
      if (hit.length > 1) notes.push(`${reply.san} forks your ${hit.map(x => NAMES[x.type]).join(' and ')}.`);
      else notes.push(`Your opponent's strongest answer is ${reply.san}.`);
    }
  }
  if (prefer) notes.push(prefer.captured ? `${prefer.san} would have won a ${NAMES[prefer.captured]}.` : `${prefer.san} was stronger.`);
  return notes.join(' ');
}
let prog = { level: 1, solved: 0 };
try { prog = JSON.parse(localStorage.getItem('puzzles')) || prog; } catch {}
function showLevel() {
  if (mode === 'own') {
    $('level').textContent = `${mistakes.filter(x => x.solved).length} / ${mistakes.length}`;
    return $('pzProgress').textContent = 'of your mistakes solved';
  }
  $('level').textContent = 'Level ' + prog.level;
  $('level').textContent = prog.level > TOTAL() ? 'Roadmap complete' : `${STAGES[stageNow()][0]} · Level ${(prog.level - 1) % 20 + 1}`;
  $('pzProgress').textContent = `${THEMES[levelTheme()]}: ${prog.solved} of ${need()} correct`;
  drawMap(stageNow());
}
function enterPuzzle() {
  pauseBoard(); showLevel(); next();
}
function pauseBoard() {
  paused = playing; playing = false; thinking = false; token++; rated = []; moves = []; evals = []; ply = 0; line = sel = null; pz = null; draw();
}
function leavePuzzle() {
  if ($('puzzlePanel').hidden && $('openingPanel').hidden) return;
  pz = sel = null; playing = paused; turnStart = performance.now(); arrows.clear(); players = ['White', 'Black']; draw();
  if (playing) { flipped = $('side').value === 'b'; bot(); }
}
let fetching = false;
async function nextPuzzle() {
  if (fetching) return;
  fetching = true; $('info').textContent = ''; $('pzText').textContent = 'Loading a puzzle…';
  try {
    const d = ['easiest', 'easier', 'normal', 'harder', 'hardest'][Math.min(4, Math.floor((prog.level - 1) / 40))], practice = $('theme').value;
    const { game: g, puzzle } = await sf.puzzle(d, practice || levelTheme());
    if ($('puzzlePanel').hidden || mode !== 'rated') return;
    const chess = new Chess(); chess.loadPgn(g.pgn);
    pz = { chess, solution: puzzle.solution, i: 0, clean: true, practice };
    flipped = chess.turn() === 'b'; sel = null; arrows.clear(); players = ['White', 'Black']; draw();
    $('pzText').textContent = `${chess.turn() === 'w' ? 'White' : 'Black'} to move. Puzzle rating ${puzzle.rating}.`;
  } catch (e) { $('pzText').textContent = e.message.replace(/^.*Error: /, ''); }
  finally { fetching = false; }
}
async function solve(sq) {
  const p = pz, c = p.chess, from = sel, want = p.solution[p.i];
  const found = from && c.moves({ square: from, verbose: true }).find(m => m.to === sq);
  if (!want || !found) { sel = c.get(sq)?.color === c.turn() ? sq : null; return mark(); }
  const promotion = found.promotion ? await choosePiece() : undefined;
  if (p !== pz || (found.promotion && !promotion)) return;
  const tried = c.move({ from, to: sq, promotion }); sel = null;
  let answer;
  // any checkmate counts as solved, as on Lichess
  if (from + sq + (promotion || '') !== want && !c.isCheckmate()) {
    c.undo(); p.clean = false; $(p.train ? 'opText' : 'pzText').textContent = 'Not that one, try again.'; return draw();
  }
  sound(tried.san); arrows.clear(); p.i++;
  if (p.i < p.solution.length && !c.isCheckmate()) {
    answer = c.move(parse(p.solution[p.i++])); sound(answer.san); $(p.train ? 'opText' : 'pzText').textContent = p.train ? `${tried.san}: ${describe(tried)}. Reply ${answer.san}: ${describe(answer)}. ${p.train.note || ''}` : 'Correct, keep going.';
    if (p.train && p.i === p.solution.length) {
      tally.lines[p.train.name] = 1; if (p.train.trap) tally.trap = 1; saveTally();
      $('opText').textContent = `Line complete: ${c.history().join(' ')}`;
    }
  } else {
    p.i = p.solution.length;
    if (p.train) {
      tally.lines[p.train.name] = 1; if (p.train.trap) tally.trap = 1; saveTally();
      $('opText').textContent = `Line complete: ${c.history().join(' ')}`;
      return draw();
    }
    bump('puzzles');
    if (p.own) {
      if (p.clean) { p.own.solved = true; saveMistakes(); }
      showLevel();
      $('pzText').textContent = `Solved. In the game you played ${p.own.played}.`;
      return draw();
    }
    if (!p.practice && prog.level <= TOTAL() && ++prog.solved >= need()) { prog.level++; prog.solved = 0; }
    localStorage.setItem('puzzles', JSON.stringify(prog)); showLevel();
    $('pzText').textContent = p.practice ? 'Solved! Practice does not move the roadmap.' : 'Solved!';
  }
  draw();
}
$('pzNext').onclick = () => next();
for (const [id, value] of [['pzRated', 'rated'], ['pzOwn', 'own']]) $(id).onclick = () => { mode = value; pz = sel = null; arrows.clear(); showLevel(); draw(); next(); };
$('pzHint').onclick = () => {
  if (!pz?.solution[pz.i]) return;
  pz.clean = false; sel = pz.solution[pz.i].slice(0, 2); mark();
};

let mode = 'rated', mistakes = [];
try { mistakes = JSON.parse(localStorage.getItem('mistakes')) || []; } catch {}
const saveMistakes = () => localStorage.setItem('mistakes', JSON.stringify(mistakes));
function record(h, list, ev, marks) {
  const user = (localStorage.getItem('user') || '').toLowerCase();
  const color = h.White === 'You' || h.White?.toLowerCase() === user ? 'w' : h.Black === 'You' || h.Black?.toLowerCase() === user ? 'b' : null;
  analyzeUser(color, list, ev, marks);
  list.forEach((m, i) => {
    if (m.color !== color || !['Mistake', 'Blunder', 'Miss'].includes(marks[i]) || !ev[i].best) return;
    if (!mistakes.some(x => x.fen === m.before)) mistakes.unshift({ fen: m.before, best: ev[i].best, played: m.san, solved: false });
  });
  mistakes.length = Math.min(mistakes.length, 500);
  saveMistakes();
}
function next() {
  if (mode === 'rated') return nextPuzzle();
  $('info').textContent = '';
  const open = mistakes.filter(x => !x.solved && x.fen !== pz?.chess.fen() && x !== pz?.own);
  const own = open[Math.floor(Math.random() * open.length)] || mistakes.find(x => !x.solved);
  if (!own) { pz = null; draw(); return $('pzText').textContent = 'Nothing to solve yet. Analyze some of your games first.'; }
  const chess = new Chess(own.fen);
  pz = { chess, solution: [own.best], i: 0, clean: true, own };
  flipped = chess.turn() === 'b'; sel = null; arrows.clear(); players = ['White', 'Black']; draw();
  $('pzText').textContent = `${chess.turn() === 'w' ? 'White' : 'Black'} to move. Find something better than what you played.`;
}
const cores = navigator.hardwareConcurrency || 2;
for (let n = 1; n <= cores; n++) $('threads').add(new Option(n, n));
$('threads').value = Math.max(1, cores - 1);
for (const id of ['threads', 'depth', 'bulk']) {
  $(id).value = localStorage.getItem(id) || $(id).value;
  $(id).onchange = () => localStorage.setItem(id, $(id).value);
}

// bots
var persona = { name: 'Bot' };
const GAMBITS = ['e4 e5 f4 exf4 Nf3 g5', 'e4 e5 d4 exd4 c3 dxc3', 'd4 d5 e4 dxe4 Nc3 Nf6', 'e4 d5 exd5 Nf6', 'd4 e5 dxe5 Nc6', 'd4 Nf6 c4 c5 d5 b5'].map(x => x.split(' '));
// bot pool: name, elo, style, voice, skin, hair
const BOTS = {
  Personas: [['Tofix', 250, '', 'friendly'], ['Makoz', 400, '', 'friendly'], ['Nisute', 900, '', 'calm']],
  Beginner: [['Pip', 100, 'aggressive', 'friendly', '#f2c7a5', '#c0662b'], ['Bruno', 200, 'pusher', 'grumpy', '#c98f66', '#2b1d16'], ['Nora', 300, 'defensive', 'shy', '#f6d3b8', '#e3b55a'], ['Benny', 400, 'knight', 'friendly', '#e8b48f', '#6b4a2b'], ['Gus', 500, 'trader', 'calm', '#8d5b3f', '#111111'], ['Lulu', 600, 'queen', 'dramatic', '#f0c2a0', '#b0396b']],
  Intermediate: [['Vera', 700, 'gambit', 'cocky', '#e8b48f', '#5a2d82'], ['Otto', 800, 'knight', 'nerdy', '#f4cbae', '#8a8a8a'], ['Freya', 900, 'queen', 'dramatic', '#f6d3b8', '#d2691e'], ['Milo', 1000, 'aggressive', 'cocky', '#a86f4c', '#3a2416'], ['Ines', 1200, 'defensive', 'nerdy', '#d9a178', '#1f1a24']],
  Advanced: [['Rita', 1300, 'trader', 'grumpy', '#f1c6a8', '#a32626'], ['Kofi', 1400, 'knight', 'friendly', '#6f4430', '#15110f'], ['Dario', 1500, 'gambit', 'dramatic', '#e2ad86', '#2e2a28'], ['Yuki', 1600, 'pusher', 'shy', '#f7d9c0', '#20232e']],
  Expert: [['Magda', 1700, 'aggressive', 'grumpy', '#eec3a4', '#d8d8d8'], ['Viktor', 1800, 'queen', 'cocky', '#d8a684', '#6b4a2b'], ['Sage', 1900, '', 'calm', '#b98260', '#e8e8e8'], ['The Wall', 2000, 'defensive', 'calm', '#9a9a9a', '#444444']]
};
const POOL = Object.fromEntries(Object.values(BOTS).flat().map(b => [b[0], b]));
const VOICE = {
  friendly: ['Hi! Let’s have a good game.', 'I’ll borrow that.', 'Nice capture!', 'Check!', 'Good game!', 'You played great!', 'Your turn.'],
  grumpy: ['Fine. Let’s get this over with.', 'Mine now.', 'Hey! I needed that.', 'Check. Pay attention.', 'As expected.', 'Bah. Lucky.', 'Hurry up.'],
  shy: ['Um… hello.', 'Sorry, I took it.', 'Oh no…', 'Check… sorry.', 'I won? Really?', 'You’re so good.', 'Is that okay?'],
  cocky: ['Try to keep up.', 'Too easy.', 'I let you have that.', 'Check! Feeling it?', 'Never in doubt.', 'Beginner’s luck.', 'Watch and learn.'],
  nerdy: ['Calculating. Hello!', 'Material advantage acquired.', 'My evaluation just dropped.', 'Check, as theory suggests.', 'A textbook finish.', 'Fascinating. I must study that.', 'Interesting position.'],
  dramatic: ['At last, a worthy rival!', 'Victory is near!', 'Betrayal!', 'Your king trembles!', 'A glorious triumph!', 'I am undone!', 'The plot thickens.'],
  calm: ['Take your time.', 'I’ll take that.', 'Well spotted.', 'Check.', 'A good lesson for both of us.', 'Well played.', 'Breathe, then move.']
};
let crowns = {}, gameBot = null, takebacks = 0;
try { crowns = JSON.parse(localStorage.getItem('crowns')) || {}; } catch {}
const CROWN = '<svg class="crown" viewBox="0 0 24 24"><path d="M3 7l5 4 4-7 4 7 5-4-2 12H5z"/></svg>';
const crownRow = n => [1, 2, 3].map(i => `<span class="${i <= n ? 'won' : ''}">${CROWN}</span>`).join('');
function face(name, state) {
  if (['Makoz', 'Nisute', 'Tofix'].includes(name)) return `avatars/${name}${state}.svg`;
  const [, , , voice, skin, hair] = POOL[name];
  const i = Object.keys(POOL).filter(k => !['Makoz', 'Nisute', 'Tofix'].includes(k)).indexOf(name);
  // every hairstyle is a layer behind the head plus a cap that overlaps the forehead, so nothing floats
  const BACK = { long: '<path d="M28 40Q26 17 50 17t22 23l5 32q-11 8-15-6H38q-4 14-15 6z"/>', bob: '<path d="M29 36Q28 16 50 16t21 20l3 23q-10 7-14-5H40q-4 12-14 5z"/>', afro: '<circle cx="50" cy="33" r="25"/>', tail: '<path d="M64 24q22 2 15 42-13-6-10-24z"/>', bun: '<circle cx="50" cy="15" r="9"/>', pigtails: '<circle cx="25" cy="42" r="10"/><circle cx="75" cy="42" r="10"/>', none: '' };
  const TOP = 'M31 43Q27 17 50 17t19 26';
  const FRONT = { short: TOP + 'Q66 29 50 28T31 43z', sweep: TOP + 'L65 33Q50 24 34 37z', fringe: TOP + 'L68 34Q50 39 32 34z', part: TOP + 'Q66 28 44 25Q42 33 31 43z',
    spikes: 'M31 43L28 26l9 2 2-15 9 8 8-11 4 11 12-3-3 10 4 3-4 14Q66 29 50 29T31 43z', curls: 'M31 42q-7-6 0-11-3-10 8-10 3-10 11-5 8-5 11 5 11 0 8 10 7 5 0 11-6-13-19-12t-19 12z', mohawk: 'M44 30Q40 6 52 7t4 23q-6-4-12 0z', bald: '' };
  const STYLES = [['none', 'sweep'], ['tail', 'part'], ['bob', 'fringe'], ['none', 'short'], ['pigtails', 'fringe'], ['none', 'spikes'], ['bob', 'sweep'], ['none', 'bald'], ['none', 'mohawk'], ['afro', 'short'], ['long', 'part'], ['none', 'curls'], ['bun', 'short'], ['bob', 'sweep'], ['none', 'part'], ['tail', 'fringe'], ['bun', 'sweep'], ['none', 'bald']];
  const [back, front] = STYLES[i % STYLES.length];
  const top = `hsl(${i * 67 % 360},45%,${36 + i % 4 * 9}%)`, alt = `hsl(${(i * 67 + 180) % 360},45%,75%)`;
  const body = `<path d="M13 100Q16 74 36 68h28q20 6 23 32z" fill="${top}"/>`;
  const neck = `<path d="M43 56h14v14q-7 7-14 0z" fill="${skin}"/>`;
  const CLOTHES = [
    `<path d="M36 68q3 14 14 14t14-14q-4-3-8-2-1 9-6 10-5-1-6-10-4-1-8 2z" fill="${top}"/><path d="M45 80l-2 16M55 80l2 14" fill="none" stroke="#2b2a30"/>`,
    `<path d="M41 68q9 10 18 0" fill="none" stroke="${alt}" stroke-width="4"/>`,
    `<path d="M40 68l10 11 10-11 4 5-7 9-7-3-7 3-7-9z" fill="#fff"/><path d="M47 80h6l3 16-6 5-6-5z" fill="${alt}"/>`,
    `<path d="M41 62h18v12q-9 5-18 0z" fill="${top}"/>`,
    `<path d="M38 68l12 32 12-32-12 6z" fill="${alt}"/><path d="M38 68l12 32 12-32" fill="none" stroke-width="2.5"/>`,
    `<path d="M20 84q30 6 60 0M16 93q34 7 68 0" fill="none" stroke="${alt}" stroke-width="4"/>`,
    `<path d="M33 70l8 30M67 70l-8 30" fill="none" stroke="${alt}" stroke-width="6"/><circle cx="39" cy="88" r="2" fill="#fff"/><circle cx="61" cy="88" r="2" fill="#fff"/>`
  ];
  const mouth = state === 'Static' ? '<path d="M43 60q7 5 14 0" fill="none"/>' : '<ellipse cx="50" cy="61" rx="7" ry="3" fill="#7a2f33"><animate attributeName="ry" values="1.5;5;2;4;1.5" dur=".6s" repeatCount="indefinite"/></ellipse>';
  const wave = state === 'Waving' ? `<g fill="${skin}"><path d="M14 76L9 58q0-3 3-2l4 9-1-17q2-3 4 0l2 16 2-18q3-2 4 1l-1 18 5-11q3-1 3 2l-4 17q-6 9-17 3z"/><animateTransform attributeName="transform" type="rotate" values="-12 20 82;12 20 82;-12 20 82" dur=".8s" repeatCount="indefinite"/></g>` : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" stroke="#4a3426" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"><clipPath id="c"><circle cx="50" cy="50" r="49"/></clipPath><g clip-path="url(#c)"><rect width="100" height="100" fill="#9fb0bb" stroke="none"/><g fill="${hair}">${BACK[back]}</g>` +
    body + neck + CLOTHES[i % CLOTHES.length] +
    `<ellipse cx="31" cy="44" rx="4" ry="6" fill="${skin}"/><ellipse cx="69" cy="44" rx="4" ry="6" fill="${skin}"/><path d="M32 34q1-14 18-14t18 14v14q-2 18-18 21-16-3-18-21z" fill="${skin}"/>` +
    (i % 5 === 3 && !['Nora', 'Lulu', 'Vera', 'Freya', 'Ines', 'Rita', 'Yuki', 'Magda'].includes(name) ? `<path d="M36 54q14 8 28 0-3 14-14 16-11-2-14-16z" fill="${hair}" opacity=".6" stroke="none"/>` : '') +
    `<circle cx="42" cy="43" r="1.8" fill="#3b2b22"/><circle cx="58" cy="43" r="1.8" fill="#3b2b22"/><path d="${voice === 'grumpy' ? 'M36 35l11 4M64 35l-11 4' : 'M37 37q5-3 10 0M53 37q5-3 10 0'}" fill="none" stroke-width="2.4"/><path d="M50 45q-1 6-3 8q3 3 6 0" fill="none"/>` +
    (voice === 'nerdy' || voice === 'calm' ? '<g fill="none" stroke="#2a2326" stroke-width="2.2"><rect x="35" y="38" width="13" height="10" rx="3"/><rect x="52" y="38" width="13" height="10" rx="3"/><path d="M48 42h4"/></g>' : '') +
    mouth + (FRONT[front] ? `<path d="${FRONT[front]}" fill="${hair}"/>` : '') + wave + '</g></svg>';
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
}

let closed = {};
try { closed = JSON.parse(localStorage.getItem('closed')) || {}; } catch {}
function drawBots() {
  $('bots').innerHTML = Object.entries(BOTS).map(([level, list]) => `<h3 data-cat="${level}">${closed[level] ? '▸' : '▾'} ${level} (${list.length})</h3><div class="botgrid"${closed[level] ? ' hidden' : ''}>` +
    list.map(([name, elo, style]) => `<button data-bot="${name}" class="${persona.name === name ? 'on' : ''}" title="${style || 'balanced'} style"><img src="${face(name, 'Static')}" alt="">${name}<small>${elo}</small>${crownRow(crowns[name] || 0)}</button>`).join('') + '</div>').join('');
  $('bots').insertAdjacentHTML('beforeend', `<h3>Custom</h3><div class="botgrid"><button id="custom"><img src="icons/custom.svg" alt="">Custom opponent<small>any Elo</small></button></div>`);
  $('custom').onclick = () => { persona = { name: 'Bot' }; drawBots(); showChar(); $('custom').classList.add('on'); $('customBox').hidden = false; };
  for (const h of $('bots').querySelectorAll('h3[data-cat]')) h.onclick = () => {
    closed[h.dataset.cat] = !closed[h.dataset.cat];
    localStorage.setItem('closed', JSON.stringify(closed)); drawBots();
  };
  for (const b of $('bots').querySelectorAll('button[data-bot]')) b.onclick = () => {
    $('customBox').hidden = true;
    const [name, elo, style, voice] = POOL[b.dataset.bot];
    persona = { name, style, avatar: name, voice };
    $('elo').value = $('eloOut').value = elo;
    drawBots(); showChar(); act(name, 'Waving', 3000, VOICE[voice][0]);
  };
}
drawBots();
function award() {
  const result = game.getHeaders().Result, won = result === ($('side').value === 'w' ? '1-0' : '0-1');
  if (!gameBot?.avatar) return;
  if (won) {
    const n = takebacks === 0 ? 3 : takebacks <= 2 ? 2 : 1;
    crowns[gameBot.name] = Math.max(n, crowns[gameBot.name] || 0);
    localStorage.setItem('crowns', JSON.stringify(crowns)); drawBots();
  }
}
function choose(legal, r, random) {
  if (persona.style === 'gambit') {
    const played = game.history(), book = GAMBITS.find(g => g.length > played.length && played.every((m, i) => m === g[i]));
    const move = book && legal.find(m => m.san === book[played.length]);
    if (move) return move;
  }
  const taste = m => ({ aggressive: (m.san.includes('+') ? 2 : 0) + (m.captured ? 1 : 0), defensive: (m.san.startsWith('O') ? 3 : 0) + (m.captured || m.san.includes('+') ? 0 : 1), trader: m.captured ? 2 : 0, pusher: m.piece === 'p' ? 2 : 0, queen: m.piece === 'q' ? 2 : 0, knight: m.piece === 'n' ? 2 : 0 })[persona.style] || 0;
  const pick = a => a[Math.floor(Math.random() * a.length)];
  if (random) return [pick(legal), pick(legal), pick(legal)].sort((a, b) => persona.style ? taste(b) - taste(a) : 0)[0];
  const best = parse(r.best);
  if (!persona.style) return best;
  const near = r.lines.filter(l => l && r.lines[0].cp - l.cp <= 60).map(l => legal.find(m => m.from + m.to + (m.promotion || '') === l.move)).filter(Boolean);
  return near.sort((a, b) => taste(b) - taste(a))[0] || best;
}
// opening trainer
const TRAPS = [
  ['Legal trap', 'w', 'e4 e5 Nf3 d6 Bc4 Bg4 Nc3 g6 Nxe5 Bxd1 Bxf7+ Ke7 Nd5#', 'The pin is not real: the minor pieces mate.'],
  ["Scholar's mate", 'w', 'e4 e5 Bc4 Nc6 Qh5 Nf6 Qxf7#', 'Queen and bishop both aim at f7.'],
  ['Smothered Caro-Kann', 'w', 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7 Qe2 Ngf6 Nd6#', 'The queen pins the e7 pawn.'],
  ['Englund Gambit trap', 'b', 'd4 e5 dxe5 Nc6 Nf3 Qe7 Bf4 Qb4+ Bd2 Qxb2 Bc3 Bb4 Qd2 Bxc3 Qxc3 Qc1#', 'Grab b2, then pin the defender.'],
  ['Blackburne Shilling trap', 'b', 'e4 e5 Nf3 Nc6 Bc4 Nd4 Nxe5 Qg5 Nxf7 Qxg2 Rf1 Qxe4+ Be2 Nf3#', 'Offer e5 to attack g2.'],
  ['Elephant trap', 'b', 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Nbd7 cxd5 exd5 Nxd5 Nxd5 Bxd8 Bb4+ Qd2 Bxd2+ Kxd2 Kxd8', 'A check on b4 wins the queen back with profit.'],
  ['Lasker trap', 'b', 'd4 d5 c4 e5 dxe5 d4 e3 Bb4+ Bd2 dxe3 Bxb4 exf2+ Ke2 fxg1=N+', 'Promote to a knight, not a queen.'],
  ['Budapest smothered mate', 'b', 'd4 Nf6 c4 e5 dxe5 Ng4 Bf4 Nc6 Nf3 Bb4+ Nbd2 Qe7 a3 Ngxe5 axb4 Nd3#', 'The e2 pawn is pinned by your queen.']
].map(([name, side, san, note]) => ({ name, side, san, note, trap: true }));
let openingList = [], current;
async function showOpenings() {
  if (!openingList.length) openingList = (await sf.book()).split('\n').map(l => l.split('\t')).filter(x => x[2] && x[0] !== 'eco').map(([, name, pgn]) => ({ name, san: pgn.trim().replace(/\d+\.\s*/g, '') }));
  const kind = $('opKind').value, q = $('opSearch').value.toLowerCase();
  const found = (kind === 'trap' ? TRAPS : openingList).filter(o => o.name.toLowerCase().includes(q) && (kind !== 'gambit' || o.name.includes('Gambit')));
  $('opList').innerHTML = `<p>${found.length} lines${found.length > 100 ? ', showing 100. Search to narrow them down.' : ''}${openingList.length ? '' : ' Install Stockfish in Settings to download the openings.'}</p>`;
  for (const o of found.slice(0, 100)) row($('opList'), tally.lines[o.name] ? '✓' : '♟', tally.lines[o.name] ? 'Win' : 'Draw', o.name, o.san, () => train(o));
}
function train(o) {
  current = o;
  if (o.side) $('opSide').value = o.side;
  const replay = new Chess(), solution = o.san.split(' ').map(s => { const m = replay.move(s); return m.from + m.to + (m.promotion || ''); });
  const chess = new Chess(), side = $('opSide').value;
  pz = { chess, solution, i: 0, train: o };
  if (side === 'b') chess.move(parse(solution[pz.i++]));
  flipped = side === 'b'; sel = null; arrows.clear(); players = ['White', 'Black']; draw();
  $('opPlan').textContent = plan(o.name);
  $('opText').textContent = `${o.name}. ${o.note || 'Play the line. Hint shows the next move.'}`;
  $('opList').closest('aside').scrollTop = 0;
  lesson();
}
$('opSearch').oninput = $('opKind').onchange = showOpenings;
$('opSide').onchange = $('opAgain').onclick = () => current && train(current);
$('opHint').onclick = () => { if (pz?.solution[pz.i]) { arrows.clear(); arrows.add(pz.solution[pz.i].slice(0, 4)); mark(); } };
// streaks, achievements, weaknesses
const load_ = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } };
const tally = load_('tally', { lines: {}, brilliant: 0 }), daily = load_('days', {}), phases = load_('phases', {});
const saveTally = () => localStorage.setItem('tally', JSON.stringify(tally));
function bump(kind) {
  const d = daily[new Date().toDateString()] ||= { puzzles: 0, reviews: 0 };
  d[kind]++; localStorage.setItem('days', JSON.stringify(daily));
}
const met = d => d && d.puzzles >= 5 && d.reviews >= 1;
function streak() {
  const day = new Date();
  let n = 0;
  if (!met(daily[day.toDateString()])) day.setDate(day.getDate() - 1);
  while (met(daily[day.toDateString()])) { n++; day.setDate(day.getDate() - 1); }
  return n;
}
function analyzeUser(color, list, ev, marks) {
  const key = list.at(-1)?.after;
  if (!color || !key || phases[key]) return;
  const p = { Opening: [0, 0], Middlegame: [0, 0], Endgame: [0, 0] };
  list.forEach((m, i) => {
    if (m.color !== color) return;
    const material = [...m.before.split(' ')[0].toLowerCase()].reduce((a, ch) => a + ({ q: 9, r: 5, b: 3, n: 3 }[ch] || 0), 0);
    const name = material <= 16 ? 'Endgame' : i < 20 ? 'Opening' : 'Middlegame';
    p[name][0] += Math.max(0, Math.min(100, 103.17 * Math.exp(-4.354 * Math.max(0, ev[i].w - (1 - ev[i + 1].w))) - 3.17));
    p[name][1]++;
    if (marks[i] === 'Brilliant') tally.brilliant++;
    (tally.moves ||= {})[marks[i]] = (tally.moves[marks[i]] || 0) + 1;
  });
  phases[key] = p; localStorage.setItem('phases', JSON.stringify(phases)); saveTally();
}
function showWeak() {
  const rows = ['Opening', 'Middlegame', 'Endgame'].map(name => {
    const [sum, n] = Object.values(phases).reduce((a, g) => [a[0] + g[name][0], a[1] + g[name][1]], [0, 0]);
    return { name, acc: n ? sum / n : null, n };
  });
  const worst = rows.filter(x => x.n).sort((a, b) => a.acc - b.acc)[0];
  $('weak').innerHTML = `<div class="tiles">${rows.map(x => `<div>${x.name}<b>${x.n ? x.acc.toFixed(1) : '–'}</b>${x.n} moves</div>`).join('')}</div><p>${worst ? `Work on your ${worst.name.toLowerCase()} first.` : 'Analyze some games to get a weakness report.'}</p>`;
}
const range = (from, to, step) => Array.from({ length: (to - from) / step + 1 }, (_, i) => from + i * step);
function goals() {
  const wins = history.filter(g => g.pgn.includes(`[Result "${g.color === 'w' ? '1-0' : '0-1'}"]`));
  const lines = Object.keys(tally.lines), traps = TRAPS.filter(t => tally.lines[t.name]).length;
  const gambits = lines.filter(n => n.includes('Gambit') && !TRAPS.some(t => t.name === n)).length;
  const mp = load_('mp', { elo: 100, wins: 0 });
  // title, current value, tiers, unit
  return [
    ['Multiplayer Elo', mp.elo, [...range(150, 2000, 50), ...range(2250, 5000, 250)], 'Elo'], ['Multiplayer wins', mp.wins, range(5, 100, 5), 'wins'],
    ['Bot wins', wins.length, [1, 5, 10, 25, 50, 100, 250], 'wins'], ['Strongest bot beaten', Math.max(0, ...wins.map(g => +g.elo)), [400, 900, 1000, 1500, 2000], 'Elo'],
    ['Puzzle chapters', Math.floor((prog.level - 1) / 20), range(1, STAGES.length, 1), 'chapters'],
    ['App streak', appStreak(), [3, 7, 14, 30, 60, 100, 365], 'days'], ['Daily goal streak', streak(), [3, 7, 30, 100], 'days'],
    ['Mistakes fixed', mistakes.filter(x => x.solved).length, [1, 10, 25, 50, 100], 'fixed'],
    ['Openings learned', lines.length - gambits - traps, [1, 10, 25, 50, 100], 'lines'], ['Gambits learned', gambits, [1, 5, 10, 25], 'gambits'], ['Traps learned', traps, [1, 4, TRAPS.length], 'traps'],
    ['Brilliant moves', tally.brilliant, [1, 10, 50], 'brilliants'], ['Total playtime', Math.floor(playtime() / 3600), [1, 5, 10, 25, 50, 100], 'hours'], ['Crowns earned', Object.values(crowns).reduce((a, b) => a + b, 0), [3, 10, 30, 60], 'crowns'], ['Game reviews', Object.values(daily).reduce((a, d) => a + d.reviews, 0), [1, 10, 50, 100], 'reviews']
  ];
}
function showAwards() {
  const today = daily[new Date().toDateString()] || { puzzles: 0, reviews: 0 };
  $('awards').innerHTML = `<div class="tiles"><div>App streak<b>${flame()} ${appStreak()}</b>days</div><div>Today's goal<b>${Math.min(today.puzzles, 5)}/5 · ${Math.min(today.reviews, 1)}/1</b>puzzles · review</div></div>` +
    goals().map(([title, have, tiers, unit]) => {
      const got = tiers.filter(t => have >= t).length, next = tiers[got];
      return `<div class="goal"><b>${goalIcon(title)} ${title}</b><span>${got} / ${tiers.length}</span><progress max="${next || 1}" value="${next ? have : 1}"></progress><small>${next ? `${have} of ${next} ${unit}` : 'All unlocked'}</small></div>`;
    }).join('');
}

const TIERS = ['Beginner', 'Intermediate', 'Advanced', 'Expert', 'Master'];
const THEMES = { mateIn1: 'Mate in 1', hangingPiece: 'Hanging pieces', fork: 'Forks', pin: 'Pins', mateIn2: 'Mate in 2', skewer: 'Skewers', discoveredAttack: 'Discovered attacks', backRankMate: 'Back rank mates', trappedPiece: 'Trapped pieces', mix: 'Mixed', deflection: 'Deflection', attraction: 'Attraction', sacrifice: 'Sacrifices', mateIn3: 'Mate in 3', endgame: 'Endgames', promotion: 'Promotion' };
function levelTheme() { const k = Object.keys(THEMES); return k[(prog.level - 1) % k.length]; }
function need() { return 5; }
// add a [name, colour] pair here to add 20 more levels
const STAGES = [['Wood', '#8a5a33'], ['Stone', '#8b9095'], ['Copper', '#c4713f'], ['Iron', '#5f6b78'], ['Bronze', '#a87b32'], ['Silver', '#b9c3cc'], ['Gold', '#e0b020'], ['Platinum', '#6fc6c0'], ['Diamond', '#4aa8f0'], ['Obsidian', '#4b3a6b']];
function TOTAL() { return STAGES.length * 20; }
function stageNow() { return Math.min(STAGES.length - 1, Math.floor((prog.level - 1) / 20)); }
function drawMap(open) {
  $('map').innerHTML = STAGES.map(([name, colour], s) => {
    const done = Math.max(0, Math.min(20, prog.level - 1 - s * 20));
    const nodes = s !== open ? '' : '<div class="nodes">' + Array.from({ length: 20 }, (_, i) => {
      const n = s * 20 + i + 1, row = Math.floor(i / 5), col = row % 2 ? 5 - i % 5 : i % 5 + 1;
      return `<span class="${n < prog.level ? 'done' : n === prog.level ? 'now' : ''}" style="grid-area:${row + 1}/${col};--c:${colour}">${n < prog.level ? '✓' : i + 1}</span>`;
    }).join('') + '</div>';
    return `<button class="stage${done || s <= stageNow() ? '' : ' locked'}" data-s="${s}"><em style="background:${colour}">${s + 1}</em><b>${name}</b><small>${done}/20</small></button>${nodes}`;
  }).join('');
  for (const b of $('map').querySelectorAll('.stage')) b.onclick = () => drawMap(+b.dataset.s);
  const now = $('map').querySelector('.now');
  if (now) now.onclick = () => { $('theme').value = ''; mode = 'rated'; next(); };
}
for (const [value, label] of Object.entries(THEMES)) $('theme').add(new Option('Practice: ' + label, value));
$('theme').onchange = () => { mode = 'rated'; showLevel(); next(); };
const PLANS = {
  'Italian Game': 'Aim the bishop at f7, castle early, then build the centre with c3 and d4. Black develops evenly and looks for ...d5.',
  'Evans Gambit': 'White gives the b-pawn to gain time for c3 and d4 and a fast attack.',
  'Ruy Lopez': 'White pressures the knight that guards e5 and builds slowly with c3, d4 and a knight tour to g3. Black gains queenside space with ...a6 and ...b5.',
  'Sicilian Defense': 'Black fights for d4 from the side. White usually gets faster development and kingside chances; Black gets the c-file and queenside play.',
  'Najdorf': '...a6 keeps pieces off b5 and prepares ...e5 or ...b5. Expect sharp play.',
  'Dragon': 'Black puts the bishop on g7 to rake the long diagonal; opposite-side castling races are common.',
  'French Defense': 'Black challenges e4 with ...d5 and attacks White’s centre with ...c5. The problem piece is the c8 bishop.',
  'Caro-Kann': 'A solid way to play ...d5 while keeping the c8 bishop free.',
  'Scandinavian': 'Black hits e4 at once, accepting some lost time if the queen recaptures.',
  'Pirc': 'Black lets White take the centre, then strikes it with ...e5 or ...c5.',
  'Modern Defense': 'A flexible fianchetto that invites White forward and counterattacks later.',
  'Alekhine': 'The knight tempts White’s pawns forward so they can be undermined.',
  "Queen's Gambit": 'White offers the c-pawn to pull Black away from the centre; the pawn can usually be won back.',
  'Slav': 'Black supports d5 with ...c6 and keeps the light bishop active.',
  "King's Indian": 'Black allows a big centre, then attacks it with ...e5 or ...c5 and often storms the kingside.',
  'Nimzo-Indian': 'The bishop pin on c3 controls e4; Black is happy to double White’s pawns.',
  "Queen's Indian": 'Black controls e4 with pieces from b7 and b4.',
  'Grünfeld': 'Black gives White the centre and then batters it with the g7 bishop and ...c5.',
  'Dutch': '...f5 claims e4 and aims for a kingside attack, at some cost to king safety.',
  'Benoni': 'Black accepts less space for active pieces and queenside pawns.',
  'Benko Gambit': 'A pawn buys lasting pressure on the a and b files.',
  'London': 'An easy setup: bishop to f4, then e3, c3 and a knight to e5.',
  'Catalan': 'A queen’s pawn opening with a g2 bishop that presses the queenside.',
  'English': 'White controls d5 from the flank and often fianchettoes.',
  'Réti': 'White holds back the centre pawns and attacks Black’s centre with pieces.',
  "King's Gambit": 'White gives the f-pawn for the centre and the open f-file. Very sharp.',
  'Vienna': 'Nc3 first keeps the f4 break in reserve.',
  'Scotch': 'd4 opens the centre early for free piece play.',
  'Petrov': 'Black counterattacks e4 instead of defending e5.',
  'Russian Game': 'Black counterattacks e4 instead of defending e5.',
  'Philidor': 'A solid but cramped defence of e5 with ...d6.',
  'Four Knights': 'Calm development where the first pawn break decides the character.',
  'Englund': 'A risky pawn offer that relies on traps; if White knows them, White is better.',
  'Budapest': 'Black gives the e-pawn briefly and wins it back with active knights.',
  'Danish': 'White gives two pawns for two raking bishops.'
};
function plan(name) {
  const key = Object.keys(PLANS).filter(k => name.includes(k)).sort((a, b) => b.length - a.length)[0];
  return PLANS[key] || 'General plan: fight for the centre, develop knights and bishops, castle, then connect the rooks.';
}
function describe(m) {
  if (m.san.startsWith('O-O')) return 'castles, securing the king and activating a rook';
  if (m.captured) return `takes a ${NAMES[m.captured]}`;
  if (m.san.includes('+')) return 'gives check';
  if (m.piece === 'p') return 'de'.includes(m.to[0]) ? 'claims the centre' : 'gains space or prepares development';
  if (m.piece === 'n' || m.piece === 'b') return /[18]/.test(m.from[1]) ? `develops the ${NAMES[m.piece]}` : `repositions the ${NAMES[m.piece]}`;
  return `moves the ${NAMES[m.piece]}`;
}

const NOTES = {"Legal trap": {"6": "Black pins your knight and thinks it cannot move.", "8": "Move the pinned knight anyway: if Black takes the queen, the minor pieces mate.", "10": "The bishop check drags the king into the open.", "12": "The second knight finishes: every escape square is covered."}, "Scholar's mate": {"4": "The queen joins the bishop against f7, which only the king defends.", "6": "f7 falls with mate because the king cannot recapture a protected queen."}, "Smothered Caro-Kann": {"8": "The queen looks quiet but lines up with the king, pinning e7.", "10": "The e7 pawn cannot capture, so the knight check is mate."}, "Englund Gambit trap": {"7": "Check and hit b2 at once.", "11": "Pin the c3 bishop to the king so it cannot help.", "15": "With the queen traded off the diagonal, c1 is mate."}, "Blackburne Shilling trap": {"5": "This looks like a blunder that leaves e5 hanging. It is the bait.", "7": "Attack the knight and g2 together.", "13": "The bishop on e2 is pinned to the king, so the knight gives mate."}, "Elephant trap": {"11": "White thinks the pinned knight cannot recapture and grabs d5.", "13": "Take anyway and give up the queen for a moment.", "15": "This check forces White to return the queen."}, "Lasker trap": {"7": "A check that lets the d-pawn keep advancing.", "11": "Opens a path to f2.", "15": "A knight gives check and wins; a queen would not."}, "Budapest smothered mate": {"11": "Leave the threat in place and develop with a pin on the e-pawn.", "13": "White attacks your bishop; ignore it.", "15": "The e2 pawn is pinned by your queen, so d3 is mate."}};
function reasons(m) {
  if (m.san.startsWith('O-O')) return 'It tucks the king away and brings a rook into play.';
  const after = new Chess(m.after), opp = m.color === 'w' ? 'b' : 'w', out = [];
  const hits = x => after.attackers(x, m.color).includes(m.to);
  if (m.captured) out.push(`takes the ${NAMES[m.captured]} on ${m.to}`);
  if (m.san.includes('+')) out.push('gives check, so it must be answered');
  const targets = after.board().flat().filter(x => x && x.color === opp && x.type !== 'k' && hits(x.square) && (x.type !== 'p' || !after.isAttacked(x.square, opp)));
  if (targets.length) out.push(`attacks ${targets.map(x => `the ${NAMES[x.type]} on ${x.square}`).join(' and ')}`);
  const centre = ['d4', 'e4', 'd5', 'e5'].filter(x => x === m.to || hits(x));
  if (centre.length) out.push(`fights for ${centre.join(' and ')} in the centre`);
  if ((m.piece === 'n' || m.piece === 'b') && /[18]/.test(m.from[1])) out.push('develops a piece and clears the way to castle');
  if (!m.captured && after.isAttacked(m.to, opp) && !after.isAttacked(m.to, m.color)) out.push(`offers the ${NAMES[m.piece]} as bait, trading material for time and open lines`);
  return out.length ? `It ${out.slice(0, 3).join(', ')}.` : 'A preparing move that supports the pieces and pawn breaks to come.';
}
function lesson() {
  const p = pz;
  if (!p?.train) return;
  const played = p.chess.history({ verbose: true }), last = played.at(-1);
  const why = (m, n) => NOTES[p.train.name]?.[n] || reasons(m);
  const theirs = last && last.color !== $('opSide').value ? `<p>They played <b>${last.san}</b>. ${why(last, played.length)}</p>` : '';
  arrows.clear();
  if (p.i >= p.solution.length) $('opStep').innerHTML = theirs + 'Line finished. Turn off Guided and restart to test yourself.';
  else {
    const m = new Chess(p.chess.fen()).move(parse(p.solution[p.i]));
    const guided = $('guided').checked;
    if (guided) arrows.add(p.solution[p.i].slice(0, 4));
    $('opStep').innerHTML = theirs + `Step ${p.i + 1} of ${p.solution.length}: ` + (guided ? `play <b>${m.san}</b><br>${why(m, p.i + 1)}` : 'your move. What would you play?');
  }
  mark();
}
$('guided').onchange = lesson;

// characters: coaches in review, opponents in Play bots
var charTimer;
function coachName() { return localStorage.getItem('coach') || ''; }
function act(name, state, ms, text = '') {
  $('charBox').hidden = false;
  clearTimeout(charTimer);
  if ($('charImg').getAttribute('src') !== face(name, state)) $('charImg').src = face(name, state);
  $('bubble').textContent = text;
  if (ms) charTimer = setTimeout(() => {
    $('charImg').src = face(name, 'Static');
    if (!$('playPanel').hidden) $('bubble').textContent = '';
  }, ms);
}
function showChar() {
  const name = !$('playPanel').hidden ? persona.avatar : !$('reviewPanel').hidden ? coachName() : '';
  document.body.classList.toggle('coached', !!coachName());
  clearTimeout(charTimer);
  $('charBox').hidden = !name;
  if (name) act(name, 'Static');
}
function react(m) {
  if (!persona.avatar || !playing) return;
  const mine = m.color === $('side').value, [, take, lose, check, win, lost, idle] = VOICE[persona.voice];
  const text = m.san.includes('#') ? (mine ? lost : win) : mine ? (m.captured ? lose : '') : m.san.includes('+') ? check : m.captured ? take : Math.random() < 0.3 ? idle : ' ';
  if (!text) return act(persona.avatar, 'Static');
  act(persona.avatar, 'Talking', 4500, text.trim());
}
$('coachPick').value = coachName();
$('coachPick').onchange = () => {
  const name = $('coachPick').value;
  localStorage.setItem('coach', name); showChar();
  if (name) act(name, 'Waving', 3000, `Hi, I’m ${name}. Click through the moves and I’ll explain them.`);
};

// playtime counts while a game is running
function playtime() { return +(localStorage.getItem('playtime') || 0); }
setInterval(() => { if (playing && !over() && document.hasFocus() && game.history().length) localStorage.setItem('playtime', playtime() + 10); }, 10000);
// app usage streak and unlock popups
const visits = load_('visits', {});
visits[new Date().toDateString()] = 1; localStorage.setItem('visits', JSON.stringify(visits));
function appStreak() {
  const day = new Date();
  let n = 0;
  while (visits[day.toDateString()]) { n++; day.setDate(day.getDate() - 1); }
  return n;
}
const toasts = [];
let toasting = false;
function toast() {
  if (toasting || !toasts.length) return;
  toasting = true;
  $('toast').textContent = '🏆 Achievement unlocked: ' + toasts.shift();
  $('toast').classList.add('show');
  setTimeout(() => { $('toast').classList.remove('show'); setTimeout(() => { toasting = false; toast(); }, 400); }, 3500);
}
const first = !localStorage.getItem('unlocked'), unlocked = load_('unlocked', {});
function checkAwards(quiet) {
  for (const [title, have, tiers, unit] of goals()) for (const t of tiers) {
    const key = title + t;
    if (have >= t && !unlocked[key]) { unlocked[key] = 1; if (!quiet) toasts.push(`${title}, ${t} ${unit}`); }
  }
  localStorage.setItem('unlocked', JSON.stringify(unlocked));
  toast();
}
checkAwards(first);
setInterval(checkAwards, 3000);

// notifications. Match proposals and friend invites can call notify() once online play exists
const notes = load_('notes', []);
const saveNotes = () => {
  localStorage.setItem('notes', JSON.stringify(notes));
  const n = notes.filter(x => !x.read).length;
  $('badge').textContent = n; $('badge').hidden = !n;
};
function notify(text) { notes.unshift({ text, time: Date.now(), read: false }); notes.length = Math.min(notes.length, 30); saveNotes(); }
function weekly() {
  const since = Date.now() - 7 * 864e5;
  const days = Object.entries(daily).filter(([d]) => new Date(d).getTime() > since).map(x => x[1]);
  const sum = k => days.reduce((a, d) => a + d[k], 0);
  const bots = history.filter(g => g.id > since);
  const wins = bots.filter(g => g.pgn.includes(`[Result "${g.color === 'w' ? '1-0' : '0-1'}"]`)).length;
  return `${sum('reviews')} reviews · ${sum('puzzles')} puzzles · ${bots.length} bot games, ${wins} won`;
}
$('bell').onclick = () => {
  const box = $('inbox');
  box.hidden = !box.hidden;
  if (box.hidden) return;
  box.innerHTML = `<h3>This week</h3><p>${weekly()}</p><h3>Analyzed matches</h3><p>${Object.keys(done).length} from bulk analysis</p><h3>Match proposals and friend invites</h3><p>None. These need online play, which isn’t available yet.</p><h3>Recent</h3>` +
    (notes.map(x => `<p>${x.text}<br><small>${new Date(x.time).toLocaleString()}</small></p>`).join('') || '<p>Nothing new.</p>');
  notes.forEach(x => x.read = true); saveNotes();
};
if (Date.now() - +(localStorage.getItem('weekNote') || 0) > 7 * 864e5) {
  localStorage.setItem('weekNote', Date.now()); notify('Weekly stats: ' + weekly());
}
saveNotes();

// profile. Developers can add backgrounds to this list; a real admin panel needs the online backend
const BANNERS = { Forest: '#2f6b45', Ocean: '#245a8d', Sunset: 'linear-gradient(120deg,#ff8a3d,#c2327a)', Night: 'linear-gradient(120deg,#151a3a,#4b3a6b)', Crimson: '#8c1c2b', Gold: 'linear-gradient(120deg,#8a6a10,#f3d46b)' };
for (const o of $('boardTheme').options) { const [l, d] = o.value.split(','); BANNERS[o.text + ' board'] = `conic-gradient(${d} 25%,${l} 0 50%,${d} 0 75%,${l} 0) 0 0/60px 60px`; }
Object.assign(BANNERS, { Slate: '#4a5568', Mint: '#3fa88a', Plum: '#6b3a78', Coral: '#d9604c', Steel: 'linear-gradient(120deg,#394a5a,#9fb3c4)', Aurora: 'linear-gradient(120deg,#0f8f7a,#4a5bd4,#a24bc4)', Lagoon: 'linear-gradient(120deg,#0b6e8f,#5ed3c6)', Ash: 'linear-gradient(120deg,#222,#666)' });
const me_ = load_('profile', { name: 'Player', color: '#ffffff', effect: '', banner: 'Forest', pic: '' });
const piecePic = t => 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="#81b64c"/><g fill="#fff" stroke="#222" stroke-width="2">${pixel(PIXEL[t])}</g></svg>`);
const PICS = [...Object.keys(PIXEL).map(piecePic), ...Object.keys(POOL).map(n => face(n, 'Static'))];
const myPic = () => me_.pic || PICS[0];
function saveProfile() {
  try { localStorage.setItem('profile', JSON.stringify(me_)); } catch { $('info').textContent = 'That picture is too large to save.'; }
  showProfile();
}
function showProfile() {
  $('navPic').src = $('myPic').src = myPic();
  $('banner').style.background = BANNERS[me_.banner] || BANNERS.Forest;
  $('myName').textContent = me_.name; $('myName').style.color = me_.color; $('myName').className = me_.effect;
  $('pName').value = me_.name; $('pColor').value = me_.color; $('pEffect').value = me_.effect; $('pBanner').value = me_.banner;
  const box = $('pGames'); box.innerHTML = history.length ? '' : '<p>No bot games yet.</p>';
  for (const h of history.slice(0, 20)) {
    const result = h.pgn.match(/\[Result "(.*?)"/)?.[1];
    const res = result === '1/2-1/2' ? 'Draw' : result === (h.color === 'w' ? '1-0' : '0-1') ? 'Win' : 'Loss';
    if (!result || result === '*') continue;
    row(box, res[0], res, `${res} vs bot ${h.elo}`, new Date(h.id).toLocaleString(), () => { tab('play'); analyze(h.pgn, h.color === 'b'); });
  }
}
for (const name of Object.keys(BANNERS)) $('pBanner').add(new Option(name, name));
for (const colour of ['#2f7fd1', '#c0392b', '#7d4bb5', '#d98a1f']) for (const t of ['n', 'q', 'k']) PICS.push(piecePic(t).replace(encodeURIComponent('#81b64c'), encodeURIComponent(colour)));
for (const src of PICS) {
  const img = new Image(); img.src = src;
  img.onclick = () => { me_.pic = src; saveProfile(); };
  $('pics').append(img);
}
for (const [id, key] of [['pName', 'name'], ['pColor', 'color'], ['pEffect', 'effect'], ['pBanner', 'banner']])
  $(id).onchange = () => { me_[key] = $(id).value.trim() || (key === 'name' ? 'Player' : ''); saveProfile(); };
$('pFile').onchange = async () => {
  const file = $('pFile').files[0];
  if (!file) return;
  const bmp = await createImageBitmap(file), side = Math.min(bmp.width, bmp.height), c = document.createElement('canvas');
  c.width = c.height = 160;
  c.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 160, 160);
  me_.pic = c.toDataURL('image/jpeg', 0.85); saveProfile();
};
$('navPic').src = myPic();
$('volume').value = volume();
$('volume').onchange = () => { localStorage.setItem('volume', $('volume').value); sound('Nf3'); };

// name bar pictures
for (const id of ['top', 'bottom']) new MutationObserver(() => {
  const name = $(id).textContent.replace(/ \(?\d+\)?$/, '').trim(), mine = name === 'You' || name.toLowerCase() === (localStorage.getItem('user') || '?').toLowerCase();
  const pic = mine ? myPic() : POOL[name] ? face(name, 'Static') : name.startsWith('Bot') ? 'icons/custom.svg' : '';
  $(id).style.setProperty('--pic', pic ? `url("${pic}")` : 'none');
}).observe($(id), { childList: true });
// in-game buttons and browsing earlier moves
setInterval(() => { const live = !online && playing && !over() && game.history().length > 0; for (const id of ['resign', 'offer', 'takeback']) $(id).hidden = !live; }, 300);
function browse(step) {
  const n = game.history().length, at = Math.max(0, (view ?? n) + step);
  view = at >= n ? null : at; sel = null; draw();
}
for (const [id, step] of [['prev', -1], ['next', 1]]) {
  const old = $(id).onclick;
  $(id).onclick = () => playing && !pz ? browse(step) : old();
}
// achievement icons and streak colours
const ICONS = { 'Multiplayer Elo': 'M4 20l5-7 4 3 7-10M15 6h5v5', 'Multiplayer wins': 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20c0-7 12-7 12 0M17 8a3 3 0 0 1 0 6M22 20q0-4-4-5', 'Bot wins': 'M5 9h14v11H5zM12 9V4M9 14h1M14 14h1', 'Strongest bot beaten': 'M4 4l16 16M20 4L4 20', 'Puzzle chapters': 'M5 8h4a3 3 0 1 1 6 0h4v12H5z', 'App streak': 'M12 3q8 8 5 14-3 6-10 2-4-5 2-10 0 4 3 4-2-5 0-10z', 'Daily goal streak': 'M12 3a9 9 0 1 0 .1 0M8 12l3 3 5-6', 'Mistakes fixed': 'M14 6a5 5 0 0 0-6 6l-5 5 4 4 5-5a5 5 0 0 0 6-6l-3 3-3-3z', 'Openings learned': 'M12 6C9 4 5 4 3 5v14q5-2 9 1 4-3 9-1V5q-5-2-9 1v14', 'Gambits learned': 'M6 20h12M9 20l1-8a3 3 0 1 1 4 0l1 8M18 3v6M15 6h6', 'Traps learned': 'M3 18h18M4 18l3-9 3 7 2-10 2 10 3-7 3 9', 'Brilliant moves': 'M8 4v11M16 4v11M8 20h0M16 20h0', 'Crowns earned': 'M3 7l5 4 4-7 4 7 5-4-2 12H5z', 'Game reviews': 'M10 4a6 6 0 1 0 .1 0M15 15l6 6' };
function goalIcon(t) { return `<svg class="gi" viewBox="0 0 24 24"><path d="${ICONS[t] || ICONS['Crowns earned']}"/></svg>`; }
const FLAMES = [[0, '#ff8a3d'], [7, '#ff4d4d'], [14, '#ffd23f'], [21, '#5ee06a'], [28, '#38d6d6'], [90, '#4d8dff'], [180, '#a66bff'], [270, '#ff6bd0'], [365, '#ffffff']];
const bestStreak = () => { const b = Math.max(appStreak(), +localStorage.getItem('best') || 0); localStorage.setItem('best', b); return b; };
function flame() { return `<svg width="26" height="26" viewBox="0 0 24 24" fill="${localStorage.getItem('flame') || FLAMES[0][1]}"><path d="${ICONS['App streak']}"/></svg>`; }
showAwards = (render => () => {
  render();
  $('awards').insertAdjacentHTML('afterbegin', '<p>Streak colour</p><div id="flames">' + FLAMES.map(([d, c]) => `<button data-c="${c}" style="background:${c}" ${bestStreak() < d ? 'disabled' : ''}>${d ? d + 'd' : '●'}</button>`).join('') + '</div>');
  for (const b of $('flames').children) b.onclick = () => { localStorage.setItem('flame', b.dataset.c); showAwards(); };
})(showAwards);
// visual pickers for pieces and boards, plus custom sets
async function pickers() {
  for (const id of ['pieces', 'boardTheme', 'hand', 'fx']) {
    const select = $(id), grid = $(id + 'Grid');
    select.hidden = true; grid.innerHTML = '';
    for (const o of [...select.options]) {
      const b = document.createElement('button');
      b.title = o.text; b.className = o.value === select.value ? 'on' : '';
      b.onclick = () => { select.value = o.value; select.onchange(); pickers(); };
      grid.append(b);
      if (id === 'boardTheme') { const [l, d] = o.value.split(','); b.style.background = `conic-gradient(${d} 25%,${l} 0 50%,${d} 0 75%,${l} 0)`;
        const tx = o.value.split(',')[2];
        if (DESIGNS[tx]) b.style.backgroundImage = `${tile(DESIGNS[tx])}, ${b.style.backgroundImage}`;
        continue; }
      const k = o.value;
      if (id === 'hand') { b.innerHTML = k ? handArt(k) : '✕'; continue; }
      if (id === 'fx') { b.innerHTML = fxIcon(k); continue; }
      if (k === 'symbols') { b.textContent = '♞'; continue; }
      const xml = SETS[k] ? design(k) : JELLY[k] ? jelly(...JELLY[k]) : await sf.pieces(k);
      const node = new DOMParser().parseFromString(xml, 'image/svg+xml').getElementById('wn');
      if (!node) { b.textContent = o.text; continue; }
      node.removeAttribute('id');
      b.innerHTML = `<svg viewBox="0 0 40 40">${node.outerHTML.replaceAll('url(#gw)', JELLY[k]?.[0])}</svg>`;
    }
  }
}
$('gear').addEventListener('click', pickers);
$('saveSet').onclick = () => { localStorage.setItem('customSet', JSON.stringify(['cShape', 'cWf', 'cWe', 'cBf', 'cBe'].map(i => $(i).value))); localStorage.setItem('pieces', 'custom'); location.reload(); };
$('saveBoard').onclick = () => { const c = [$('cL').value, $('cD').value]; localStorage.setItem('customBoard', JSON.stringify(c)); localStorage.setItem('boardTheme', `${c},custom`); location.reload(); };

// ---- coach system ----
const COACHES = {
  Makoz: ['Encouraging', 'Brilliant, that’s it!', 'Nice, that works well.', 'Hang on, we can do better here.'],
  Nisute: ['Calm', 'Precisely right.', 'A sensible choice.', 'Let’s pause and look again.'],
  Tofix: ['Friendly', 'Yes! Perfect move.', 'Good one, I like it.', 'Hmm, hold on. There’s something better.'],
  Rita: ['Strict', 'Correct.', 'Acceptable.', 'No. Think before you move.'],
  Otto: ['Analytical', 'That matches the engine.', 'Within a small margin of best.', 'The evaluation dropped sharply.'],
  Vera: ['Energetic', 'Boom, top move!', 'Solid, keep the pressure on!', 'Whoa, wait, that gives them a chance!']
};
let coachGame = null;
const say = (text, state = 'Talking') => act(coachGame?.coach || coachName() || 'Makoz', state, state === 'Static' ? 0 : 4000, text);
async function analyse(fen) {
  const r = await sf.go(fen, { Threads: +$('threads').value, Hash: 256, UCI_LimitStrength: false, MultiPV: 4 }, 'depth 13');
  return { w: win(r.lines[0].cp), best: r.best, lines: r.lines.filter(Boolean) };
}
const asMove = (fen, uci) => new Chess(fen).move(parse(uci));
// moves within a few percent of the best; the practical one is the simplest to play
function choices(fen, a) {
  const good = a.lines.filter(l => a.w - win(l.cp) <= 0.04).map(l => asMove(fen, l.move));
  const easy = good.find(m => m.san.startsWith('O-O')) || good.find(m => m.captured) || good.find(m => 'nb'.includes(m.piece)) || good[0];
  return { good, easy };
}
function buttons(list) {
  $('coachButtons').innerHTML = '';
  for (const [label, run] of list) {
    const b = document.createElement('button');
    b.textContent = label; b.onclick = run; $('coachButtons').append(b);
  }
}
const basicButtons = () => buttons([['💡 Hint', hint], ['Show a strong move', reveal]]);
// short, plain sentences
function simple(m) {
  if (m.san.startsWith('O-O')) return 'It moves the king to safety and wakes up a rook.';
  const after = new Chess(m.after), out = [];
  if (m.captured) out.push(`It takes a ${NAMES[m.captured]}.`);
  if (m.san.includes('+')) out.push('It gives check.');
  const hit = attacked(m);
  if (hit.length) out.push(`It now attacks the ${NAMES[hit[0].type]} on ${hit[0].square}.`);
  if ('nb'.includes(m.piece) && /[18]/.test(m.from[1])) out.push('It brings a new piece into the game.');
  if (['d4', 'e4', 'd5', 'e5'].some(x => x === m.to || after.attackers(x, m.color).includes(m.to))) out.push('It helps control the middle of the board.');
  return out.slice(0, 2).join(' ') || 'A quiet move with no direct threat.';
}
function attacked(m) {
  const after = new Chess(m.after);
  return after.board().flat().filter(x => x && x.color !== m.color && !'kp'.includes(x.type) && after.attackers(x.square, m.color).includes(m.to));
}
// pieces of one colour that can be taken for free
function loose(chess, colour) {
  const enemy = colour === 'w' ? 'b' : 'w';
  return chess.board().flat().filter(x => x && x.color === colour && x.type !== 'k' && chess.isAttacked(x.square, enemy) && !chess.isAttacked(x.square, colour));
}
function paint(list, squares = []) {
  arrows.clear(); reds.clear();
  for (const [m, colour] of list) arrows.add(`${m.from}${m.to}:${colour}`);
  for (const x of squares) reds.add(x);
  mark();
}
async function coachCheck() {
  const session = coachGame, m = game.history({ verbose: true }).at(-1), t = token;
  if (!m || m.color !== $('side').value || session.accepted === m.after) return true;
  thinking = true; buttons([]); say('Let me look at that…');
  const a = await analyse(m.before), b = await analyse(m.after);
  if (t !== token || session !== coachGame) return false;
  const loss = Math.max(0, a.w - (1 - b.w)), [, great, fine, bad] = COACHES[session.coach];
  const uci = m.from + m.to + (m.promotion || ''), { good, easy } = choices(m.before, a);
  const others = good.filter(x => x.san !== m.san).map(x => x.san);
  const n = Math.ceil(game.history().length / 2);
  session.hint = 0;
  if (loss < 0.1) {
    const verdict = uci === a.best ? `⭐ ${great} ${m.san} is the best move.` : loss < 0.05 ? `✅ ${fine} ${m.san} is a good move.` : `🟡 ${m.san} is okay, but ${easy.san} was simpler.`;
    session.feedback = `${verdict}\n${simple(m)}` + (others.length ? `\nAlso fine: ${others.join(', ')}.` : '');
    if (loss >= 0.05) session.moments.push({ n, played: m.san, better: easy, loss });
    thinking = false; basicButtons();
    return true;
  }
  const reply = b.best ? asMove(m.after, b.best) : null;
  const moment = { n, played: m.san, better: easy, loss };
  session.moments.push(moment);
  const why = !reply ? 'Your position gets worse.' : reply.captured ? `They can play ${reply.san} and take your ${NAMES[reply.captured]}.` : `They can answer ${reply.san}. ${simple(reply)}`;
  paint(reply ? [[reply, 'red']] : [], reply ? [reply.to] : []);
  say(`❌ ${bad}\n${why}\n🔴 The red arrow shows the danger.\nDo you want to try again?`);
  buttons([['↶ Retry', () => { token++; moment.retried = true; game.undo(); thinking = false; view = null; paint([]); draw(); basicButtons(); say('Good. Find a safer move. Press Hint if you are stuck.'); }],
    ['Play on', () => { session.accepted = m.after; session.feedback = `You kept ${m.san}.`; thinking = false; paint([]); basicButtons(); bot(); }]]);
  return false;
}
// after the opponent moves: explain it and show it on the board
function afterReply() {
  const m = game.history({ verbose: true }).at(-1), me = $('side').value;
  if (!coachGame || !m || m.color === me || over()) return;
  const now = new Chess(game.fen()), danger = loose(now, me), chance = loose(now, m.color), hit = attacked(m);
  paint(hit.map(x => [{ from: m.to, to: x.square }, 'red']).concat([[m, 'blue']]), danger.map(x => x.square));
  const tip = danger.length ? `⚠ Your ${NAMES[danger[0].type]} on ${danger[0].square} can be taken (red square). Deal with that first.`
    : chance.length ? '👀 One of their pieces is not protected. Can you take it?'
    : game.history().length < 20 ? '💡 Bring out knights and bishops, then castle.' : '💡 Ask yourself what their last move wants to do.';
  say([coachGame.feedback, `They played ${m.san} (blue arrow). ${simple(m)}`, tip].filter(Boolean).join('\n\n'));
}
async function hint() {
  if (!coachGame || !canMove()) return;
  const fen = game.fen(), s = coachGame;
  if (s.fen !== fen) { say('Thinking…'); const a = await analyse(fen); if (game.fen() !== fen) return; s.fen = fen; s.m = choices(fen, a).easy; s.hint = 0; }
  const m = s.m, level = ++s.hint;
  const idea = m.captured ? 'You can take something.' : m.san.includes('+') ? 'You can give check.' : m.san.startsWith('O-O') ? 'Your king wants to be safer.' : 'nb'.includes(m.piece) && /[18]/.test(m.from[1]) ? 'A knight or bishop is still at home.' : 'One of your pieces or pawns can do a better job.';
  if (level === 1) return say(`💡 ${idea}\nPress Hint again for more help.`);
  if (level === 2) { paint([], [m.from]); return say(`💡 Look at your ${NAMES[m.piece]} on ${m.from} (red square).`); }
  paint([[m, 'green']]); say(`🟢 Play ${m.san} (green arrow).\n${simple(m)}`);
}
async function reveal() {
  if (!coachGame || !canMove()) return;
  const fen = game.fen(); say('Thinking…');
  const a = await analyse(fen);
  if (game.fen() !== fen) return;
  const { good, easy } = choices(fen, a);
  paint([[easy, 'green'], ...attacked(easy).map(x => [{ from: easy.to, to: x.square }, 'blue'])]);
  say(`🟢 I would play ${easy.san} (green arrow).\n${simple(easy)}` + (good.length > 1 ? `\nAlso fine: ${good.filter(x => x.san !== easy.san).map(x => x.san).join(', ')}.` : ''));
}
function coachSummary() {
  const s = coachGame, top = [...s.moments].sort((a, b) => b.loss - a.loss).slice(0, 4), fixed = s.moments.filter(x => x.retried).length;
  say(top.length ? 'Good game. Below are the moments to remember.' : 'Very clean game. I have nothing big to correct.');
  $('coachNotes').innerHTML = `<h3>Lesson summary</h3><p>${s.moments.length} moments to learn from, ${fixed} retried.</p>` +
    top.map(x => `<div class="moment"><b>Move ${x.n}: you played ${x.played}</b><br>Better: ${x.better.san}. ${simple(x.better)}</div>`).join('');
  const pgn = game.pgn(), black = $('side').value === 'b';
  buttons([['Full review', () => { localStorage.setItem('coach', s.coach); $('coachPick').value = s.coach; analyze(pgn, black); }]]);
}
let picked = localStorage.getItem('coach') || 'Makoz';
function showCoach() {
  $('coachList').innerHTML = Object.entries(COACHES).map(([n, [style]]) => `<button data-c="${n}" class="${n === picked ? 'on' : ''}"><img src="${face(n, 'Static')}" alt="">${n}<small>${style}</small></button>`).join('');
  for (const b of $('coachList').children) b.onclick = () => { picked = b.dataset.c; showCoach(); act(picked, 'Waving', 3000, `Hi, I’m ${picked}. Set my strength and press Start.`); };
  if (!coachGame) { buttons([]); act(picked, 'Waving', 3000, 'Pick a coach and let’s play a lesson.'); }
  else { act(coachGame.coach, 'Static'); if (!thinking) basicButtons(); }
}
$('coachElo').oninput = () => $('coachEloOut').value = $('coachElo').value;
$('coachStart').onclick = () => {
  persona = { name: picked }; $('elo').value = $('coachElo').value; $('side').value = $('coachSide').value === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : $('coachSide').value; $('tc').value = '0';
  $('play').click();
  coachGame = { coach: picked, moments: [] };
  $('coachNotes').innerHTML = ''; basicButtons(); say('Your lesson has started. I’ll comment after each of your moves.');
};
for (const n of ['Tofix', 'Rita', 'Otto', 'Vera']) $('coachPick').add(new Option(n, n));
$('coachPick').value = coachName();
// ---- opening trainer layout ----
function decorate() {
  if (!pz?.train) return;
  const moves_ = pz.train.san.split(' ');
  $('openingPanel').classList.add('training');
  $('opTitle').textContent = pz.train.name;
  $('opBar').max = moves_.length; $('opBar').value = pz.i;
  $('opChips').innerHTML = moves_.map((m, i) => `${i % 2 ? '' : `<b>${i / 2 + 1}.</b>`}<span class="${i < pz.i ? 'done' : i === pz.i ? 'now' : ''}">${i < pz.i || $('guided').checked ? m : '?'}</span>`).join('');
  const speech = $('opStep').innerText;
  act(coachName() || 'Makoz', 'Talking', 5000, speech);
}
lesson = (old => () => { old(); decorate(); })(lesson);
$('guided').onchange = lesson;
$('opBack').onclick = () => { pz = sel = null; arrows.clear(); draw(); $('openingPanel').classList.remove('training'); $('charBox').hidden = true; };

// ---- fixes ----
const resignNow = $('resign').onclick;
$('resign').onclick = () => { if (confirm('Resign this game?')) resignNow(); };
const sidePick = $('side').cloneNode(true);
sidePick.id = 'sidePick'; sidePick.add(new Option('Random', 'r')); $('side').after(sidePick); $('side').hidden = true;
// only real clicks use the picker, so rematch and coach games keep their own colour
$('play').addEventListener('click', e => { if (e.isTrusted) $('side').value = sidePick.value === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : sidePick.value; }, true);
$('coachSide').add(new Option('Random color', 'r'));
const TIPS = { user: 'Your chess.com username, used to load your games', pieces: 'How the pieces look', boardTheme: 'Board colors and texture', volume: 'Loudness of game sounds', threads: 'More threads analyze faster but use more of your computer', depth: 'Higher is more accurate and slower, for single game reviews', bulk: 'Search depth when analyzing many games at once', install: 'Downloads the chess engine if it is missing' };
for (const [id, tip] of Object.entries(TIPS)) ($(id).closest('label') || $(id)).title = tip;
// textured board backgrounds on the profile
showProfile = (render => () => {
  render();
  const banner = $('banner'), option = [...$('boardTheme').options].find(o => o.text + ' board' === me_.banner);
  banner.innerHTML = '';
  $('playTime').textContent = `⏱ ${Math.floor(playtime() / 3600)} h ${Math.floor(playtime() / 60) % 60} min played`;
  if (!option) return;
  const [light, dark, texture = ''] = option.value.split(',');
  const rules = [...document.styleSheets].flatMap(s => [...s.cssRules]);
  const rule = selector => rules.find(x => x.selectorText === selector)?.style;
  const image = (rule(`body[data-tx="${texture}"] .s`) || rule(`body.${texture} .s`))?.backgroundImage || '';
  banner.style.background = light;
  for (let i = 0; i < 48; i++) {
    const square = document.createElement('div');
    square.style.backgroundColor = (i + Math.floor(i / 12)) % 2 ? dark : light;
    square.style.backgroundImage = image;
    banner.append(square);
  }
  if (texture === 'stone') {
    const cracks = document.createElement('span');
    cracks.style.background = rule('body.stone .bwrap::after')?.background || '';
    banner.append(cracks);
  }
})(showProfile);

// name colour palette
for (const c of ['#ffffff', '#ff5e5e', '#ff9f43', '#ffd34d', '#81b64c', '#3fd0a8', '#4dc3ff', '#5b7cfa', '#c77dff', '#ff7ac6', '#c0c7d1', '#d8a928']) {
  const b = document.createElement('button');
  b.style.background = c; b.title = c;
  b.onclick = e => { e.preventDefault(); $('pColor').value = c; $('pColor').onchange(); };
  $('palette').append(b);
}
// app theme
const applyTheme = () => { document.body.dataset.theme = localStorage.getItem('appTheme') || ''; };
$('appTheme').value = localStorage.getItem('appTheme') || '';
$('appTheme').onchange = () => { localStorage.setItem('appTheme', $('appTheme').value); applyTheme(); };
applyTheme();
// notifications close after 3 seconds without interaction
let inboxTimer;
const idleInbox = () => { clearTimeout(inboxTimer); inboxTimer = setTimeout(() => $('inbox').hidden = true, 3000); };
for (const type of ['pointermove', 'pointerdown', 'wheel', 'scroll']) $('inbox').addEventListener(type, idleInbox, { passive: true });
$('bell').addEventListener('click', idleInbox);

// ---- designed boards ----
const tile = inner => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40' fill='none' stroke-width='1.6'>${inner}</svg>`)}")`;
const L = "stroke='#ffffff70'", D = "stroke='#00000045'";
const p = (d, ink = D, extra = '') => `<path d='${d}' ${ink} ${extra}/>`;
const dots = (list, fill) => list.map(([x, y, r]) => `<circle cx='${x}' cy='${y}' r='${r}' fill='${fill}'/>`).join('');
const DESIGNS = {
  slate: p('M0 12l14 3 8-6 18 4M6 40l8-12 12 3 8-9 6 2') + p('M0 14l14 3 8-6 18 4', L),
  denim: p('M0 10L10 0M0 30L30 0M10 40L40 10M30 40l10-10', L) + p('M0 0l40 40M20 0l20 20M0 20l20 20') + p('M3 3h34v34H3z', L, "stroke-dasharray='3 3'"),
  parchment: dots([[7, 9, 1], [29, 5, .7], [33, 28, 1.3], [12, 31, .8], [21, 19, .6]], '#6b4a1f66') + p('M2 2q18 4 36 0M2 38q18-4 36 0'),
  carbon: "<path d='M0 0h20v20H0zM20 20h20v20H20z' fill='#00000030'/>" + p('M0 5h20M0 10h20M0 15h20M25 0v20M30 0v20M35 0v20', L),
  lava: p('M0 26l9-4 6 8 11-3 4-10 10 3', "stroke='#ff7a00cc'", "stroke-width='2.5'") + p('M15 30l-3 10M30 17L26 0', "stroke='#ffb30099'"),
  waves: p('M0 12q10-8 20 0t20 0M0 26q10-8 20 0t20 0', L) + p('M0 16q10-8 20 0t20 0M0 30q10-8 20 0t20 0'),
  meadow: p('M6 34l2-8 2 8M10 34l4-6M28 16l2-8 2 8M32 16l3-5') + dots([[30, 31, 2], [9, 10, 2]], '#ffffffaa'),
  tiles: p('M2 38V2h36', L, "stroke-width='3'") + p('M2 38h36V2', D, "stroke-width='3'") + p('M20 9l11 11-11 11L9 20z', L),
  cyber: p('M0 10h12l6 6h10V40M40 8H26L20 2V0M8 40V30l6-6', "stroke='#3ff5ff99'") + dots([[28, 16, 2], [14, 24, 2], [12, 10, 2]], '#3ff5ff'),
  treasure: "<circle cx='20' cy='20' r='11' stroke='#fff8a0aa'/><circle cx='20' cy='20' r='7' stroke='#00000040'/>" + p('M4 4l4 4M36 4l-4 4M4 36l4-4M36 36l-4-4', L),
  olive: p('M6 34Q18 22 34 6') + p('M13 27q-9-1-8-8 8 0 8 8zM22 18q9 1 8 8-8 0-8-8zM26 14q-8-1-7-8 7 0 7 8z', D, "fill='#00000022'"),
  plum: p('M20 2l8 18-8 18-8-18zM2 20l18-8 18 8-18 8z', L), coral: p('M10 40V26l-6-8M10 30l7-7v-9M30 40V30l6-7M30 33l-6-7V16', L),
  teal: p('M0 10a10 10 0 0 0 20 0a10 10 0 0 0 20 0M-10 25a10 10 0 0 0 20 0a10 10 0 0 0 20 0a10 10 0 0 0 20 0M0 40a10 10 0 0 0 20 0a10 10 0 0 0 20 0', L),
  graphite: p('M0 8L8 0M0 20L20 0M0 32L32 0M8 40L40 8M20 40l20-20M32 40l8-8'),
  coffee: [[12, 12], [29, 27]].map(([x, y]) => `<ellipse cx='${x}' cy='${y}' rx='5' ry='7' fill='#3a1f0a55' transform='rotate(35 ${x} ${y})'/>` + p(`M${x - 3} ${y + 4}q1-5 6-8`, L)).join(''),
  rose: p('M20 20q6-2 4-8-10-2-10 8 2 12 14 8 10-8 2-20-16-8-24 8', L), navy: p('M12 6l2 6h6l-5 4 2 6-5-4-5 4 2-6-5-4h6zM30 26l1 4h4l-3 2 1 4-3-2-3 2 1-4-3-2h4z', L),
  mustard: p('M10 2h10l5 9-5 9H10l-5-9zM25 11h10l5 9-5 9H25l-5-9zM10 20h10l5 9-5 9H10l-5-9z'),
  moss: dots([[8, 9, 6], [15, 13, 4], [31, 29, 7], [23, 33, 4]], '#2f4a1f33'), sky: p('M5 16q0-7 8-6 4-8 11-1 9-1 8 7zM16 34q0-5 6-4 3-6 8-1 6 0 6 5z', L, "fill='#ffffff44'"),
  brick: p('M0 1h40M0 14h40M0 27h40M12 1v13M32 1v13M22 14v13M6 27v13M28 27v13') + p('M0 3h40M0 16h40M0 29h40', L),
  lavender: p('M20 40V10') + dots([[17, 12, 3], [23, 16, 3], [17, 20, 3], [23, 24, 3], [20, 7, 3]], '#5a3d9a55'),
  pine: p('M4 14l8-9 8 9 8-9 8 9M4 30l8-9 8 9 8-9 8 9'), peach: dots([[10, 10, 3], [30, 10, 3], [20, 20, 3], [10, 30, 3], [30, 30, 3]], '#ffffff77')
};
for (const o of $('boardTheme').options) {
  const [l, d, tx] = o.value.split(','), name = o.text.toLowerCase();
  if (DESIGNS[name] && !tx) o.value = `${l},${d},${name}`;
}
const boardStyle = document.head.appendChild(document.createElement('style'));
const light = 'linear-gradient(135deg,#ffffff38,#ffffff00 40%,#00000000 60%,#00000024)';
boardStyle.textContent = Object.entries(DESIGNS).map(([k, v]) => `body[data-tx="${k}"] .s{background-image:${tile(`<g opacity='.55'>${v}</g>`)},${light};background-size:100% 100%;box-shadow:none}body[data-tx="${k}"] .s.d{background-image:${tile(v)},${light}}`).join('') +
  '#board{outline:7px solid #00000070;outline-offset:0;margin:7px}.s.last,.s.sel{box-shadow:inset 0 0 0 100px #ffe94d77!important}.s.red{box-shadow:inset 0 0 0 100px #eb4034bb!important}.s.pre{box-shadow:inset 0 0 0 100px #e0453a99!important}';
// boards saved before they had designs
const savedBoard = localStorage.getItem('boardTheme'), upgraded = [...$('boardTheme').options].find(o => o.value.startsWith(savedBoard + ','));
if (upgraded) localStorage.setItem('boardTheme', upgraded.value);
// ---- drag hands ----
const HANDS = { light: ['Light skin', '#f6cfae'], tan: ['Tan skin', '#c98f66'], dark: ['Dark skin', '#8d5b3f'], white: ['White glove', '#f4f4f4'], black: ['Black glove', '#34323a'], red: ['Red glove', '#c0392b'], skeleton: ['Skeleton', '#e9e4d0'], zombie: ['Zombie', '#8fbf6a'], ghost: ['Ghost', '#cfe6ff'] };
for (const [k, [label]] of Object.entries(HANDS)) $('hand').add(new Option(label, k));
function handArt(k) {
  const fill = HANDS[k][1];
  let extra = '';
  if (['white', 'black', 'red'].includes(k)) extra = '<path d="M55 100l34-14 6 14-34 15z" fill="#ffffff55"/><path d="M58 60l8 20M66 56l8 20" fill="none"/>';
  if (k === 'skeleton') extra = '<path d="M30 30l8 8M42 52l12-6M46 66l14-7M50 80l16-8M62 62l12 30" fill="none" stroke-width="3"/>';
  if (k === 'zombie') extra = '<path d="M50 70l14-4M55 66l3 8M68 84l10-3" fill="none"/><circle cx="66" cy="62" r="4" fill="#5d7f45"/>';
  const arm = k === 'ghost' ? 'M38 68Q30 50 14 30q-4-9 6-9l26 22 4-24q6-10 12 0l2 20 12-6q11 0 7 9l-2 24q12 20 20 70l-14-9-8 12-10-12-10 9q0-35-19-68z'
    : 'M38 68Q30 50 14 30q-4-9 6-9l26 22 2-26q6-9 12 0l1 24 8-15q11-5 11 6l-4 21q12-2 10 9l-8 20 22 68H60L52 90q-8-6-14-22z';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 110 145" stroke="#4a3426" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" opacity="${k === 'ghost' ? .75 : 1}"><path d="${arm}" fill="${fill}"/>${extra}</svg>`;
}
function handImage() {
  const k = localStorage.getItem('hand');
  if (!HANDS[k]) return null;
  const img = new Image(); img.className = 'hand'; img.src = 'data:image/svg+xml,' + encodeURIComponent(handArt(k));
  return img;
}
// ---- move effects ----
function effect(square) {
  const kind = localStorage.getItem('fx');
  if (!kind) return;
  setTimeout(() => {
    const cell = $('board').querySelector(`[data-sq=${square}]`);
    if (!cell) return;
    const layer = cell.appendChild(document.createElement('span'));
    layer.className = 'fx';
    const frames = kind === 'ripple' ? [{ boxShadow: '0 0 0 0 #fff' }, { boxShadow: '0 0 0 30px #fff0' }]
      : kind === 'glow' ? [{ boxShadow: 'inset 0 0 30px 14px #ffd54a' }, { boxShadow: 'inset 0 0 0 0 #ffd54a00' }]
      : [{ transform: 'scale(.3)', border: '6px dashed #ff7a30', opacity: 1 }, { transform: 'scale(1.8) rotate(90deg)', border: '2px dashed #ffd54a', opacity: 0 }];
    layer.animate(frames, { duration: 550, easing: 'ease-out' }).onfinish = () => layer.remove();
  }, 30);
}
for (const id of ['hand', 'fx']) {
  $(id).value = localStorage.getItem(id) || '';
  $(id).onchange = () => localStorage.setItem(id, $(id).value);
}
// ---- settings tabs ----
const dialog = $('settings'), tabBar = document.createElement('div');
tabBar.className = 'tabs';
let page;
for (const node of [...dialog.children]) {
  if (node.tagName === 'H3') {
    page = document.createElement('div'); page.className = 'page';
    const own = page, button = document.createElement('button');
    button.textContent = node.textContent;
    button.onclick = () => { for (const x of dialog.querySelectorAll('.page')) x.hidden = x !== own; for (const x of tabBar.children) x.classList.toggle('on', x === button); };
    tabBar.append(button); node.replaceWith(page);
  } else if (page && node.tagName !== 'FORM') page.append(node);
}
dialog.querySelector('h2').after(tabBar);
tabBar.firstChild.click();
// ---- equipped cosmetics on the profile ----
showProfile = (render => () => {
  render();
  const text = id => $(id).selectedOptions[0]?.text || 'Off';
  const [l, d, tx] = ($('boardTheme').value || '#e9edcc,#739552').split(',');
  const set = $('pieces').value;
  const art = SETS[set] ? design(set) : '';
  const knight = art && new DOMParser().parseFromString(art, 'image/svg+xml').getElementById('wn')?.outerHTML.replace(/ id="wn"/, '');
  const items = [['Pieces', text('pieces'), knight ? `<i><svg viewBox="0 0 40 40">${knight}</svg></i>` : '<i>♞</i>'],
    ['Board', text('boardTheme'), `<i style='background:conic-gradient(${d} 25%,${l} 0 50%,${d} 0 75%,${l} 0)'></i>`],
    ['Theme', text('appTheme'), '<i>🎨</i>'], ['Hand', text('hand'), HANDS[$('hand').value] ? `<i>${handArt($('hand').value)}</i>` : '<i>✋</i>'], ['Effect', text('fx'), '<i>✨</i>']];
  $('equipped').innerHTML = items.map(([kind, name, pic]) => `<div>${pic}<b>${name}</b><br>${kind}</div>`).join('');
})(showProfile);

function fxIcon(k) {
  const art = { '': '<path d="M12 12l16 16M28 12L12 28" stroke="#aaa"/>', ripple: '<circle cx="20" cy="20" r="6"/><circle cx="20" cy="20" r="12" opacity=".6"/><circle cx="20" cy="20" r="18" opacity=".3"/>', glow: '<circle cx="20" cy="20" r="11" fill="#ffd54a" stroke="none"/><circle cx="20" cy="20" r="17" stroke="#ffd54a" opacity=".5"/>', burst: '<path d="M20 3v9M20 28v9M3 20h9M28 20h9M8 8l7 7M25 25l7 7M32 8l-7 7M15 25l-7 7" stroke="#ff7a30"/>' };
  return `<svg viewBox="0 0 40 40" width="40" height="40" fill="none" stroke="#fff" stroke-width="2.5">${art[k]}</svg>`;
}
// ---- deeper statistics ----
let source = 'chesscom';
function gamesFor(src) {
  if (src === 'bots') return history.map(g => {
    const result = g.pgn.match(/\[Result "(.*?)"/)?.[1];
    if (!result || result === '*') return null;
    const rival = g.pgn.match(new RegExp(`\\[${g.color === 'w' ? 'Black' : 'White'} "(.*?)"`))?.[1] || 'Bot';
    return { time: g.id, rival, type: 'bot', res: result === '1/2-1/2' ? 'd' : result === (g.color === 'w' ? '1-0' : '0-1') ? 'w' : 'l' };
  }).filter(Boolean).reverse();
  return (all || []).map(g => {
    const mine = side(g), theirs = mine === 'white' ? 'black' : 'white';
    return { time: g.end_time * 1000, rival: g[theirs].username, type: g.time_class, rating: g.rated ? g[mine].rating : null, res: g[mine].result === 'win' ? 'w' : g[theirs].result === 'win' ? 'l' : 'd' };
  }).sort((a, b) => a.time - b.time);
}
function bar(list) {
  const pct = k => list.length ? list.filter(x => x.res === k).length / list.length * 100 : 0;
  return `<div class="wdl"><span style="width:${pct('w')}%;background:#81b64c"></span><span style="width:${pct('d')}%;background:#8a8f98"></span><span style="width:${pct('l')}%;background:#ca3431"></span></div><small>${Math.round(pct('w'))}% won · ${Math.round(pct('d'))}% drawn · ${Math.round(pct('l'))}% lost · ${list.length} games</small>`;
}
function graph(list) {
  const r = list.map(x => x.rating).filter(Boolean);
  if (r.length < 2) return '';
  const min = Math.min(...r), max = Math.max(...r), span = max - min || 1;
  return `<small>Rating ${r.at(-1)} (low ${min}, high ${max})</small><svg class="elo" viewBox="0 0 300 70" preserveAspectRatio="none"><polyline points="${r.map((v, i) => `${i / (r.length - 1) * 300},${65 - (v - min) / span * 60}`).join(' ')}"/></svg>`;
}
function showDeep() {
  const list = gamesFor(source);
  let run = 0, best = 0;
  for (const g of list) { run = g.res === 'w' ? run + 1 : 0; best = Math.max(best, run); }
  const rivals = {};
  for (const g of list) (rivals[g.rival] ||= []).push(g);
  const [rival, games] = Object.entries(rivals).sort((a, b) => b[1].length - a[1].length)[0] || [];
  const count = k => games.filter(x => x.res === k).length;
  const types = [...new Set(list.map(x => x.type))];
  $('deep').innerHTML = `<div class="subtabs"><button data-s="chesscom" class="${source === 'chesscom' ? 'on' : ''}">Chess.com</button><button data-s="bots" class="${source === 'bots' ? 'on' : ''}">Bots</button></div>` +
    (list.length ? `<div class="tiles"><div>Current win streak<b>${run}</b></div><div>Longest win streak<b>${best}</b></div></div><div class="moment">Biggest rival: <b></b><br>${count('w')} won, ${count('l')} lost, ${count('d')} drawn</div>` +
      types.map(t => { const own = list.filter(x => x.type === t); return `<h3>${t === 'bot' ? 'Against bots' : t}</h3>${bar(own)}${graph(own)}`; }).join('') : '<p>No games here yet.</p>') +
    '<h3>Your moves in analyzed games</h3><table>' + Object.keys(TYPES).map(t => `<tr><td>${badge(t)}${t}</td><td>${tally.moves?.[t] || 0}</td></tr>`).join('') + '</table>';
  if (rival) $('deep').querySelector('.moment b').textContent = rival;
  for (const b of $('deep').querySelectorAll('[data-s]')) b.onclick = () => { source = b.dataset.s; showDeep(); };
}
showWeak = (old => () => { old(); showDeep(); })(showWeak);
showStats = (old => () => { old(); showDeep(); })(showStats);

// ---- live multiplayer ----
let online = null, pollTimer, busy = false;
const mp = (action, match_id = null, arg = {}) => window.dz.call('/rest/v1/rpc/mp', { method: 'POST', body: { action, match_id, arg } });
const note = text => { $('mpStatus').textContent = text; };
const guard = fn => async () => { try { await fn(); } catch (e) { note(e.message); } };
const stored_ = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } };
function enterMatch(id) {
  online = { id, moves: 0, over: false };
  coachGame = null; persona = { name: 'Online' }; token++; game = new Chess(); playing = true; thinking = false; premove = sel = null; flagged = false; view = null; rated = []; clock = null;
  $('mpGame').hidden = false; $('mpResult').innerHTML = ''; draw(); poll();
}
async function poll() {
  clearTimeout(pollTimer);
  const match = online;
  if (!match) return;
  try {
    const m = await mp('state', match.id);
    if (match !== online) return;
    $('mpCancel').hidden = m.status !== 'waiting'; $('mpResign').hidden = $('mpDraw').hidden = $('mpQuick').hidden = m.status !== 'active';
    if (m.status === 'waiting') note('Waiting for an opponent…');
    else apply(m);
  } catch (e) { note(e.message); }
  clearTimeout(pollTimer);
  if (match === online && !match.over) pollTimer = setTimeout(poll, 1000);
}
function apply(m) {
  if (!m.me) return;
  if (!online.color) {
    online.color = m.me; $('side').value = m.me; flipped = m.me === 'b';
    game.setHeader('White', m.white_name); game.setHeader('Black', m.black_name); sound('Nf3'); draw();
  }
  // apply moves the server has that this board does not
  while (game.history().length < m.moves.length) {
    makeMove(parse(m.moves[game.history().length]));
    const next = premove && game.moves({ verbose: true }).find(x => x.from === premove.from && x.to === premove.to);
    premove = null;
    draw();
    if (next && game.turn() === online.color) { makeMove({ from: next.from, to: next.to, promotion: next.promotion && 'q' }); draw(); sendMove(); break; }
  }
  if (m.status === 'active' && game.history().length > m.moves.length) sendMove();
  const [base, inc] = m.tc.split('+').map(Number), toMove = m.moves.length % 2 ? 'b' : 'w';
  clock = { w: m.white_ms / 1000, b: m.black_ms / 1000, inc };
  if (m.status === 'active') clock[toMove] = Math.max(0.05, clock[toMove] - m.used / 1000);
  showClocks();
  note(m.status === 'done' ? '' : `${base <= 300 ? 'Blitz' : 'Rapid'} · ${m.ranked ? 'ranked' : 'unranked'} · ${game.turn() === online.color ? 'your turn' : 'their turn'}${m.draw_by ? ' · draw offered' : ''}`);
  $('mpChat').textContent = m.chat.slice(-5).map(c => `${c.by === 'w' ? m.white_name : m.black_name}: ${c.text}`).join('\n');
  if (m.status === 'done' && !online.over) finishMatch(m);
}
async function sendMove() {
  const history_ = game.history({ verbose: true }), last_ = history_.at(-1);
  if (!online || !last_ || last_.color !== online.color || busy) return;
  busy = true;
  const result = game.isCheckmate() ? (last_.color === 'w' ? '1-0' : '0-1') : game.isDraw() ? '1/2-1/2' : null;
  try { await mp('move', online.id, { move: last_.from + last_.to + (last_.promotion || ''), ply: history_.length - 1, result }); poll(); }
  catch (e) { note(e.message); }
  busy = false;
}
bot = (old => async () => online ? sendMove() : old())(bot);
function finishMatch(m) {
  online.over = true; flagged = true; premove = null; game.setHeader('Result', m.result);
  const win = m.result === (m.me === 'w' ? '1-0' : '0-1'), draw_ = m.result === '1/2-1/2', delta = m.me === 'w' ? m.white_delta : m.black_delta;
  sound(draw_ ? 'draw' : win ? 'win' : 'loss');
  const title = `${draw_ ? 'Draw' : win ? 'You won' : 'You lost'} by ${m.reason === 'board' ? (draw_ ? 'the rules' : 'checkmate') : m.reason}${m.ranked ? ` (${delta >= 0 ? '+' : ''}${delta} Elo)` : ''}`;
  const pgn = game.pgn(), list = stored_('matches', []), color = m.me, opponent = m.opponent, tc = m.tc, ranked = m.ranked;
  if (!list.some(x => x.id === m.id)) {
    list.unshift({ id: m.id, pgn, color, rival: color === 'w' ? m.black_name : m.white_name, res: draw_ ? 'Draw' : win ? 'Win' : 'Loss', delta, tc, time: Date.now() });
    localStorage.setItem('matches', JSON.stringify(list.slice(0, 200)));
    const s = stored_('mp', { elo: 100, wins: 0 });
    localStorage.setItem('mp', JSON.stringify({ elo: Math.max(s.elo + delta, 100), wins: s.wins + (win ? 1 : 0) }));
  }
  $('mpResult').innerHTML = '<div class="moment"><b></b><br><button id="mpReview">Review game</button> <button id="mpRematch">Rematch</button></div>';
  $('mpResult').querySelector('b').textContent = title;
  $('mpReview').onclick = () => { online = null; tab('play'); analyze(pgn, color === 'b'); };
  $('mpRematch').onclick = guard(async () => enterMatch((await mp('find', null, { tc, ranked, opponent, color: color === 'w' ? 'b' : 'w' })).id));
  showClocks(); showMatches(); lobby();
}
async function lobby() {
  if (!window.dz?.me()?.approved) return note('Log in with an approved account to play online.');
  try {
    const l = await mp('lobby');
    $('mpCount').textContent = `${l.waiting} waiting in queue · ${l.playing} playing now`;
    if (l.mine && (!online || online.over) && $('mpResult').innerHTML === '') enterMatch(l.mine);
    $('mpInvites').innerHTML = '';
    for (const v of l.invites) {
      const b = $('mpInvites').appendChild(document.createElement('button'));
      b.textContent = `Accept ${v.from}'s ${v.tc} ${v.ranked ? 'ranked' : 'unranked'} game`;
      b.onclick = guard(async () => { await mp('join', v.id); enterMatch(v.id); });
    }
    const friends = await window.dz.friends(), kept = $('mpFriend').value;
    $('mpFriend').innerHTML = '<option value="">Random opponent (ranked)</option>';
    for (const f of friends) $('mpFriend').add(new Option('Friend: ' + f.username, f.id));
    $('mpFriend').value = kept;
  } catch (e) { note(e.message); }
}
async function board_() {
  const cat = $('mpCat').value;
  if (cat === 'bots' || cat === 'chesscom') return cardBoard(await window.dz.cards(), cat);
  const rows = await window.dz.call('/rest/v1/rpc/leaderboard', { method: 'POST', body: { cat: $('mpCat').value } });
  $('mpBoard').innerHTML = '<tr><td>Player</td><td>Elo</td><td>Games</td><td>Win %</td><td>Color</td></tr>';
  for (const r of rows) { const tr = $('mpBoard').insertRow(); for (const v of [r.username, r.elo, r.played, r.winrate, r.color]) tr.insertCell().textContent = v; }
}
$('mpStart').onclick = guard(async () => {
  if (online && !online.over) return note('Finish or cancel your current game first.');
  enterMatch((await mp('find', null, { tc: $('mpTc').value, opponent: $('mpFriend').value || null, ranked: $('mpRanked').checked, color: $('mpColor').value })).id);
});
$('mpCancel').onclick = guard(async () => { await mp('cancel', online.id); online = null; playing = false; $('mpGame').hidden = true; note('Search cancelled.'); draw(); });
$('mpResign').onclick = guard(async () => { if (online && confirm('Resign this game?')) { await mp('resign', online.id); poll(); } });
$('mpDraw').onclick = guard(async () => { if (online) { await mp('draw', online.id); poll(); } });
function setQuick(list) {
  $('mpQuick').innerHTML = '';
  for (const text of list) {
  const b = $('mpQuick').appendChild(document.createElement('button'));
  b.textContent = text; b.onclick = guard(async () => { if (online) { await mp('say', online.id, { text }); poll(); } });
  }
}
setQuick(['👍', '😂', '😮', '😢', 'Good luck!', 'Nice move', 'Oops', 'Good game']);
window.addEventListener('quick', e => setQuick(e.detail));
window.addEventListener('news', e => notify('📢 ' + e.detail));
$('mpCat').onchange = () => board_().catch(e => note(e.message));
$('tab-online').addEventListener('click', () => { lobby(); if (window.dz?.me()?.approved) board_().catch(e => note(e.message)); });
setInterval(() => { if (!$('onlinePanel').hidden) lobby(); }, 4000);
function showMatches() {
  const box = $('multi'), list = stored_('matches', []);
  box.innerHTML = list.length ? '' : 'No online games yet.'; box.dataset.day = '';
  for (const g of list) { group(box, g.time); row(box, g.res[0], g.res, `${g.res} vs ${g.rival}`, `${g.tc} · ${g.delta >= 0 ? '+' : ''}${g.delta} Elo`, () => analyze(g.pgn, g.color === 'b')); }
}
showMatches();

function cardBoard(people, cat) {
  const bots = cat === 'bots';
  const rows = bots ? people.map(p => [p.username, p.card.bot?.elo ?? 100, p.card.bot?.played ?? 0, p.card.bot?.winrate ?? 0, p.card.bot?.color ?? '-'])
    : people.filter(p => p.card.chess).map(p => [p.username, p.card.chess.rapid ?? '-', p.card.chess.blitz ?? '-', p.card.chess.bullet ?? '-']);
  rows.sort((a, b) => (+b[1] || 0) - (+a[1] || 0));
  $('mpBoard').innerHTML = '';
  for (const r of [bots ? ['Player', 'Elo', 'Games', 'Win %', 'Color'] : ['Player', 'Rapid', 'Blitz', 'Bullet'], ...rows]) {
    const tr = $('mpBoard').insertRow(); for (const v of r) tr.insertCell().textContent = v;
  }
}

window.addEventListener('banner', e => {
  const { name, css } = e.detail;
  if (!BANNERS[name]) { BANNERS[name] = css; $('pBanner').add(new Option(name, name)); if (me_.banner === name) showProfile(); }
});

// ---- profile badges and showcase ----
const METALS = ['#b87333', '#b9c3cc', '#e0b020'];
function badges() {
  const list = goals().map(([title, have, tiers]) => {
    const got = tiers.filter(t => have >= t).length;
    if (!got) return null;
    const metal = METALS[Math.min(2, Math.floor((got - 1) / tiers.length * 3))];
    return { id: title, name: `${title} ${got}/${tiers.length}`, art: `<svg viewBox="0 0 40 44"><path d="M20 2l17 6v14q-3 14-17 20Q6 36 3 22V8z" fill="${metal}" stroke="#4a3426" stroke-width="2"/><path transform="translate(8 9)" d="${ICONS[title] || ICONS['Crowns earned']}" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>` };
  }).filter(Boolean);
  STAGES.forEach(([name, colour], i) => {
    if (prog.level > (i + 1) * 20) list.push({ id: 'chapter:' + i, name: `${name} chapter`, art: `<svg viewBox="0 0 40 44"><path d="M20 2l17 10v20L20 42 3 32V12z" fill="${colour}" stroke="#4a3426" stroke-width="2"/><text x="20" y="29" text-anchor="middle" font-size="18" font-weight="800" fill="#fff">${i + 1}</text></svg>` });
  });
  return list;
}
showProfile = (render => () => {
  render();
  const all_ = badges(), pinned = stored_('showcase', []).filter(id => all_.some(b => b.id === id));
  const tile_ = b => `<div class="badge${pinned.includes(b.id) ? ' on' : ''}" data-id="${b.id}" title="${b.name}">${b.art}<small>${b.name}</small></div>`;
  $('showcase').innerHTML = pinned.map(id => tile_(all_.find(b => b.id === id))).join('');
  $('badges').innerHTML = all_.length ? all_.map(tile_).join('') : '<p>Unlock achievements to earn badges.</p>';
  for (const node of $('badges').querySelectorAll('.badge')) node.onclick = () => {
    const id = node.dataset.id;
    const next_ = pinned.includes(id) ? pinned.filter(x => x !== id) : [...pinned, id].slice(-3);
    localStorage.setItem('showcase', JSON.stringify(next_)); showProfile();
  };
})(showProfile);

// ---- character creator ----
// looks are only ever picked from these lists, so another player's data cannot inject markup
const CC = {
  skin: { Fair: '#f6d3b8', Peach: '#f0c2a0', Tan: '#d9a178', Brown: '#a86f4c', Dark: '#6f4430' },
  hair: { Short: 'M31 43Q27 17 50 17t19 26Q66 29 50 28T31 43z', Sweep: 'M31 43Q27 17 50 17t19 26L65 33Q50 24 34 37z', Fringe: 'M31 43Q27 17 50 17t19 26L68 34Q50 39 32 34z', Spikes: 'M31 43L28 26l9 2 2-15 9 8 8-11 4 11 12-3-3 10 4 3-4 14Q66 29 50 29T31 43z', Curls: 'M31 42q-7-6 0-11-3-10 8-10 3-10 11-5 8-5 11 5 11 0 8 10 7 5 0 11-6-13-19-12t-19 12z', Long: 'M31 43Q27 17 50 17t19 26Q66 29 50 28T31 43z', Bun: 'M31 43Q27 17 50 17t19 26Q66 29 50 28T31 43z', Bald: '' },
  hairColour: { Black: '#1d1a1a', Brown: '#5a3a22', Blond: '#d9b25c', Ginger: '#c0662b', Grey: '#9a9a9a', Blue: '#2f6fb0', Pink: '#c2517f' },
  eyes: { Brown: '#5a3a22', Blue: '#2f6fb0', Green: '#3f8a4c', Grey: '#66707a', Black: '#1d1a1a' },
  face: { Smile: '<path d="M42 59q8 7 16 0" fill="none"/>', Neutral: '<path d="M43 61h14" fill="none"/>', Grin: '<path d="M41 58q9 12 18 0z" fill="#fff"/>', Smirk: '<path d="M43 62q9 2 15-5" fill="none"/>', Surprised: '<circle cx="50" cy="61" r="4" fill="#7a2f33"/>' },
  beard: { None: '', Stubble: '<path d="M36 54q14 8 28 0-3 14-14 16-11-2-14-16z" opacity=".35"/>', Beard: '<path d="M34 50q4 12 16 6 12 6 16-6 0 20-16 22-16-2-16-22z"/>', Moustache: '<path d="M50 56q-6-4-13 3 7 4 13 0 6 4 13 0-7-7-13-3z"/>', Goatee: '<path d="M44 65q6 3 12 0l-3 8h-6z"/>' },
  clothes: { Hoodie: '<path d="M36 68q3 14 14 14t14-14q-4-3-8-2-1 9-6 10-5-1-6-10-4-1-8 2z" fill="#fff5"/><path d="M45 80l-2 16M55 80l2 14" fill="none"/>', 'T-shirt': '<path d="M41 68q9 10 18 0" fill="none" stroke-width="4"/>', Shirt: '<path d="M40 68l10 11 10-11 4 5-7 9-7-3-7 3-7-9z" fill="#fff"/><path d="M47 80h6l3 16-6 5-6-5z" fill="#c0392b"/>', Jacket: '<path d="M38 68l12 32 12-32-12 6z" fill="#fff"/>', Stripes: '<path d="M20 84q30 6 60 0M16 93q34 7 68 0" fill="none" stroke="#fff" stroke-width="4"/>',
    champion: '<path d="M32 70l18 30 18-30" fill="none" stroke="#f5c542" stroke-width="6"/><circle cx="50" cy="90" r="6" fill="#f5c542"/>', royal: '<path d="M26 72q24 20 48 0l6 28H20z" fill="#8c1c2b"/><path d="M30 74q20 16 40 0" fill="none" stroke="#fff" stroke-width="6" stroke-dasharray="4 2"/>', armor: '<path d="M22 100q4-24 16-30l12 8 12-8q12 6 16 30z" fill="#aab4bf"/><path d="M50 78v22M34 84q16 8 32 0" fill="none"/>' },
  colour: { Green: '#4f8a3c', Blue: '#3466a8', Red: '#a83c34', Purple: '#6b4a9a', Yellow: '#e0b23c', Black: '#2e2c33', White: '#e8e4da' },
  accessory: { None: '', Glasses: '<g fill="none" stroke="#2a2326" stroke-width="2.2"><rect x="35" y="38" width="13" height="10" rx="3"/><rect x="52" y="38" width="13" height="10" rx="3"/><path d="M48 42h4"/></g>', Earring: '<circle cx="30" cy="51" r="2.5" fill="#f5c542"/>', crown: '<path d="M33 24l-3-17 11 8 9-13 9 13 11-8-3 17z" fill="#f5c542"/>', tophat: '<path d="M36 24V3h28v21h10v5H26v-5z" fill="#222"/>', headphones: '<path d="M28 44Q26 14 50 14t22 30" fill="none" stroke="#333" stroke-width="5"/><rect x="24" y="39" width="9" height="15" rx="4" fill="#333"/><rect x="67" y="39" width="9" height="15" rx="4" fill="#333"/>' }
};
const LABEL = { champion: 'Champion jacket (10 bot wins)', crown: 'Crown (puzzle level 41)', royal: 'Royal robe', armor: 'Knight armour', tophat: 'Top hat', headphones: 'Headphones' };
const EARNED = { champion: () => history.filter(g => g.pgn.includes(`[Result "${g.color === 'w' ? '1-0' : '0-1'}"]`)).length >= 10, crown: () => prog.level > 40 };
const SHOP_ONLY = ['royal', 'armor', 'tophat', 'headphones'];
function drawCharacter(look = {}, state = 'Static') {
  const get = k => Object.hasOwn(CC[k], look[k]) ? CC[k][look[k]] : Object.values(CC[k])[0];
  const skin = get('skin'), hair = get('hairColour'), top = get('colour'), style = Object.hasOwn(CC.hair, look.hair) ? look.hair : 'Short';
  const behind = style === 'Long' ? '<path d="M28 40Q26 17 50 17t22 23l5 32q-11 8-15-6H38q-4 14-15 6z"/>' : style === 'Bun' ? '<circle cx="50" cy="15" r="9"/>' : '';
  const mouth = state === 'Static' ? get('face') : '<ellipse cx="50" cy="61" rx="7" ry="3" fill="#7a2f33"><animate attributeName="ry" values="1.5;5;2;4;1.5" dur=".6s" repeatCount="indefinite"/></ellipse>';
  const wave = state === 'Waving' ? `<g fill="${skin}"><path d="M14 76L9 58q0-3 3-2l4 9-1-17q2-3 4 0l2 16 2-18q3-2 4 1l-1 18 5-11q3-1 3 2l-4 17q-6 9-17 3z"/><animateTransform attributeName="transform" type="rotate" values="-12 20 82;12 20 82;-12 20 82" dur=".8s" repeatCount="indefinite"/></g>` : '';
  return 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" stroke="#4a3426" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"><clipPath id="c"><circle cx="50" cy="50" r="49"/></clipPath><g clip-path="url(#c)"><rect width="100" height="100" fill="#9fb0bb" stroke="none"/><g fill="${hair}">${behind}</g><path d="M13 100Q16 74 36 68h28q20 6 23 32z" fill="${top}"/><path d="M43 56h14v14q-7 7-14 0z" fill="${skin}"/>${get('clothes')}<ellipse cx="31" cy="44" rx="4" ry="6" fill="${skin}"/><ellipse cx="69" cy="44" rx="4" ry="6" fill="${skin}"/><path d="M32 34q1-14 18-14t18 14v14q-2 18-18 21-16-3-18-21z" fill="${skin}"/><circle cx="42" cy="43" r="2.4" fill="${get('eyes')}"/><circle cx="58" cy="43" r="2.4" fill="${get('eyes')}"/><path d="M37 37q5-3 10 0M53 37q5-3 10 0" fill="none" stroke-width="2.4"/><path d="M50 45q-1 6-3 8q3 3 6 0" fill="none"/>${mouth}<g fill="${hair}">${get('beard')}<path d="${CC.hair[style]}"/></g>${get('accessory')}${wave}</g></svg>`);
}
const myLook = stored_('character', {});
const SELECTS = { clothes: 'ccClothes', accessory: 'ccAccessory' };
function showCreator() {
  $('ccImage').src = drawCharacter(myLook);
  $('ccName').value = myLook.name || '';
  for (const select of $('ccOptions').querySelectorAll('select')) {
    const k = select.dataset.k;
    for (const o of select.options) if (EARNED[o.value]) o.disabled = !EARNED[o.value]();
    if (myLook[k]) select.value = myLook[k];
  }
}
for (const k of Object.keys(CC)) {
  const label = $('ccOptions').appendChild(document.createElement('label'));
  label.textContent = { hairColour: 'Hair colour', face: 'Expression', colour: 'Clothes colour' }[k] || k[0].toUpperCase() + k.slice(1);
  const select = label.appendChild(document.createElement('select'));
  select.dataset.k = k; if (SELECTS[k]) select.id = SELECTS[k];
  // shop items appear here once the shop unlocks them
  for (const v of Object.keys(CC[k])) if (!SHOP_ONLY.includes(v)) select.add(new Option(LABEL[v] || v, v));
  select.onchange = () => { myLook[k] = select.value; localStorage.setItem('character', JSON.stringify(myLook)); showCreator(); };
}
$('ccName').onchange = () => { myLook.name = $('ccName').value.trim(); localStorage.setItem('character', JSON.stringify(myLook)); };
$('ccUse').onclick = () => { me_.pic = drawCharacter(myLook); saveProfile(); $('ccMsg').textContent = 'Set as your profile picture.'; };
async function request(kind) {
  const name = $('ccName').value.trim();
  try {
    if (!/^[A-Za-z0-9 ]{2,16}$/.test(name)) throw new Error('Give it a name of 2 to 16 letters or numbers.');
    if (!window.dz?.me()?.approved) throw new Error('Log in to send requests.');
    await window.dz.call('/rest/v1/characters', { method: 'POST', body: { name, look: myLook, kind, elo: kind === 'bot' ? Math.min(2000, Math.max(100, +$('ccElo').value || 800)) : null } });
    $('ccMsg').textContent = 'Sent to the admin.';
  } catch (e) { $('ccMsg').textContent = e.message; }
}
$('ccBot').onclick = () => request('bot');
$('ccAvatar').onclick = () => request('avatar');
// approved characters join the bot list and the profile pictures for everyone
const community = {};
face = (old => (name, state) => community[name] ? drawCharacter(community[name], state) : old(name, state))(face);
async function loadCharacters() {
  if (!window.dz?.me()?.approved) return;
  const rows = await window.dz.call('/rest/v1/characters?select=*&order=id');
  BOTS.Community = [];
  for (const c of rows.filter(x => x.approved)) {
    if (c.kind === 'bot' && (!POOL[c.name] || community[c.name])) {
      community[c.name] = c.look; POOL[c.name] = [c.name, c.elo, '', 'friendly']; BOTS.Community.push(POOL[c.name]);
    } else if (c.kind === 'avatar' && !document.querySelector(`#pics [data-id="${c.id}"]`)) {
      const img = new Image(); img.src = drawCharacter(c.look); img.dataset.id = c.id; img.title = c.name;
      img.onclick = () => { me_.pic = img.src; saveProfile(); };
      $('pics').append(img);
    }
  }
  drawBots();
  const box = $('adminChars'); box.innerHTML = '';
  if (!window.dz.me().is_admin) return;
  box.innerHTML = '<h3>Character requests</h3>';
  for (const c of rows) {
    const row_ = box.appendChild(document.createElement('div')); row_.className = 'person';
    const img = row_.appendChild(new Image(44, 44)); img.src = drawCharacter(c.look);
    row_.appendChild(document.createElement('span')).textContent = `${c.name} · ${c.kind}${c.elo ? ' ' + c.elo : ''}${c.approved ? ' (live)' : ''}`;
    const button = (text, options) => { const b = row_.appendChild(document.createElement('button')); b.textContent = text; b.onclick = async () => { await window.dz.call(`/rest/v1/characters?id=eq.${c.id}`, options); if (options.method === 'DELETE') { delete community[c.name]; delete POOL[c.name]; } await loadCharacters(); }; };
    if (!c.approved) button('Approve', { method: 'PATCH', body: { approved: true } });
    button('Delete', { method: 'DELETE' });
  }
}
for (const t of ['tab-play', 'tab-admin', 'tab-profile']) $(t).addEventListener('click', () => loadCharacters().catch(() => {}));
$('tab-creator').addEventListener('click', showCreator);
setTimeout(() => loadCharacters().catch(() => {}), 5000);

// ---- admin extras: granted achievements, achievement rewards, bot ratings, logs ----
let granted = stored_('granted', {}), rewards_ = stored_('achRewards', []);
const baseElo = Object.fromEntries(Object.values(POOL).map(b => [b[0], b[1]]));
goals = (old => () => old().map(([title, have, tiers, unit]) => [title, Math.max(have, granted[title] || 0), tiers, unit]))(goals);
const HEX = /^#[0-9a-f]{6}$/i;
const earned_ = r => (goals().find(g => g[0] === r.title)?.[1] || 0) >= r.tier;
function applyBotElo(map) {
  for (const [name, elo] of Object.entries(baseElo)) if (POOL[name]) POOL[name][1] = Math.min(2000, Math.max(100, +map[name] || elo));
  drawBots();
}
showProfile = (render => () => {
  render();
  // effects and gradients listed as rewards stay locked until the achievement is reached
  for (const o of $('pEffect').options) o.disabled = rewards_.some(r => r.type === 'effect' && r.value === o.value) && !rewards_.some(r => r.value === o.value && earned_(r));
  for (const b of $('palette').querySelectorAll('.gradient')) b.remove();
  for (const r of rewards_.filter(r => r.type === 'gradient' && earned_(r))) {
    const colours = r.value.split(',').map(x => x.trim());
    if (colours.length !== 2 || !colours.every(c => HEX.test(c))) continue;
    const b = $('palette').appendChild(document.createElement('button'));
    b.className = 'gradient'; b.style.background = `linear-gradient(90deg,${colours})`; b.title = `${r.title} reward`;
    b.onclick = e => { e.preventDefault(); me_.gradient = colours; saveProfile(); };
  }
  const name = $('myName'), g = me_.gradient;
  name.style.backgroundImage = g?.every(c => HEX.test(c)) ? `linear-gradient(90deg,${g})` : '';
  name.style.webkitBackgroundClip = g ? 'text' : ''; name.style.webkitTextFillColor = g ? 'transparent' : '';
})(showProfile);
// picking a plain colour replaces a gradient
$('palette').addEventListener('click', e => { if (e.target.tagName === 'BUTTON' && !e.target.classList.contains('gradient')) delete me_.gradient; }, true);
async function syncAdmin() {
  if (!window.dz?.me()?.approved) return;
  const api = (path, o) => window.dz.call('/rest/v1/' + path, o);
  const [config, mine] = await Promise.all([api('app_config?key=in.(botElo,achRewards)&select=key,value'), api(`granted?user_id=eq.${window.dz.me().id}&select=title,tier`)]);
  const get = k => config.find(c => c.key === k)?.value;
  rewards_ = get('achRewards') || []; granted = Object.fromEntries(mine.map(g => [g.title, g.tier]));
  localStorage.setItem('achRewards', JSON.stringify(rewards_)); localStorage.setItem('granted', JSON.stringify(granted));
  applyBotElo(get('botElo') || {});
}
async function adminExtras_() {
  const box = $('adminMore'); box.innerHTML = '';
  if (!window.dz?.me()?.is_admin) return;
  const api = (path, o) => window.dz.call('/rest/v1/' + path, o);
  const [logs, people, config] = await Promise.all([api('logs?select=at,text&order=id.desc&limit=50'), api('profiles?select=id,username&order=username'), api('app_config?key=in.(botElo,achRewards)&select=key,value')]);
  const map = config.find(c => c.key === 'botElo')?.value || {}, list = config.find(c => c.key === 'achRewards')?.value || [];
  const add = (tag, text = '', props = {}) => box.appendChild(Object.assign(document.createElement(tag), { textContent: text, ...props }));
  const select = values => { const s = add('select'); for (const [text, value = text] of values) s.add(new Option(text, value)); return s; };
  const button = (text, fn) => add('button', text, { onclick: async () => { try { await fn(); await syncAdmin(); await adminExtras_(); } catch (e) { alert(e.message); } } });
  const save = (key, value) => api(`app_config?key=eq.${key}`, { method: 'PATCH', body: { value } });
  const titles = goals().map(g => [g[0]]);
  add('h3', 'Bot ratings');
  const bot_ = select(Object.keys(baseElo).map(n => [`${n} (${POOL[n][1]})`, n])), elo = add('input', '', { type: 'number', placeholder: 'New Elo' });
  button('Set rating', () => save('botElo', { ...map, [bot_.value]: +elo.value }));
  add('h3', 'Grant an achievement');
  const who = select(people.map(p => [p.username, p.id])), title = select(titles), tier = add('input', '', { type: 'number', placeholder: 'Level to grant' });
  button('Grant', () => api('granted', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates' }, body: { user_id: who.value, title: title.value, tier: +tier.value } }));
  add('h3', 'Achievement rewards');
  for (const [i, r] of list.entries()) { add('p', `${r.title} at ${r.tier}: ${r.type} ${r.value}`); button('Remove', () => save('achRewards', list.filter((_, n) => n !== i))); }
  const t2 = select(titles), at = add('input', '', { type: 'number', placeholder: 'At level' }), type = select([['gradient'], ['effect']]), value = add('input', '', { placeholder: '#ff0000,#0000ff or effect name' });
  button('Add reward', () => save('achRewards', [...list, { title: t2.value, tier: +at.value, type: type.value, value: value.value.trim().toLowerCase() }]));
  add('p', 'Effect names: glow, rainbow, shine, neon, fire, pulse, wave, outline.');
  add('h3', 'Server log (latest 50)');
  for (const l of logs) add('small', `${new Date(l.at).toLocaleString()} · ${l.text}`, { style: 'display:block' });
}
for (const t of ['tab-play', 'tab-profile', 'tab-achievements', 'tab-awards']) $(t)?.addEventListener('click', () => syncAdmin().catch(() => {}));
$('tab-admin').addEventListener('click', () => adminExtras_().catch(e => $('adminMore').textContent = e.message));
setTimeout(() => syncAdmin().catch(() => {}), 6000);
