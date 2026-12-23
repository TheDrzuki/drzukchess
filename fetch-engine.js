// Downloads Stockfish and the opening book into ./engine so the build can bundle them
const fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process');
const dir = path.join(__dirname, 'engine');
const done = path.join(dir, '.complete');
// kept outside the project so a fresh unzip reuses the download
const cache = path.join(require('os').homedir(), '.chess-analyzer-engine');
const get = async url => {
  const r = await fetch(url, { headers: { 'User-Agent': 'chess-analyzer-build' } });
  if (!r.ok) throw new Error(`Download failed (${r.status}): ${url}`);
  return r;
};
// the app only needs the engine program and its licence, not the source folders
function slim() {
  const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) if (e.isDirectory()) {
    const p = path.join(d, e.name);
    if (['src', 'wiki', 'scripts', 'tests'].includes(e.name)) fs.rmSync(p, { recursive: true, force: true }); else walk(p);
  } };
  walk(dir);
  fs.writeFileSync(path.join(dir, 'SOURCE.txt'), 'Stockfish is GPLv3. Source code: https://github.com/official-stockfish/Stockfish\n');
}
process.on('beforeExit', () => { if (fs.existsSync(done)) slim(); process.removeAllListeners('beforeExit'); });
(async () => {
  if (fs.existsSync(done)) return console.log('Stockfish already downloaded');
  if (fs.existsSync(path.join(cache, '.complete'))) {
    fs.cpSync(cache, dir, { recursive: true });
    return console.log('Stockfish already downloaded, copied from', cache);
  }
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir);
  const rel = await (await get('https://api.github.com/repos/official-stockfish/Stockfish/releases/latest')).json();
  const os = { win32: 'windows', darwin: 'macos', linux: 'linux' }[process.platform];
  const arch = process.arch === 'arm64' ? 'arm64' : 'x86-64';
  const name = os === 'macos' ? 'stockfish-macos-universal' : `stockfish-${os}-${arch}-universal`;
  const asset = rel.assets.find(a => a.name.startsWith(name + '.'));
  if (!asset) throw new Error('No Stockfish download for this system');
  console.log('Downloading', asset.name);
  fs.writeFileSync(path.join(dir, asset.name), Buffer.from(await (await get(asset.browser_download_url)).arrayBuffer()));
  execFileSync('tar', ['-xf', asset.name], { cwd: dir });
  fs.unlinkSync(path.join(dir, asset.name));
  const book = await Promise.all([...'abcde'].map(async f => (await get(`https://raw.githubusercontent.com/lichess-org/chess-openings/master/${f}.tsv`)).text()));
  fs.writeFileSync(path.join(dir, 'openings.tsv'), book.join('\n'));
  fs.writeFileSync(done, rel.tag_name);
  fs.cpSync(dir, cache, { recursive: true });
})().catch(e => { console.error(e.message); process.exit(1); });
