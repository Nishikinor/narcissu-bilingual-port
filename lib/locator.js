'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

function isValidGameDir(dir) {
  if (!dir || typeof dir !== 'string') return false;
  try {
    return fs.existsSync(path.join(dir, 'arc.nsa')) && fs.existsSync(path.join(dir, '0.utf'));
  } catch (_) {
    return false;
  }
}

function querySteamRegistryPaths() {
  const results = [];
  if (process.platform !== 'win32') return results;
  const queries = [
    ['HKCU\\Software\\Valve\\Steam', 'SteamPath'],
    ['HKCU\\Software\\Valve\\Steam', 'SteamExe'],
    ['HKLM\\SOFTWARE\\WOW6432Node\\Valve\\Steam', 'InstallPath'],
    ['HKLM\\SOFTWARE\\Valve\\Steam', 'InstallPath'],
  ];
  for (const [key, val] of queries) {
    try {
      const out = execFileSync('reg', ['query', key, '/v', val], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 2000,
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      const m = out.match(/REG_SZ\s+(.+)/i);
      if (m) {
        let p = m[1].trim().replace(/\//g, '\\');
        if (p.toLowerCase().endsWith('.exe')) p = path.dirname(p);
        if (p && !results.includes(p)) results.push(p);
      }
    } catch (_) {}
  }
  return results;
}

function parseSteamLibraries(steamRoot) {
  const libs = [steamRoot];
  const vdfCandidates = [
    path.join(steamRoot, 'steamapps', 'libraryfolders.vdf'),
    path.join(steamRoot, 'config', 'libraryfolders.vdf'),
  ];
  for (const vdf of vdfCandidates) {
    if (!fs.existsSync(vdf)) continue;
    try {
      const text = fs.readFileSync(vdf, 'utf8');
      const regex = /"path"\s+"([^"]+)"/gi;
      let m;
      while ((m = regex.exec(text)) !== null) {
        const libPath = m[1].replace(/\\\\/g, '\\').replace(/\//g, '\\');
        if (libPath && !libs.includes(libPath)) libs.push(libPath);
      }
    } catch (_) {}
  }
  return libs;
}

function findGameDir(rootDir, savedGameDir) {
  const candidates = [];
  const push = (p) => {
    if (!p) return;
    const resolved = path.resolve(p);
    if (!candidates.includes(resolved)) candidates.push(resolved);
  };

  // 1. Explicit env var or saved preference
  push(process.env.NARCISSU_GAME_DIR);
  push(savedGameDir);

  // 2. Same folder or parent folder (when dropped right into narcissu2!)
  push(rootDir);
  push(path.resolve(rootDir, '..'));
  push(path.resolve(rootDir, '..', '..'));

  // 3. Steam registry & all Steam libraryfolders.vdf drives
  const steamRoots = querySteamRegistryPaths();
  for (const sr of steamRoots) {
    for (const lib of parseSteamLibraries(sr)) {
      push(path.join(lib, 'steamapps', 'common', 'narcissu2'));
    }
  }

  // 4. Common drive fallbacks
  for (const drive of ['C', 'D', 'E', 'F', 'G']) {
    push(`${drive}:\\Program Files (x86)\\Steam\\steamapps\\common\\narcissu2`);
    push(`${drive}:\\Program Files\\Steam\\steamapps\\common\\narcissu2`);
    push(`${drive}:\\Steam\\steamapps\\common\\narcissu2`);
    push(`${drive}:\\SteamLibrary\\steamapps\\common\\narcissu2`);
    push(`${drive}:\\game\\steam\\steamapps\\common\\narcissu2`);
    push(`${drive}:\\Games\\Steam\\steamapps\\common\\narcissu2`);
  }

  for (const dir of candidates) {
    if (isValidGameDir(dir)) return dir;
  }
  return null;
}

function findCnScriptPath(rootDir, gameDir) {
  const candidates = [
    path.join(rootDir, 'data', 'cn_0.utf'),
    path.join(rootDir, 'cn_0.utf'),
    path.join(rootDir, '0_cn.utf'),
  ];
  if (gameDir) {
    candidates.push(path.join(gameDir, 'cn_0.utf'));
  }
  for (const p of candidates) {
    if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
  }
  return null;
}

/**
 * Inspect whether a 0.utf file's main story (*haeleth_nar2) is Japanese or Chinese.
 */
function detectScriptLanguage(scriptPath) {
  try {
    const raw = fs.readFileSync(scriptPath, 'utf8');
    const idx = raw.indexOf('*haeleth_nar2');
    if (idx === -1) return 'unknown';
    const sample = raw.slice(idx, idx + 8000);
    const kanaCount = (sample.match(/[\u3040-\u30FF]/g) || []).length;
    const hanCount = (sample.match(/[\u4E00-\u9FFF]/g) || []).length;
    if (kanaCount > 80) return 'jp';
    if (hanCount > 80) return 'cn';
    return 'unknown';
  } catch (_) {
    return 'unknown';
  }
}

module.exports = {
  isValidGameDir,
  findGameDir,
  findCnScriptPath,
  detectScriptLanguage,
};
