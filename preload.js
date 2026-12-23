const { contextBridge, ipcRenderer: ipc } = require('electron');
contextBridge.exposeInMainWorld('sf', {
  status: () => ipc.invoke('status'),
  install: () => ipc.invoke('install'),
  book: () => ipc.invoke('book'),
  games: (u, n) => ipc.invoke('games', u, n),
  stats: u => ipc.invoke('stats', u),
  puzzle: (d, a) => ipc.invoke('puzzle', d, a),
  pieces: n => ipc.invoke('pieces', n),
  go: (fen, opts, limit) => ipc.invoke('go', fen, opts, limit),
  onProgress: f => ipc.on('progress', (_, t) => f(t))
});
