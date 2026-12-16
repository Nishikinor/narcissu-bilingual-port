'use strict';

const fs = require('fs');
const path = require('path');
const seekBzip = require('seek-bzip');

const MIME_TYPES = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.bmp': 'image/bmp',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.mp4': 'video/mp4',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
};

class NsaArchive {
  constructor(filePath) {
    this.filePath = filePath;
    this.fd = fs.openSync(filePath, 'r');
    this.entries = new Map();
    this._parseIndex();
  }

  _parseIndex() {
    const header = Buffer.alloc(6);
    fs.readSync(this.fd, header, 0, 6, 0);
    const count = header.readUInt16BE(0);
    const dataOffset = header.readUInt32BE(2);

    const indexBuf = Buffer.alloc(Math.max(0, dataOffset - 6));
    fs.readSync(this.fd, indexBuf, 0, indexBuf.length, 6);

    let pos = 0;
    for (let i = 0; i < count; i++) {
      const end = indexBuf.indexOf(0, pos);
      if (end === -1) break;
      const rawName = indexBuf.toString('latin1', pos, end);
      pos = end + 1;
      const comp = indexBuf.readUInt8(pos);
      const offset = indexBuf.readUInt32BE(pos + 1);
      const compLen = indexBuf.readUInt32BE(pos + 5);
      const uncompLen = indexBuf.readUInt32BE(pos + 9);
      pos += 13;

      const key = normalizeAssetKey(rawName);
      this.entries.set(key, {
        rawName,
        comp,
        absOffset: dataOffset + offset,
        compLen,
        uncompLen,
      });
    }
  }

  has(key) {
    return this.entries.has(key);
  }

  getEntry(key) {
    return this.entries.get(key) || null;
  }

  readFile(key) {
    const entry = this.entries.get(key);
    if (!entry) return null;
    const raw = Buffer.alloc(entry.compLen);
    fs.readSync(this.fd, raw, 0, entry.compLen, entry.absOffset);

    if (entry.comp === 0) {
      return raw;
    }
    if (entry.comp === 4) {
      // NBZ: 4-byte big-endian uncompressed size + standard bzip2 payload
      const expectedLen = raw.readUInt32BE(0);
      const decoded = seekBzip.decode(raw.subarray(4));
      return Buffer.isBuffer(decoded) ? decoded : Buffer.from(decoded);
    }
    throw new Error(`Unsupported NSA compression type ${entry.comp} for ${entry.rawName}`);
  }

  close() {
    try { fs.closeSync(this.fd); } catch (_) {}
  }
}

function normalizeAssetKey(p) {
  return String(p || '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .toLowerCase();
}

class AssetStore {
  constructor(gameDir) {
    this.gameDir = gameDir;
    this.archives = [];
    // Cache decompressed NBZ BMPs so repeat hits are instant
    this.decodedCache = new Map();

    // Ponscripter search order: loose disk file > arc1.nsa > arc.nsa
    for (const name of ['arc1.nsa', 'arc.nsa']) {
      const full = path.join(gameDir, name);
      if (fs.existsSync(full)) {
        this.archives.push(new NsaArchive(full));
      }
    }
  }

  getMime(assetPath) {
    const ext = path.extname(assetPath).toLowerCase();
    return MIME_TYPES[ext] || 'application/octet-stream';
  }

  has(assetPath) {
    const key = normalizeAssetKey(assetPath);
    if (!key || key.includes('..')) return false;
    const loose = path.join(this.gameDir, key);
    if (fs.existsSync(loose) && fs.statSync(loose).isFile()) return true;
    for (const arc of this.archives) {
      if (arc.has(key)) return true;
    }
    return false;
  }

  read(assetPath) {
    const key = normalizeAssetKey(assetPath);
    if (!key || key.includes('..')) return null;

    if (this.decodedCache.has(key)) {
      return this.decodedCache.get(key);
    }

    const loose = path.join(this.gameDir, key);
    if (fs.existsSync(loose) && fs.statSync(loose).isFile()) {
      return fs.readFileSync(loose);
    }

    for (const arc of this.archives) {
      const entry = arc.getEntry(key);
      if (entry) {
        const buf = arc.readFile(key);
        if (entry.comp !== 0) {
          // Cache decoded BMPs (only ~17 story BMPs exist)
          if (this.decodedCache.size > 48) {
            const firstKey = this.decodedCache.keys().next().value;
            this.decodedCache.delete(firstKey);
          }
          this.decodedCache.set(key, buf);
        }
        return buf;
      }
    }
    return null;
  }

  close() {
    for (const arc of this.archives) arc.close();
  }
}

module.exports = { NsaArchive, AssetStore, normalizeAssetKey };
