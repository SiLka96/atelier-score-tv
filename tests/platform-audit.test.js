'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

function readText(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function readBuf(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath));
}

describe('Relative Paths & Zero-Tracker Audit', () => {
  const webFiles = [
    'index.html',
    'remote.html',
    'about.html',
    'install.html',
    'privacy.html',
    'terms.html',
    'manifest.webmanifest',
    'sw.js'
  ];

  it('no external CDN script/stylesheet links and no root-absolute /css/, /js/, /assets/ paths', () => {
    for (const file of webFiles) {
      const content = readText(file);

      // No external CDN scripts or stylesheets
      assert.ok(
        !/<(script|link)[^>]+(src|href)=["']https?:\/\//i.test(content),
        `External CDN script/link found in ${file}`
      );

      // No root-absolute asset references
      assert.ok(
        !/["']\/(css|js|assets)\//i.test(content),
        `Root-absolute /css|/js|/assets path found in ${file}`
      );
    }
  });

  it('index.html and remote.html use explicit ./ relative paths', () => {
    const indexHtml = readText('index.html');
    const remoteHtml = readText('remote.html');
    assert.ok(indexHtml.includes('./css/atelier.css'));
    assert.ok(indexHtml.includes('./js/rules-engine.js'));
    assert.ok(remoteHtml.includes('./css/remote.css'));
    assert.ok(remoteHtml.includes('./js/remote-app.js'));
  });
});

describe('Atelier Design Tokens Audit', () => {
  it('css/atelier.css and css/remote.css include core Atelier tokens and tabular-nums', () => {
    const atelierCss = readText('css/atelier.css');
    const remoteCss = readText('css/remote.css');
    const requiredTokens = [
      '#EAE7E1',
      '#FAF8F5',
      '#262523',
      '#1C1B19',
      '#2C2A26',
      '#EFECE6',
      '#A9814D',
      '#D4B483',
      'tabular-nums'
    ];

    for (const token of requiredTokens) {
      assert.ok(
        atelierCss.toUpperCase().includes(token.toUpperCase()),
        `Missing token ${token} in css/atelier.css`
      );
      assert.ok(
        remoteCss.toUpperCase().includes(token.toUpperCase()),
        `Missing token ${token} in css/remote.css`
      );
    }
  });
});

describe('10-Foot TV Navigation & Audio Synth Audit', () => {
  it('supports Tizen 10009 Return and webOS 461 Back keys', () => {
    const spatialNav = readText('js/spatial-nav.js');
    assert.ok(spatialNav.includes('10009'), 'Missing Tizen Return key 10009');
    assert.ok(spatialNav.includes('461'), 'Missing webOS Back key 461');
  });

  it('enforces repeat(4, 1fr) home row and repeat(3, 1fr) 20-presets grid', () => {
    const atelierCss = readText('css/atelier.css');
    assert.ok(atelierCss.includes('repeat(4, 1fr)'), 'Missing repeat(4, 1fr) home row');
    assert.ok(atelierCss.includes('repeat(3, 1fr)'), 'Missing repeat(3, 1fr) 20-presets grid');
  });

  it('exposes WebAudio offline synth methods', () => {
    const AudioEngine = require('../js/audio-engine.js');
    for (const method of ['unlock', 'play', 'playGong', 'playSiren', 'playWhistle', 'playPip', 'playBell', 'setVolume', 'getVolume']) {
      assert.equal(typeof AudioEngine[method], 'function', `Missing AtelierAudio.${method}`);
    }
  });
});

describe('PNG Assets Audit (assets/icons/)', () => {
  const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const expectedSizes = {
    'android-tv-banner-320x180.png': [320, 180],
    'apple-touch-icon-180.png': [180, 180],
    'favicon-64.png': [64, 64],
    'icon-192.png': [192, 192],
    'icon-512.png': [512, 512],
    'roku-poster-fhd-540x405.png': [540, 405],
    'roku-poster-hd-290x218.png': [290, 218],
    'roku-splash-fhd-1920x1080.png': [1920, 1080],
    'store-feature-1024x500.png': [1024, 500],
    'tizen-icon-117.png': [117, 117],
    'tvos-topshelf-1920x720.png': [1920, 720],
    'webos-icon-80.png': [80, 80],
    'webos-large-icon-130.png': [130, 130]
  };

  it('contains 13+ valid PNG files with correct magic bytes and exact IHDR dimensions', () => {
    const dir = path.join(ROOT, 'assets', 'icons');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.png'));
    assert.ok(files.length >= 13, `Expected >= 13 PNG icons, found ${files.length}`);

    for (const [file, [expW, expH]] of Object.entries(expectedSizes)) {
      const buf = readBuf(path.join('assets', 'icons', file));
      assert.ok(buf.length > 24, `PNG file too small: ${file}`);
      assert.deepEqual(buf.subarray(0, 8), PNG_MAGIC, `Invalid PNG magic bytes in ${file}`);
      assert.equal(buf.subarray(12, 16).toString('ascii'), 'IHDR', `Missing IHDR chunk in ${file}`);
      const w = buf.readUInt32BE(16);
      const h = buf.readUInt32BE(20);
      assert.equal(w, expW, `Width mismatch for ${file}: expected ${expW}, got ${w}`);
      assert.equal(h, expH, `Height mismatch for ${file}: expected ${expH}, got ${h}`);
    }
  });
});

describe('Multi-Platform Packaging & ASO Audit', () => {
  it('dist/web/ contains core packaged web files', () => {
    for (const f of ['index.html', 'remote.html', 'sw.js', 'manifest.webmanifest', 'css/atelier.css', 'js/rules-engine.js']) {
      const full = path.join(ROOT, 'dist', 'web', f);
      assert.ok(fs.existsSync(full), `Missing dist/web/${f}`);
      assert.ok(fs.statSync(full).size > 0, `Empty dist/web/${f}`);
    }
  });

  it('Tizen .wgt and Roku .zip have PK zip magic bytes; webOS .ipk has !<arch>\\n ar magic bytes', () => {
    const wgt = readBuf('dist/atelier-score-tizen.wgt');
    assert.equal(wgt.subarray(0, 2).toString('ascii'), 'PK', 'Tizen .wgt must be a ZIP archive');

    const roku = readBuf('dist/atelier-score-roku.zip');
    assert.equal(roku.subarray(0, 2).toString('ascii'), 'PK', 'Roku .zip must be a ZIP archive');

    const ipk = readBuf('dist/atelier-score-webos.ipk');
    assert.equal(ipk.subarray(0, 8).toString('ascii'), '!<arch>\n', 'webOS .ipk must be a GNU ar archive');
  });

  it('Android TV contains compileSdk = 35, billing-ktx:7.1.1, LocalRemoteServer.kt, AtelierClockDreamService.kt', () => {
    const gradle = readText('platforms/android-tv/app/build.gradle.kts');
    assert.ok(gradle.includes('compileSdk = 35'), 'Missing compileSdk = 35');
    assert.ok(gradle.includes('billing-ktx:7.1.1'), 'Missing billing-ktx:7.1.1');

    const srcBase = path.join(ROOT, 'platforms', 'android-tv', 'app', 'src', 'main', 'java');
    function findFiles(dir) {
      let out = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, entry.name);
        if (entry.isDirectory()) out = out.concat(findFiles(p));
        else out.push(entry.name);
      }
      return out;
    }
    const ktFiles = findFiles(srcBase);
    assert.ok(ktFiles.includes('LocalRemoteServer.kt'), 'Missing LocalRemoteServer.kt');
    assert.ok(ktFiles.includes('AtelierClockDreamService.kt'), 'Missing AtelierClockDreamService.kt');
  });

  it('releases/ contains all 6 archives + SHA256SUMS.txt (hashes match, zero tvOS)', () => {
    const releasesDir = path.join(ROOT, 'releases');
    const expectedArchives = [
      'AtelierScore-1.0.0.wgt',
      'com.atelier.score_1.0.0_all.ipk',
      'atelier-score-roku-channel-v1.0.0.zip',
      'atelier-score-web-pwa-v1.0.0.zip',
      'atelier-score-android-tv-project-v1.0.0.zip',
      'atelier-score-store-kit-v1.0.0.zip'
    ];
    for (const name of expectedArchives) {
      const full = path.join(releasesDir, name);
      assert.ok(fs.existsSync(full), `Missing release archive: releases/${name}`);
      assert.ok(fs.statSync(full).size > 0, `Empty release archive: releases/${name}`);
    }

    const releaseFiles = fs.readdirSync(releasesDir)
      .filter((name) => name !== 'SHA256SUMS.txt' && fs.statSync(path.join(releasesDir, name)).isFile());
    const tvosFiles = releaseFiles.filter((name) => /tvos/i.test(name));
    assert.deepEqual(tvosFiles, [], `Unexpected tvOS file(s) in releases/: ${tvosFiles.join(', ')}`);

    const sumsPath = path.join(releasesDir, 'SHA256SUMS.txt');
    assert.ok(fs.existsSync(sumsPath), 'Missing releases/SHA256SUMS.txt');
    const lines = fs.readFileSync(sumsPath, 'utf8')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    assert.ok(lines.length >= expectedArchives.length, 'SHA256SUMS.txt has fewer entries than expected');

    const listed = new Set();
    for (const line of lines) {
      assert.equal(/tvos/i.test(line), false, `Unexpected tvOS entry in SHA256SUMS.txt: ${line}`);
      const m = /^([a-f0-9]{64})\s+\*?(.+)$/i.exec(line);
      assert.ok(m, `Malformed SHA256SUMS.txt line: ${line}`);
      const expectedHash = m[1].toLowerCase();
      const fileName = m[2].trim();
      const full = path.join(releasesDir, fileName);
      assert.ok(fs.existsSync(full), `Missing file referenced in SHA256SUMS.txt: ${fileName}`);
      const actualHash = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex').toLowerCase();
      assert.equal(actualHash, expectedHash, `SHA-256 mismatch for ${fileName}`);
      listed.add(fileName);
    }
    for (const fileName of releaseFiles) {
      assert.ok(listed.has(fileName), `Release file missing from SHA256SUMS.txt: ${fileName}`);
    }
  });

  it('local WOFF2 fonts (inter-latin.woff2, inter-cyrillic.woff2) exist in assets/fonts/ with wOF2 magic', () => {
    const WOFF2_MAGIC = Buffer.from([0x77, 0x4f, 0x46, 0x32]);
    for (const fontName of ['inter-latin.woff2', 'inter-cyrillic.woff2']) {
      const fontPath = path.join(ROOT, 'assets', 'fonts', fontName);
      assert.ok(fs.existsSync(fontPath), `Missing font: assets/fonts/${fontName}`);
      const buf = fs.readFileSync(fontPath);
      assert.ok(buf.length > 4, `Font file too small: assets/fonts/${fontName}`);
      assert.deepEqual(buf.subarray(0, 4), WOFF2_MAGIC, `Invalid wOF2 magic for assets/fonts/${fontName}`);
    }
  });

  it('marketing/aso/store-listings-6langs.json contains all 6 locales', () => {
    const data = JSON.parse(readText('marketing/aso/store-listings-6langs.json'));
    const locales = data.locales || data;
    assert.equal(Object.keys(locales).length, 6, 'Expected 6 locales in store-listings-6langs.json');
    for (const lang of ['ru', 'en', 'es', 'de', 'fr', 'pt-BR']) {
      assert.ok(locales[lang], `Missing ASO locale "${lang}"`);
    }
  });

  it('platform manifests strictly belong to Atelier Score (com.atelier.score) with no cross-project bleed', () => {
    const tizenXml = readText('platforms/tizen/config.xml');
    assert.ok(tizenXml.includes('Atelier Score'), 'Tizen config.xml must reference Atelier Score');
    assert.ok(!/signage/i.test(tizenXml), 'Tizen config.xml must not reference Signage');

    const webosJson = readText('platforms/webos/appinfo.json');
    assert.ok(webosJson.includes('com.atelier.score'), 'webOS appinfo.json must use com.atelier.score');
    assert.ok(!/signage/i.test(webosJson), 'webOS appinfo.json must not reference Signage');

    const rokuManifest = readText('platforms/roku/manifest');
    assert.ok(rokuManifest.includes('title=Atelier Score'), 'Roku manifest must use title=Atelier Score');
    assert.ok(!/signage/i.test(rokuManifest), 'Roku manifest must not reference Signage');

    const androidGradle = readText('platforms/android-tv/app/build.gradle.kts');
    assert.ok(androidGradle.includes('com.atelier.score'), 'Android build.gradle.kts must use com.atelier.score');
    assert.ok(!/signage/i.test(androidGradle), 'Android build.gradle.kts must not reference Signage');
  });

  it('SHA-256 asset-drift check: js/, css/, root HTML/manifest/sw match platforms/android-tv/app/src/main/assets/www/', () => {
    const wwwDir = path.join(ROOT, 'platforms', 'android-tv', 'app', 'src', 'main', 'assets', 'www');
    assert.ok(fs.existsSync(wwwDir), 'Missing platforms/android-tv/app/src/main/assets/www');

    function sha256(filePath) {
      return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
    }

    function listRel(dir, baseDir) {
      const out = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...listRel(full, baseDir));
        else if (entry.isFile()) out.push(path.relative(baseDir, full).replace(/\\/g, '/'));
      }
      return out;
    }

    const toCheck = [
      'index.html',
      'remote.html',
      'about.html',
      'install.html',
      'privacy.html',
      'terms.html',
      'manifest.webmanifest',
      'sw.js',
      ...listRel(path.join(ROOT, 'js'), ROOT),
      ...listRel(path.join(ROOT, 'css'), ROOT)
    ];

    const drifts = [];
    for (const rel of toCheck) {
      const srcPath = path.join(ROOT, rel);
      const dstPath = path.join(wwwDir, rel);
      if (!fs.existsSync(dstPath)) {
        drifts.push(`missing in android-tv www: ${rel}`);
      } else if (sha256(srcPath) !== sha256(dstPath)) {
        drifts.push(`hash mismatch: ${rel}`);
      }
    }
    assert.deepEqual(drifts, [], `Asset drift detected:\n  ${drifts.join('\n  ')}`);
  });
});
