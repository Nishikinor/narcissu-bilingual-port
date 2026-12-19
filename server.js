'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');
const { execFile } = require('child_process');
const { AssetStore } = require('./lib/nsa');
const { compile, getSourceFingerprint } = require('./lib/compiler');
const { findGameDir, findCnScriptPath, isValidGameDir } = require('./lib/locator');

const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const SAVES_DIR = path.join(ROOT_DIR, 'saves');
const PROFILE_PATH = path.join(SAVES_DIR, 'profile.json');
const STORY_PATH = path.join(DATA_DIR, 'story.json');
const PORT_FILE = path.join(SAVES_DIR, '.port');
const START_PORT = parseInt(process.env.PORT || '3742', 10);

const STATIC_MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

// Priority-ordered local Windows font candidates for each logical slot
const FONT_CANDIDATES = {
  'serif-sc': [
    'C:\\Windows\\Fonts\\NotoSerifSC-VF.ttf',
    'C:\\Windows\\Fonts\\STSONG.TTF',
    'C:\\Windows\\Fonts\\simfang.ttf',
  ],
  'serif-jp': [
    'C:\\Windows\\Fonts\\NotoSerifJP-VF.ttf',
    'C:\\Windows\\Fonts\\NotoSerifSC-VF.ttf',
    'C:\\Windows\\Fonts\\STSONG.TTF',
  ],
  'sans-sc': [
    'C:\\Windows\\Fonts\\NotoSansSC-VF.ttf',
    'C:\\Windows\\Fonts\\Deng.ttf',
    'C:\\Windows\\Fonts\\simhei.ttf',
  ],
  'sans-jp': [
    'C:\\Windows\\Fonts\\NotoSansJP-VF.ttf',
    'C:\\Windows\\Fonts\\NotoSansSC-VF.ttf',
    'C:\\Windows\\Fonts\\Deng.ttf',
  ],
};

const FONT_FAMILIES = {
  'serif-sc': 'LocalNotoSerifSC',
  'serif-jp': 'LocalNotoSerifJP',
  'sans-sc':  'LocalNotoSansSC',
  'sans-jp':  'LocalNotoSansJP',
};

function resolveAvailableFonts() {
  const found = {};
  for (const [slot, list] of Object.entries(FONT_CANDIDATES)) {
    for (const f of list) {
      if (fs.existsSync(f)) {
        found[slot] = f;
        break;
      }
    }
  }
  return found;
}

const resolvedFonts = resolveAvailableFonts();

function buildDynamicFontsCss() {
  const rules = [];
  for (const [slot, filePath] of Object.entries(resolvedFonts)) {
    const family = FONT_FAMILIES[slot];
    const ext = path.extname(filePath).toLowerCase();
    const fmt = ext === '.otf' ? 'opentype' : 'truetype';
    rules.push(
`@font-face {
  font-family: '${family}';
  src: url('/fonts/${slot}') format('${fmt}');
  font-weight: 200 700;
  font-display: swap;
}`
    );
  }
  return rules.join('\n\n') + '\n';
}

fs.mkdirSync(SAVES_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

function readProfile() {
  try {
    if (fs.existsSync(PROFILE_PATH)) {
      return JSON.parse(fs.readFileSync(PROFILE_PATH, 'utf8'));
    }
  } catch (err) {
    console.error('Failed to read profile.json:', err.message);
  }
  return {
    gameDir: null,
    settings: null,
    autoSave: null,
    slots: {},
    completedChapters: [],
  };
}

function writeProfile(data) {
  const json = JSON.stringify(data, null, 2);
  const tmp = `${PROFILE_PATH}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(tmp, json, 'utf8');
    fs.renameSync(tmp, PROFILE_PATH);
  } catch (err) {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch (_) {}
    // Fallback to direct write on Windows if rename hits transient AV/handle lock
    fs.writeFileSync(PROFILE_PATH, json, 'utf8');
  }
}

// Runtime active state (can be initialized at startup OR after first-run setup UI)
let activeGameDir = null;
let store = null;
let cachedModesAvailable = [];

function mountGameDir(dir) {
  if (!isValidGameDir(dir)) {
    throw new Error('该目录缺少 arc.nsa 或 0.utf，请选择 Steam 的 narcissu2 根目录。');
  }
  const absDir = path.resolve(dir);
  const cnPath = findCnScriptPath(ROOT_DIR, absDir);

  // Compile story.json if missing or source fingerprint changed
  let needsCompile = true;
  if (fs.existsSync(STORY_PATH)) {
    try {
      const existing = JSON.parse(fs.readFileSync(STORY_PATH, 'utf8'));
      const currentFp = getSourceFingerprint(absDir, cnPath);
      const currentFpNoCn = getSourceFingerprint(absDir, null);
      if (existing.version >= 2 && (existing.fingerprint === currentFp || existing.fingerprint === currentFpNoCn)) {
        // Also ensure if cn_0.utf was newly added we recompile!
        if (!(cnPath && existing.primaryLang === 'jp' && !existing.modesAvailable.includes('bilingual'))) {
          needsCompile = false;
          cachedModesAvailable = existing.modesAvailable || ['bilingual', 'cn', 'jp'];
        }
      }
    } catch (_) {}
  }

  if (needsCompile) {
    console.log(`Compiling story.json from ${absDir}...`);
    const compiled = compile(absDir, cnPath);
    cachedModesAvailable = compiled.modesAvailable;
  }

  if (store) store.close();
  store = new AssetStore(absDir);
  activeGameDir = absDir;

  // Save discovered path to profile
  const prof = readProfile();
  if (prof.gameDir !== absDir) {
    prof.gameDir = absDir;
    writeProfile(prof);
  }
  return { gameDir: activeGameDir, modesAvailable: cachedModesAvailable };
}

// Attempt automatic discovery on startup
(function initGame() {
  const prof = readProfile();
  const found = findGameDir(ROOT_DIR, prof.gameDir);
  if (found) {
    try {
      mountGameDir(found);
    } catch (err) {
      console.error('Auto-mount failed:', err.message);
    }
  } else {
    console.log('Steam Narcissu 1st & 2nd directory not auto-detected; waiting for user selection in UI.');
  }
})();

function openNativeFolderDialog() {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(null);
    const psCmd = `
Add-Type -AssemblyName System.Windows.Forms
$dlg = New-Object System.Windows.Forms.FolderBrowserDialog
$dlg.Description = '请选择 Steam《Narcissu 1st & 2nd》游戏目录（包含 arc.nsa 与 0.utf 的 narcissu2 文件夹）'
$dlg.ShowNewFolderButton = $false
$top = New-Object System.Windows.Forms.Form
$top.TopMost = $true
$top.StartPosition = 'CenterScreen'
$res = $dlg.ShowDialog($top)
$top.Dispose()
if ($res -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dlg.SelectedPath }
`;
    execFile('powershell', ['-NoProfile', '-STA', '-Command', psCmd], {
      encoding: 'utf8',
      timeout: 120000,
    }, (err, stdout) => {
      if (err) return resolve(null);
      const selected = (stdout || '').trim();
      resolve(selected || null);
    });
  });
}

function readJsonBody(req, maxBytes = 5 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let body = '';
    req.on('data', chunk => {
      body += chunk;
      if (body.length > maxBytes) {
        req.destroy();
        reject(new Error('Payload too large'));
      }
    });
    req.on('end', () => {
      try { resolve(body ? JSON.parse(body) : {}); }
      catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, obj) {
  const payload = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-cache',
  });
  res.end(payload);
}

function sendBufferWithRange(req, res, buf, contentType, cacheHeader) {
  const total = buf.length;
  const range = req.headers.range;
  const baseHeaders = {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
  };
  if (cacheHeader) baseHeaders['Cache-Control'] = cacheHeader;

  if (range) {
    const m = range.match(/bytes=(\d*)-(\d*)/);
    if (m) {
      let start = m[1] === '' ? 0 : parseInt(m[1], 10);
      let end = m[2] === '' ? total - 1 : parseInt(m[2], 10);
      if (start >= total || end >= total || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        return res.end();
      }
      const slice = buf.subarray(start, end + 1);
      res.writeHead(206, {
        ...baseHeaders,
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Content-Length': slice.length,
      });
      return res.end(slice);
    }
  }
  res.writeHead(200, { ...baseHeaders, 'Content-Length': total });
  res.end(buf);
}

function streamFileWithRange(req, res, filePath, contentType) {
  if (!fs.existsSync(filePath)) {
    res.writeHead(404);
    return res.end('Not found');
  }
  const stat = fs.statSync(filePath);
  const total = stat.size;
  const range = req.headers.range;

  if (range) {
    const m = range.match(/bytes=(\d*)-(\d*)/);
    if (m) {
      const start = m[1] === '' ? 0 : parseInt(m[1], 10);
      const end = m[2] === '' ? total - 1 : Math.min(parseInt(m[2], 10), total - 1);
      if (start >= total || end >= total || start > end) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        return res.end();
      }
      res.writeHead(206, {
        'Content-Type': contentType,
        'Accept-Ranges': 'bytes',
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Content-Length': end - start + 1,
        'Cache-Control': 'public, max-age=86400',
      });
      return fs.createReadStream(filePath, { start, end }).pipe(res);
    }
  }
  res.writeHead(200, {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Content-Length': total,
    'Cache-Control': 'public, max-age=86400',
  });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  try {
    const u = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
    const pathname = decodeURIComponent(u.pathname);

    // Health & status check
    if (req.method === 'GET' && pathname === '/api/status') {
      return sendJson(res, 200, {
        app: 'narcissu-modern',
        ready: Boolean(store && fs.existsSync(STORY_PATH)),
        gameDir: activeGameDir,
        modesAvailable: cachedModesAvailable,
        hasVideo: fs.existsSync(path.join(DATA_DIR, 'nar01.mp4')),
      });
    }

    // Native Windows folder picker for first-run setup
    if (req.method === 'POST' && pathname === '/api/browse-folder') {
      const folder = await openNativeFolderDialog();
      return sendJson(res, 200, { folder });
    }

    // Set game directory and compile story on the fly
    if (req.method === 'POST' && pathname === '/api/set-game-dir') {
      try {
        const body = await readJsonBody(req);
        const dir = String(body.gameDir || '').trim().replace(/^["']|["']$/g, '');
        const info = mountGameDir(dir);
        return sendJson(res, 200, { ok: true, ...info });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    // Clean shutdown when user clicks EXIT on Title Screen
    if (req.method === 'POST' && pathname === '/api/shutdown') {
      sendJson(res, 200, { ok: true });
      setTimeout(() => {
        try { if (fs.existsSync(PORT_FILE)) fs.unlinkSync(PORT_FILE); } catch (_) {}
        if (store) store.close();
        server.close(() => process.exit(0));
        setTimeout(() => process.exit(0), 500);
      }, 150);
      return;
    }

    // Story JSON
    if (req.method === 'GET' && pathname === '/api/story') {
      if (!store || !fs.existsSync(STORY_PATH)) {
        return sendJson(res, 503, { error: 'Game directory not configured yet.' });
      }
      const buf = fs.readFileSync(STORY_PATH);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': buf.length,
        'Cache-Control': 'no-cache',
      });
      return res.end(buf);
    }

    // Profile / Saves API
    if (pathname === '/api/profile') {
      if (req.method === 'GET') {
        return sendJson(res, 200, readProfile());
      }
      if (req.method === 'POST') {
        try {
          const incoming = await readJsonBody(req);
          const existing = readProfile();
          const merged = {
            ...existing,
            ...incoming,
            gameDir: activeGameDir || incoming.gameDir || existing.gameDir || null,
          };
          writeProfile(merged);
          return sendJson(res, 200, { ok: true });
        } catch (err) {
          return sendJson(res, 400, { ok: false, error: err.message });
        }
      }
    }

    // NSA Asset endpoint
    if (req.method === 'GET' && pathname.startsWith('/asset/')) {
      if (!store) {
        res.writeHead(503);
        return res.end('Game directory not mounted');
      }
      const assetPath = pathname.slice('/asset/'.length);
      const buf = store.read(assetPath);
      if (!buf) {
        res.writeHead(404);
        return res.end('Asset not found');
      }
      return sendBufferWithRange(req, res, buf, store.getMime(assetPath), 'public, max-age=86400');
    }

    // OP Video (optional; gracefully 404s if not transcoded so player skips seamlessly)
    if (req.method === 'GET' && pathname === '/video/nar01.mp4') {
      return streamFileWithRange(req, res, path.join(DATA_DIR, 'nar01.mp4'), 'video/mp4');
    }

    // Dynamic fonts.css (only declares @font-face for fonts verified present on this Windows PC!)
    if (req.method === 'GET' && pathname === '/fonts.css') {
      const css = buildDynamicFontsCss();
      res.writeHead(200, {
        'Content-Type': 'text/css; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
      });
      return res.end(css);
    }

    // Serve verified local Windows font file
    if (req.method === 'GET' && pathname.startsWith('/fonts/')) {
      const slot = path.basename(pathname);
      const fontPath = resolvedFonts[slot];
      if (!fontPath || !fs.existsSync(fontPath)) {
        res.writeHead(404);
        return res.end('Font not found');
      }
      return streamFileWithRange(req, res, fontPath, 'font/ttf');
    }

    // Static files from public/
    if (req.method === 'GET') {
      let rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
      if (rel.includes('..')) {
        res.writeHead(403);
        return res.end('Forbidden');
      }
      const fullPath = path.join(PUBLIC_DIR, rel);
      if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
        const ext = path.extname(fullPath).toLowerCase();
        const buf = fs.readFileSync(fullPath);
        res.writeHead(200, {
          'Content-Type': STATIC_MIME[ext] || 'application/octet-stream',
          'Content-Length': buf.length,
          'Cache-Control': 'no-cache',
        });
        return res.end(buf);
      }
    }

    res.writeHead(404);
    res.end('Not Found');
  } catch (err) {
    console.error('Server error:', err);
    res.writeHead(500);
    res.end('Internal Server Error');
  }
});

let currentPort = START_PORT;

function tryListen(port) {
  currentPort = port;
  server.listen(port, '127.0.0.1');
}

server.on('listening', () => {
  try { fs.writeFileSync(PORT_FILE, String(currentPort), 'utf8'); } catch (_) {}
  console.log(`\n  narcissu · Modern Edition running at: http://127.0.0.1:${currentPort}`);
  console.log(`  Game directory: ${activeGameDir || '(pending user setup in UI)'}`);
  console.log(`  Saves stored at: ${PROFILE_PATH}\n`);
});

server.on('error', err => {
  if (err.code === 'EADDRINUSE') {
    // Check if an existing narcissu-modern instance is already listening on this port
    const req = http.get(`http://127.0.0.1:${currentPort}/api/status`, res => {
      let data = '';
      res.on('data', c => data += c);
      res.on('end', () => {
        if (data.includes('"narcissu-modern"')) {
          try { fs.writeFileSync(PORT_FILE, String(currentPort), 'utf8'); } catch (_) {}
          console.log(`narcissu-modern already running on port ${currentPort}.`);
          process.exit(0);
        } else if (currentPort < START_PORT + 20) {
          tryListen(currentPort + 1);
        } else {
          console.error('No available local port found.');
          process.exit(1);
        }
      });
    });
    req.on('error', () => {
      if (currentPort < START_PORT + 20) tryListen(currentPort + 1);
      else process.exit(1);
    });
    return;
  }
  throw err;
});

function cleanup() {
  try { if (fs.existsSync(PORT_FILE)) fs.unlinkSync(PORT_FILE); } catch (_) {}
  if (store) store.close();
  process.exit(0);
}
process.on('SIGINT', cleanup);
process.on('SIGTERM', cleanup);

tryListen(START_PORT);
