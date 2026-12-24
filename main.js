const { app, BrowserWindow, ipcMain, Menu, dialog } = require('electron');
const fs = require('fs'), path = require('path');
const { spawn, execFile } = require('child_process');
const run = require('util').promisify(execFile);
const dir = () => path.join(app.getPath('userData'), 'stockfish');

function findBin(d) {
  if (!fs.existsSync(d)) return null;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { const r = findBin(p); if (r) return r; }
    else if (/^stockfish/i.test(e.name) && (process.platform === 'win32' ? /\.exe$/i.test(e.name) : !e.name.includes('.'))) return p;
  }
  return null;
}

const bookFile = () => path.join(app.getPath('userData'), 'openings.tsv');
const bundled = () => path.join(app.isPackaged ? process.resourcesPath : __dirname, 'engine');
const engineBin = () => findBin(dir()) || findBin(bundled());
const bookPath = () => fs.existsSync(bookFile()) ? bookFile() : path.join(bundled(), 'openings.tsv');
ipcMain.handle('status', () => !!engineBin() && fs.existsSync(bookPath()));
ipcMain.handle('book', () => fs.existsSync(bookPath()) ? fs.readFileSync(bookPath(), 'utf8') : '');
async function getBook() {
  if (fs.existsSync(bookPath())) return;
  const parts = await Promise.all([...'abcde'].map(async f => {
    const r = await fetch(`https://raw.githubusercontent.com/lichess-org/chess-openings/master/${f}.tsv`);
    if (!r.ok) throw new Error('Opening book download failed');
    return r.text();
  }));
  fs.writeFileSync(bookFile(), parts.join('\n'));
}

ipcMain.handle('install', async ev => {
  await getBook();
  if (engineBin()) return;
  const rel = await (await fetch('https://api.github.com/repos/official-stockfish/Stockfish/releases/latest')).json();
  const os = { win32: 'windows', darwin: 'macos', linux: 'linux' }[process.platform];
  const arch = process.arch === 'arm64' ? 'arm64' : 'x86-64';
  const name = os === 'macos' ? 'stockfish-macos-universal' : `stockfish-${os}-${arch}-universal`;
  const asset = rel.assets?.find(a => a.name.startsWith(name + '.'));
  if (!asset) throw new Error('No Stockfish download found for this system');
  const res = await fetch(asset.browser_download_url);
  if (!res.ok) throw new Error('Download failed: ' + res.status);
  const chunks = []; let got = 0;
  for await (const c of res.body) {
    chunks.push(c); got += c.length;
    ev.sender.send('progress', Math.round(got / asset.size * 100) + '%');
  }
  fs.rmSync(dir(), { recursive: true, force: true });
  fs.mkdirSync(dir(), { recursive: true });
  const file = path.join(dir(), asset.name);
  fs.writeFileSync(file, Buffer.concat(chunks));
  await run('tar', ['-xf', asset.name], { cwd: dir() });
  fs.unlinkSync(file);
  const bin = findBin(dir());
  if (!bin) throw new Error('Engine file missing after unpacking');
  if (process.platform !== 'win32') fs.chmodSync(bin, 0o755);
});

// one single-threaded engine per core: many positions at once beats many threads on one position
const workers = [], waiting = [];
function createWorker() {
  const bin = engineBin();
  if (!bin) throw new Error('Install Stockfish first');
  const w = { proc: spawn(bin), sent: {}, busy: false };
  let buf = '';
  w.proc.stdout.on('data', d => {
    const lines = (buf + d).split(/\r?\n/); buf = lines.pop();
    lines.forEach(l => w.listen?.(l));
  });
  const dead = () => { const i = workers.indexOf(w); if (i >= 0) workers.splice(i, 1); w.fail?.(new Error('Stockfish stopped')); };
  w.proc.on('exit', dead); w.proc.on('error', dead); w.proc.stdin.on('error', dead);
  w.proc.stdin.write('uci\n');
  workers.push(w);
  return w;
}
function search(w, fen, opts, limit) {
  clearTimeout(w.idle);
  return new Promise((resolve, reject) => {
    const lines = []; w.fail = reject;
    w.listen = l => {
      const m = l.match(/ multipv (\d+) .*?score (cp|mate) (-?\d+).* pv (.+)/);
      if (m) {
        const n = +m[3];
        lines[m[1] - 1] = { cp: m[2] === 'cp' ? n : Math.sign(n) * (10000 - Math.abs(n)), move: m[4].split(' ')[0] };
      }
      if (l.startsWith('bestmove')) resolve({ best: l.split(' ')[1], lines });
    };
    for (const [k, v] of Object.entries({ ...opts, Threads: 1, Hash: 32 })) if (w.sent[k] !== v) w.proc.stdin.write(`setoption name ${k} value ${w.sent[k] = v}\n`);
    w.proc.stdin.write(`position fen ${fen}\ngo ${limit}\n`);
  });
}
async function go(fen, opts, limit) {
  const max = Math.max(1, require('os').cpus().length - 1);
  let w = workers.find(x => !x.busy);
  while (!w && workers.length >= max) {
    await new Promise(free => waiting.push(free));
    w = workers.find(x => !x.busy);
  }
  w ||= createWorker();
  w.busy = true;
  try { return await search(w, fen, opts, limit); }
  finally {
    w.busy = false; waiting.shift()?.();
    w.idle = setTimeout(() => { workers.splice(workers.indexOf(w), 1); w.proc.kill(); }, 60000); // free the memory when not in use
  }
}

ipcMain.handle('games', async (_, user, limit) => {
  const get = async url => {
    const r = await fetch(url, { headers: { 'User-Agent': 'ChessAnalyzer desktop app' } });
    if (!r.ok) throw new Error(r.status === 404 ? 'No chess.com player with that username' : 'chess.com error ' + r.status);
    return r.json();
  };
  const { archives } = await get(`https://api.chess.com/pub/player/${encodeURIComponent(user.toLowerCase())}/games/archives`);
  const out = [];
  for (const url of archives.reverse()) {
    const { games } = await get(url);
    out.push(...games.reverse().filter(g => g.rules === 'chess' && g.pgn));
    if (out.length >= limit) break;
  }
  return out.slice(0, limit);
});
ipcMain.handle('pieces', (_, n) => {
  try { return fs.readFileSync(path.join(__dirname, `node_modules/cm-chessboard/assets/pieces/${n === 'staunty' ? 'staunty' : 'standard'}.svg`), 'utf8'); }
  catch { return ''; }
});
ipcMain.handle('stats', async (_, u) => {
  const r = await fetch(`https://api.chess.com/pub/player/${encodeURIComponent(u.toLowerCase())}/stats`, { headers: { 'User-Agent': 'ChessAnalyzer desktop app' } });
  if (!r.ok) throw new Error('chess.com error ' + r.status);
  return r.json();
});
ipcMain.handle('puzzle', async (_, d, angle) => {
  const r = await fetch(`https://lichess.org/api/puzzle/next?difficulty=${d}&angle=${encodeURIComponent(angle)}`, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw new Error(r.status === 429 ? 'Lichess is rate limiting. Wait a minute.' : 'Lichess error ' + r.status);
  return r.json();
});
ipcMain.handle('go', (_, ...a) => go(...a));

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => {
  const w = BrowserWindow.getAllWindows()[0];
  if (w) { if (w.isMinimized()) w.restore(); w.focus(); }
});

// updates come from GitHub Releases; deleting the newest release rolls everyone back
function checkForUpdates() {
  const { autoUpdater } = require('electron-updater');
  autoUpdater.allowDowngrade = true;
  autoUpdater.on('error', e => console.log('Update check failed:', e.message));
  autoUpdater.on('update-downloaded', async info => {
    const { response } = await dialog.showMessageBox({ type: 'info', title: 'DrzukChess', message: `Version ${info.version} is ready.`, buttons: ['Restart now', 'Later'], cancelId: 1 });
    if (response === 0) autoUpdater.quitAndInstall();
  });
  autoUpdater.checkForUpdates().catch(() => {});
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  if (app.isPackaged) checkForUpdates();
  const w = new BrowserWindow({ width: 1280, height: 840, minWidth: 1000, autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js') } });
  w.loadFile('index.html');
});
app.on('window-all-closed', () => { workers.forEach(w => w.proc.kill()); app.quit(); });
