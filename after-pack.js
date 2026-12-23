// DirectX shader compiler files are only used by WebGPU, which the app does not use
const fs = require('fs'), path = require('path');
exports.default = async ({ appOutDir }) => {
  for (const f of ['dxcompiler.dll', 'dxil.dll']) fs.rmSync(path.join(appOutDir, f), { force: true });
};
