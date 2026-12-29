#!/usr/bin/env node
/**
 * Atelier Score — Zero-Dependency Multi-Platform Packager
 *
 * Uses ONLY Node.js built-in modules: node:fs, node:path, node:zlib.
 * Produces:
 *   1. dist/web/                               (PWA & Smart TV web bundle)
 *   2. dist/atelier-score-tizen.wgt            (Samsung Tizen ZIP package)
 *   3. dist/atelier-score-roku.zip             (Roku SceneGraph ZIP package)
 *   4. dist/atelier-score-webos.ipk            (LG webOS GNU ar + tar.gz package)
 *   5. platforms/android-tv/app/src/main/assets/www/ (synced copy of dist/web/)
 */

'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const DIST_WEB = path.join(DIST, 'web');
const RELEASES = path.join(ROOT, 'releases');
const ANDROID_WWW = path.join(ROOT, 'platforms', 'android-tv', 'app', 'src', 'main', 'assets', 'www');
const ANDROID_DIR = path.join(ROOT, 'platforms', 'android-tv');
const MARKETING_ASO = path.join(ROOT, 'marketing', 'aso');
const TIZEN_CONFIG = path.join(ROOT, 'platforms', 'tizen', 'config.xml');
const WEBOS_APPINFO = path.join(ROOT, 'platforms', 'webos', 'appinfo.json');
const ROKU_DIR = path.join(ROOT, 'platforms', 'roku');
const ASSETS_ICONS = path.join(ROOT, 'assets', 'icons');
const VERSION = '1.0.0';

const WEB_ENTRIES = [
  'index.html',
  'remote.html',
  'about.html',
  'install.html',
  'privacy.html',
  'terms.html',
  'manifest.webmanifest',
  'sw.js',
  'css',
  'js',
  'assets',
];

// ---------------------------------------------------------------------------
// CRC32 Table (IEEE 802.3)
// ---------------------------------------------------------------------------
const CRC32_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC32_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

// ---------------------------------------------------------------------------
// Pure Node.js ZIP Writer (STORE for already-compressed media, DEFLATE otherwise)
// ---------------------------------------------------------------------------
const ALREADY_COMPRESSED_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.woff2', '.mp3', '.m4a', '.zip', '.gz']);

function createZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  // Fixed DOS timestamp for deterministic builds (2026-01-01 00:00:00)
  const dosTime = 0;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;

  for (const entry of entries) {
    const nameStr = entry.name.replace(/\\/g, '/').replace(/^\/+/, '');
    const nameBuf = Buffer.from(nameStr, 'utf8');
    const raw = entry.data;
    const checksum = crc32(raw);

    const ext = path.extname(nameStr).toLowerCase();
    const useStore = ALREADY_COMPRESSED_EXT.has(ext) || raw.length < 64;
    const compressed = useStore ? raw : zlib.deflateRawSync(raw, { level: 6 });
    const method = useStore ? 0 : 8;

    // Local File Header (30 bytes + name)
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034B50, 0);   // signature
    lfh.writeUInt16LE(20, 4);           // version needed
    lfh.writeUInt16LE(0x0800, 6);       // UTF-8 flag
    lfh.writeUInt16LE(method, 8);       // compression method
    lfh.writeUInt16LE(dosTime, 10);
    lfh.writeUInt16LE(dosDate, 12);
    lfh.writeUInt32LE(checksum, 14);
    lfh.writeUInt32LE(compressed.length, 18);
    lfh.writeUInt32LE(raw.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);           // extra length

    localParts.push(lfh, nameBuf, compressed);

    // Central Directory Header (46 bytes + name)
    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014B50, 0);   // signature
    cdh.writeUInt16LE(20, 4);           // version made by
    cdh.writeUInt16LE(20, 6);           // version needed
    cdh.writeUInt16LE(0x0800, 8);       // UTF-8 flag
    cdh.writeUInt16LE(method, 10);
    cdh.writeUInt16LE(dosTime, 12);
    cdh.writeUInt16LE(dosDate, 14);
    cdh.writeUInt32LE(checksum, 16);
    cdh.writeUInt32LE(compressed.length, 20);
    cdh.writeUInt32LE(raw.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);           // extra length
    cdh.writeUInt16LE(0, 32);           // comment length
    cdh.writeUInt16LE(0, 34);           // disk start
    cdh.writeUInt16LE(0, 36);           // internal attrs
    cdh.writeUInt32LE(0, 38);           // external attrs
    cdh.writeUInt32LE(offset, 42);      // local header offset

    centralParts.push(cdh, nameBuf);
    offset += lfh.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054B50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

// ---------------------------------------------------------------------------
// Pure Node.js POSIX ustar TAR + GNU `ar` Writer (for LG webOS .ipk)
// ---------------------------------------------------------------------------
function writeOctal(buf, value, offset, length) {
  const oct = value.toString(8).padStart(length - 1, '0');
  buf.write(oct, offset, length - 1, 'ascii');
  buf[offset + length - 1] = 0;
}

function createTarGzBuffer(entries) {
  const blocks = [];
  const mtime = Math.floor(new Date('2026-01-01T00:00:00Z').getTime() / 1000);

  for (const entry of entries) {
    const rawPath = entry.name.replace(/\\/g, '/');
    const isDir = entry.type === 'dir';
    const data = isDir ? Buffer.alloc(0) : entry.data;
    const header = Buffer.alloc(512, 0);

    let name = rawPath;
    let prefix = '';
    if (Buffer.byteLength(name, 'utf8') > 100) {
      const idx = name.lastIndexOf('/');
      if (idx > 0) {
        prefix = name.slice(0, idx);
        name = name.slice(idx + 1);
      }
    }

    header.write(name.slice(0, 100), 0, 'utf8');
    writeOctal(header, isDir ? 0o755 : 0o644, 100, 8);
    writeOctal(header, 0, 108, 8); // uid
    writeOctal(header, 0, 116, 8); // gid
    writeOctal(header, data.length, 124, 12);
    writeOctal(header, mtime, 136, 12);
    header.fill(0x20, 148, 156); // checksum placeholder
    header.write(isDir ? '5' : '0', 156, 'ascii');
    header.write('ustar\0', 257, 'ascii');
    header.write('00', 263, 'ascii');
    if (prefix) {
      header.write(prefix.slice(0, 155), 345, 'utf8');
    }

    let sum = 0;
    for (let i = 0; i < 512; i++) sum += header[i];
    const chk = sum.toString(8).padStart(6, '0');
    header.write(chk, 148, 6, 'ascii');
    header[154] = 0;
    header[155] = 0x20;

    blocks.push(header);
    if (!isDir && data.length > 0) {
      blocks.push(data);
      const rem = data.length % 512;
      if (rem !== 0) {
        blocks.push(Buffer.alloc(512 - rem, 0));
      }
    }
  }

  // Two zero blocks mark end-of-archive
  blocks.push(Buffer.alloc(1024, 0));
  return zlib.gzipSync(Buffer.concat(blocks), { level: 6 });
}

function createArBuffer(members) {
  const parts = [Buffer.from('!<arch>\n', 'ascii')];
  const mtime = Math.floor(new Date('2026-01-01T00:00:00Z').getTime() / 1000);

  for (const m of members) {
    const hdr = Buffer.alloc(60, 0x20);
    hdr.write(m.name.slice(0, 16), 0, 'ascii');
    hdr.write(String(mtime).slice(0, 12), 16, 'ascii');
    hdr.write('0', 28, 'ascii');
    hdr.write('0', 34, 'ascii');
    hdr.write('100644', 40, 'ascii');
    hdr.write(String(m.data.length), 48, 'ascii');
    hdr.write('`\n', 58, 'ascii');

    parts.push(hdr, m.data);
    if (m.data.length % 2 !== 0) {
      parts.push(Buffer.from('\n', 'ascii'));
    }
  }

  return Buffer.concat(parts);
}

// ---------------------------------------------------------------------------
// Filesystem Helpers
// ---------------------------------------------------------------------------
function rmSafe(target) {
  if (fs.existsSync(target)) {
    fs.rmSync(target, { recursive: true, force: true });
  }
}

function copyRecursive(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const item of fs.readdirSync(src)) {
      copyRecursive(path.join(src, item), path.join(dest, item));
    }
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}

function collectFiles(dirPath, basePrefix = '', excludeDirs = null) {
  const out = [];
  if (!fs.existsSync(dirPath)) return out;
  for (const item of fs.readdirSync(dirPath).sort()) {
    const full = path.join(dirPath, item);
    const rel = basePrefix ? `${basePrefix}/${item}` : item;
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      if (excludeDirs && excludeDirs.has(item)) continue;
      out.push(...collectFiles(full, rel, excludeDirs));
    } else {
      out.push({ name: rel, data: fs.readFileSync(full) });
    }
  }
  return out;
}

function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  return `${(kb / 1024).toFixed(2)} MB`;
}

// ---------------------------------------------------------------------------
// Build Pipeline
// ---------------------------------------------------------------------------
function main() {
  const summary = [];
  fs.mkdirSync(DIST, { recursive: true });

  // 1. Assemble dist/web/
  rmSafe(DIST_WEB);
  fs.mkdirSync(DIST_WEB, { recursive: true });
  const copied = [];
  const missing = [];
  for (const entry of WEB_ENTRIES) {
    const src = path.join(ROOT, entry);
    if (fs.existsSync(src)) {
      copyRecursive(src, path.join(DIST_WEB, entry));
      copied.push(entry);
    } else {
      missing.push(entry);
    }
  }
  const webFiles = collectFiles(DIST_WEB);
  const webTotalBytes = webFiles.reduce((acc, f) => acc + f.data.length, 0);
  summary.push({
    target: 'dist/web/',
    detail: `${webFiles.length} files (${copied.length} roots copied${missing.length ? `, missing: ${missing.join(', ')}` : ''})`,
    size: formatSize(webTotalBytes),
  });

  // 2. Samsung Tizen (.wgt = ZIP of dist/web/ + config.xml + root icon.png)
  const tizenEntries = [...webFiles];
  if (fs.existsSync(TIZEN_CONFIG)) {
    tizenEntries.push({ name: 'config.xml', data: fs.readFileSync(TIZEN_CONFIG) });
  }
  const tizenIconPath = path.join(ASSETS_ICONS, 'tizen-icon-117.png');
  if (fs.existsSync(tizenIconPath)) {
    tizenEntries.push({ name: 'icon.png', data: fs.readFileSync(tizenIconPath) });
  }
  const tizenBuf = createZipBuffer(tizenEntries);
  const tizenOut = path.join(DIST, 'atelier-score-tizen.wgt');
  fs.writeFileSync(tizenOut, tizenBuf);
  summary.push({
    target: 'dist/atelier-score-tizen.wgt',
    detail: `${tizenEntries.length} entries`,
    size: formatSize(tizenBuf.length),
  });

  // 3. Roku SceneGraph (.zip = platforms/roku/ + Roku PNG images under images/)
  const rokuEntries = collectFiles(ROKU_DIR);
  const rokuImages = [
    'roku-poster-fhd-540x405.png',
    'roku-poster-hd-290x218.png',
    'roku-splash-fhd-1920x1080.png',
  ];
  for (const imgName of rokuImages) {
    const imgPath = path.join(ASSETS_ICONS, imgName);
    if (fs.existsSync(imgPath)) {
      rokuEntries.push({ name: `images/${imgName}`, data: fs.readFileSync(imgPath) });
    }
  }
  const rokuBuf = createZipBuffer(rokuEntries);
  const rokuOut = path.join(DIST, 'atelier-score-roku.zip');
  fs.writeFileSync(rokuOut, rokuBuf);
  summary.push({
    target: 'dist/atelier-score-roku.zip',
    detail: `${rokuEntries.length} entries`,
    size: formatSize(rokuBuf.length),
  });

  // 4. LG webOS (.ipk = GNU ar archive: debian-binary, control.tar.gz, data.tar.gz)
  const appId = 'com.atelier.score';
  const appVersion = '1.0.0';
  const appBase = `usr/palm/applications/${appId}`;
  const pkgBase = `usr/palm/packages/${appId}`;

  const appFileEntries = [];
  const nestedDirs = new Set();
  const addDataFile = (relPath, data) => {
    const cleanRel = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const parts = cleanRel.split('/');
    let cur = appBase;
    for (let i = 0; i < parts.length - 1; i++) {
      cur = `${cur}/${parts[i]}`;
      nestedDirs.add(cur);
    }
    appFileEntries.push({ name: `${appBase}/${cleanRel}`, type: 'file', data });
  };

  for (const wf of webFiles) {
    addDataFile(wf.name, wf.data);
  }
  if (fs.existsSync(WEBOS_APPINFO)) {
    addDataFile('appinfo.json', fs.readFileSync(WEBOS_APPINFO));
  }
  const webosIcon80 = path.join(ASSETS_ICONS, 'webos-icon-80.png');
  if (fs.existsSync(webosIcon80)) {
    addDataFile('icon.png', fs.readFileSync(webosIcon80));
  }
  const webosIcon130 = path.join(ASSETS_ICONS, 'webos-large-icon-130.png');
  if (fs.existsSync(webosIcon130)) {
    addDataFile('largeIcon.png', fs.readFileSync(webosIcon130));
  }

  const pkgInfoBuf = Buffer.from(
    JSON.stringify({ id: appId, version: appVersion, app: appId }, null, 2) + '\n',
    'utf8'
  );
  const totalDataBytes =
    appFileEntries.reduce((acc, f) => acc + f.data.length, 0) + pkgInfoBuf.length;

  const controlText = [
    `Package: ${appId}`,
    `Version: ${appVersion}`,
    'Section: misc',
    'Priority: optional',
    'Architecture: all',
    `Installed-Size: ${totalDataBytes}`,
    'Maintainer: N/A <nobody@example.com>',
    'Description: This is a webOS application.',
    'webOS-Package-Format-Version: 2',
    'webOS-Packager-Version: x.y.x',
    '',
  ].join('\n');

  const controlTarGz = createTarGzBuffer([
    { name: 'control', type: 'file', data: Buffer.from(controlText, 'utf8') },
  ]);

  const dataEntries = [
    { name: 'usr', type: 'dir' },
    { name: 'usr/palm', type: 'dir' },
    { name: 'usr/palm/applications', type: 'dir' },
    { name: appBase, type: 'dir' },
    ...[...nestedDirs].sort().map((d) => ({ name: d, type: 'dir' })),
    { name: 'usr/palm/packages', type: 'dir' },
    { name: pkgBase, type: 'dir' },
    ...appFileEntries,
    { name: `${pkgBase}/packageinfo.json`, type: 'file', data: pkgInfoBuf },
  ];

  const dataTarGz = createTarGzBuffer(dataEntries);
  const ipkBuf = createArBuffer([
    { name: 'debian-binary', data: Buffer.from('2.0\n', 'ascii') },
    { name: 'control.tar.gz', data: controlTarGz },
    { name: 'data.tar.gz', data: dataTarGz },
  ]);
  const webosOut = path.join(DIST, 'atelier-score-webos.ipk');
  fs.writeFileSync(webosOut, ipkBuf);
  summary.push({
    target: 'dist/atelier-score-webos.ipk',
    detail: `${dataEntries.length} tar entries (appId: ${appId})`,
    size: formatSize(ipkBuf.length),
  });

  // 5. Sync dist/web/ -> platforms/android-tv/app/src/main/assets/www/
  rmSafe(ANDROID_WWW);
  fs.mkdirSync(ANDROID_WWW, { recursive: true });
  copyRecursive(DIST_WEB, ANDROID_WWW);
  summary.push({
    target: 'platforms/android-tv/app/src/main/assets/www/',
    detail: `synced ${webFiles.length} files`,
    size: formatSize(webTotalBytes),
  });

  // 6. Populate releases/ with versioned store packages + SHA256SUMS.txt
  fs.mkdirSync(RELEASES, { recursive: true });
  const releaseCopies = [
    [tizenOut, path.join(RELEASES, `AtelierScore-${VERSION}.wgt`)],
    [webosOut, path.join(RELEASES, `com.atelier.score_${VERSION}_all.ipk`)],
    [rokuOut, path.join(RELEASES, `atelier-score-roku-channel-v${VERSION}.zip`)],
  ];
  for (const [src, dst] of releaseCopies) {
    fs.copyFileSync(src, dst);
    summary.push({
      target: `releases/${path.basename(dst)}`,
      detail: 'copied from dist/',
      size: formatSize(fs.statSync(dst).size),
    });
  }

  // releases/atelier-score-web-pwa-v1.0.0.zip (contents of dist/web/)
  const webPwaBuf = createZipBuffer(webFiles);
  const webPwaOut = path.join(RELEASES, `atelier-score-web-pwa-v${VERSION}.zip`);
  fs.writeFileSync(webPwaOut, webPwaBuf);
  summary.push({
    target: `releases/${path.basename(webPwaOut)}`,
    detail: `${webFiles.length} entries`,
    size: formatSize(webPwaBuf.length),
  });

  // releases/atelier-score-android-tv-project-v1.0.0.zip (excluding build/ and .gradle/)
  const androidEntries = collectFiles(ANDROID_DIR, '', new Set(['build', '.gradle']));
  const androidBuf = createZipBuffer(androidEntries);
  const androidOut = path.join(RELEASES, `atelier-score-android-tv-project-v${VERSION}.zip`);
  fs.writeFileSync(androidOut, androidBuf);
  summary.push({
    target: `releases/${path.basename(androidOut)}`,
    detail: `${androidEntries.length} entries`,
    size: formatSize(androidBuf.length),
  });

  // releases/atelier-score-store-kit-v1.0.0.zip (assets/icons + marketing/aso)
  const storeKitEntries = [
    ...collectFiles(ASSETS_ICONS, 'icons'),
    ...collectFiles(MARKETING_ASO, 'aso'),
  ];
  const storeKitBuf = createZipBuffer(storeKitEntries);
  const storeKitOut = path.join(RELEASES, `atelier-score-store-kit-v${VERSION}.zip`);
  fs.writeFileSync(storeKitOut, storeKitBuf);
  summary.push({
    target: `releases/${path.basename(storeKitOut)}`,
    detail: `${storeKitEntries.length} entries`,
    size: formatSize(storeKitBuf.length),
  });

  // releases/SHA256SUMS.txt
  const releaseFiles = fs
    .readdirSync(RELEASES)
    .filter((name) => name !== 'SHA256SUMS.txt' && fs.statSync(path.join(RELEASES, name)).isFile())
    .sort((a, b) => a.toLowerCase().localeCompare(b.toLowerCase()));
  const sumLines = releaseFiles.map((name) => `${sha256File(path.join(RELEASES, name))}  ${name}`);
  fs.writeFileSync(path.join(RELEASES, 'SHA256SUMS.txt'), sumLines.join('\n') + '\n', 'utf8');
  summary.push({
    target: 'releases/SHA256SUMS.txt',
    detail: `${sumLines.length} entries`,
    size: formatSize(fs.statSync(path.join(RELEASES, 'SHA256SUMS.txt')).size),
  });

  console.log('\nAtelier Score — Multi-Platform Packaging Summary');
  console.log('------------------------------------------------------------------------');
  for (const row of summary) {
    console.log(`  [OK] ${row.target}`);
    console.log(`       ${row.detail}  |  ${row.size}`);
  }
  console.log('------------------------------------------------------------------------\n');
}

main();
