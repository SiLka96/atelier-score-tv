'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const crypto = require('node:crypto');

const { createAtelierServer } = require('../server.js');
const AtelierQR = require('../js/qr-generator.js');

function httpRequest(port, options, body) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: options.path || '/',
        method: options.method || 'GET',
        headers: Object.assign({ Connection: 'close' }, options.headers || {}),
        agent: false
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8')
          });
        });
      }
    );
    req.on('error', reject);
    if (body !== undefined) {
      req.write(typeof body === 'string' ? body : JSON.stringify(body));
    }
    req.end();
  });
}

function rawGetRequest(port, rawPath) {
  return new Promise((resolve, reject) => {
    const sock = net.createConnection({ host: '127.0.0.1', port });
    let data = '';
    sock.on('connect', () => {
      sock.write(`GET ${rawPath} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: close\r\n\r\n`);
    });
    sock.on('data', (chunk) => {
      data += chunk.toString('utf8');
    });
    sock.on('end', () => {
      const statusLine = data.split('\r\n')[0] || '';
      const match = statusLine.match(/HTTP\/1\.\d\s+(\d+)/);
      resolve(match ? Number(match[1]) : 0);
    });
    sock.on('error', reject);
  });
}

function encodeClientTextFrame(text) {
  const payload = Buffer.from(text, 'utf8');
  const mask = crypto.randomBytes(4);
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x81;
    header[1] = 0x80 | len;
  } else {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
  }
  const masked = Buffer.alloc(len);
  for (let i = 0; i < len; i++) {
    masked[i] = payload[i] ^ mask[i % 4];
  }
  return Buffer.concat([header, mask, masked]);
}

function decodeServerTextFrame(buf) {
  if (buf.length < 2) return null;
  let len = buf[1] & 0x7f;
  let offset = 2;
  if (len === 126) {
    if (buf.length < 4) return null;
    len = buf.readUInt16BE(2);
    offset = 4;
  } else if (len === 127) {
    if (buf.length < 10) return null;
    len = Number(buf.readBigUInt64BE(2));
    offset = 10;
  }
  if (buf.length < offset + len) return null;
  return {
    text: buf.subarray(offset, offset + len).toString('utf8'),
    bytesConsumed: offset + len
  };
}

describe('Atelier Local Wi-Fi Server & Remote API', () => {
  let server;
  let port;

  before(async () => {
    server = createAtelierServer();
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = server.address().port;
  });

  after(async () => {
    if (server) {
      await new Promise((resolve) => {
        server.close(resolve);
        if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
      });
    }
  });

  it('serves /, /remote, /api/info, /api/state with 200 and required security headers', async () => {
    for (const p of ['/', '/remote', '/api/info', '/api/state']) {
      const res = await httpRequest(port, { path: p });
      assert.equal(res.statusCode, 200, `Expected 200 for ${p}`);
      assert.equal(res.headers['x-content-type-options'], 'nosniff', `Missing nosniff on ${p}`);
      assert.equal(res.headers['referrer-policy'], 'no-referrer', `Missing referrer-policy on ${p}`);
      assert.equal(res.headers['x-frame-options'], 'SAMEORIGIN', `Missing x-frame-options on ${p}`);
    }

    const infoRes = await httpRequest(port, { path: '/api/info' });
    const info = JSON.parse(infoRes.body);
    assert.equal(info.name, 'atelier · SCORE');
    assert.equal(info.port, port);
    assert.equal(typeof info.remoteUrl, 'string');
  });

  it('POST /api/action updates live scoreboard state', async () => {
    const res = await httpRequest(
      port,
      {
        path: '/api/action',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      },
      { action: { type: 'SCORE_POINT', team: 'A' } }
    );
    assert.equal(res.statusCode, 200);
    const data = JSON.parse(res.body);
    assert.equal(data.ok, true);
    assert.equal(data.state.padel.pointIndexA, 1);

    const stateRes = await httpRequest(port, { path: '/api/state' });
    const live = JSON.parse(stateRes.body);
    assert.equal(live.state.padel.pointIndexA, 1);
  });

  it('blocks path traversal and non-allowlisted files with 403/404', async () => {
    const traversalPaths = [
      '/../package.json',
      '/..%2Fpackage.json',
      '/css/../../package.json',
      '/package.json',
      '/server.js'
    ];
    for (const p of traversalPaths) {
      const code = await rawGetRequest(port, p);
      assert.ok(code === 403 || code === 404, `Expected 403/404 for "${p}", got ${code}`);
    }
  });

  it('enforces 4-digit Match PIN on POST /api/action', async () => {
    // Enable PIN 4821
    const enableRes = await httpRequest(
      port,
      {
        path: '/api/pin',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      },
      { enabled: true, pin: '4821' }
    );
    assert.equal(enableRes.statusCode, 200);
    assert.equal(JSON.parse(enableRes.body).pinRequired, true);

    // Without PIN -> 401
    const noPinRes = await httpRequest(
      port,
      {
        path: '/api/action',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      },
      { action: { type: 'SCORE_POINT', team: 'B' } }
    );
    assert.equal(noPinRes.statusCode, 401);

    // Wrong PIN -> 401
    const wrongPinRes = await httpRequest(
      port,
      {
        path: '/api/action',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Match-Pin': '0000' }
      },
      { action: { type: 'SCORE_POINT', team: 'B' } }
    );
    assert.equal(wrongPinRes.statusCode, 401);

    // Valid PIN -> 200
    const okRes = await httpRequest(
      port,
      {
        path: '/api/action',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Match-Pin': '4821' }
      },
      { action: { type: 'SCORE_POINT', team: 'B' } }
    );
    assert.equal(okRes.statusCode, 200);
    assert.equal(JSON.parse(okRes.body).state.padel.pointIndexB, 1);

    // Disable PIN again
    const disableRes = await httpRequest(
      port,
      {
        path: '/api/pin',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Match-Pin': '4821' }
      },
      { enabled: false }
    );
    assert.equal(disableRes.statusCode, 200);
    assert.equal(JSON.parse(disableRes.body).pinRequired, false);
  });

  it('rejects oversized payload (>256KB) with 413', async () => {
    const bigPayload = JSON.stringify({ action: { type: 'SET_TEAM_META', side: 'A', name: 'X'.repeat(270 * 1024) } });
    const res = await httpRequest(
      port,
      {
        path: '/api/action',
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(bigPayload)
        }
      },
      bigPayload
    );
    assert.equal(res.statusCode, 413);
  });

  it('performs RFC 6455 WebSocket /ws handshake and broadcasts live updates', async () => {
    const wsKey = crypto.randomBytes(16).toString('base64');
    const expectedAccept = crypto
      .createHash('sha1')
      .update(wsKey + '258EAFA5-E914-47DA-95C5-C5AB0DC85B11')
      .digest('base64');

    await new Promise((resolve, reject) => {
      const sock = net.createConnection({ host: '127.0.0.1', port });
      let headerDone = false;
      let rawBuf = Buffer.alloc(0);
      let sawInitial = false;
      let sawBroadcast = false;

      const timer = setTimeout(() => {
        sock.destroy();
        reject(new Error('WebSocket test timed out'));
      }, 4000);

      sock.on('connect', () => {
        sock.write(
          [
            'GET /ws HTTP/1.1',
            `Host: 127.0.0.1:${port}`,
            'Upgrade: websocket',
            'Connection: Upgrade',
            `Sec-WebSocket-Key: ${wsKey}`,
            'Sec-WebSocket-Version: 13',
            '',
            ''
          ].join('\r\n')
        );
      });

      sock.on('data', (chunk) => {
        rawBuf = Buffer.concat([rawBuf, chunk]);
        if (!headerDone) {
          const sep = rawBuf.indexOf('\r\n\r\n');
          if (sep === -1) return;
          const headersText = rawBuf.subarray(0, sep).toString('utf8');
          assert.ok(headersText.startsWith('HTTP/1.1 101 '), 'Expected 101 Switching Protocols');
          assert.ok(
            headersText.toLowerCase().includes(`sec-websocket-accept: ${expectedAccept.toLowerCase()}`),
            'Sec-WebSocket-Accept mismatch'
          );
          rawBuf = rawBuf.subarray(sep + 4);
          headerDone = true;
        }

        while (headerDone && rawBuf.length >= 2) {
          const frame = decodeServerTextFrame(rawBuf);
          if (!frame) break;
          rawBuf = rawBuf.subarray(frame.bytesConsumed);
          const msg = JSON.parse(frame.text);
          if (msg.type === 'state' && !sawInitial) {
            sawInitial = true;
            // Trigger an action over WebSocket
            sock.write(
              encodeClientTextFrame(JSON.stringify({ type: 'action', action: { type: 'SCORE_POINT', team: 'A' } }))
            );
          } else if (msg.type === 'state' && sawInitial && !sawBroadcast) {
            if (msg.state.padel.pointIndexA >= 2) {
              sawBroadcast = true;
              clearTimeout(timer);
              sock.destroy();
              resolve();
            }
          }
        }
      });

      sock.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
  });

  it('AtelierQR.encodeMatrix and renderSVG generate valid square QR matrices for LAN URLs', () => {
    const url = 'http://192.168.1.42:8787/remote';
    const matrix = AtelierQR.encodeMatrix(url, 'M');
    assert.ok(Array.isArray(matrix) && matrix.length >= 21, 'QR matrix must be at least 21x21');
    for (const row of matrix) {
      assert.ok(Array.isArray(row));
      assert.equal(row.length, matrix.length, 'QR matrix must be square');
    }

    const svg = AtelierQR.renderSVG(url, { size: 220, ecc: 'M' });
    assert.equal(typeof svg, 'string');
    assert.ok(svg.includes('<svg'), 'Expected <svg output');
    assert.ok(svg.includes('</svg>'), 'Expected closing </svg>');
  });

  it('blocks CSWSH WebSocket upgrade with foreign Origin header (403)', async () => {
    const wsKey = crypto.randomBytes(16).toString('base64');
    const statusCode = await new Promise((resolve, reject) => {
      const sock = net.createConnection({ host: '127.0.0.1', port });
      let data = '';
      sock.on('connect', () => {
        sock.write(
          [
            'GET /ws HTTP/1.1',
            `Host: 127.0.0.1:${port}`,
            'Origin: https://evil.example',
            'Upgrade: websocket',
            'Connection: Upgrade',
            `Sec-WebSocket-Key: ${wsKey}`,
            'Sec-WebSocket-Version: 13',
            '',
            ''
          ].join('\r\n')
        );
      });
      sock.on('data', (chunk) => {
        data += chunk.toString('utf8');
        if (data.includes('\r\n')) {
          const match = data.match(/HTTP\/1\.\d\s+(\d+)/);
          sock.destroy();
          resolve(match ? Number(match[1]) : 0);
        }
      });
      sock.on('end', () => {
        const match = data.match(/HTTP\/1\.\d\s+(\d+)/);
        resolve(match ? Number(match[1]) : 0);
      });
      sock.on('error', reject);
    });
    assert.equal(statusCode, 403, `Expected 403 for foreign WebSocket Origin, got ${statusCode}`);
  });

  it('rate-limits wrong PIN attempts: 4x 401 then 5th -> 429 with Retry-After', async () => {
    // Isolate on a fresh server instance so rate-limit state does not leak
    const rlServer = createAtelierServer();
    await new Promise((resolve) => rlServer.listen(0, '127.0.0.1', resolve));
    const rlPort = rlServer.address().port;
    try {
      const enable = await httpRequest(
        rlPort,
        {
          path: '/api/pin',
          method: 'POST',
          headers: { 'Content-Type': 'application/json' }
        },
        { enabled: true, pin: '7391' }
      );
      assert.equal(enable.statusCode, 200);

      for (let i = 1; i <= 4; i++) {
        const res = await httpRequest(
          rlPort,
          {
            path: '/api/action',
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Match-Pin': '0000' }
          },
          { action: { type: 'SCORE_POINT', team: 'A' } }
        );
        assert.equal(res.statusCode, 401, `Attempt ${i} should return 401, got ${res.statusCode}`);
      }

      const fifth = await httpRequest(
        rlPort,
        {
          path: '/api/action',
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Match-Pin': '0000' }
        },
        { action: { type: 'SCORE_POINT', team: 'A' } }
      );
      assert.equal(fifth.statusCode, 429, `5th attempt should return 429, got ${fifth.statusCode}`);
      assert.ok(fifth.headers['retry-after'], 'Missing Retry-After header on 429');
    } finally {
      await new Promise((resolve) => {
        rlServer.close(resolve);
        if (typeof rlServer.closeAllConnections === 'function') rlServer.closeAllConnections();
      });
    }
  });

  it('/ws?role=spectator connects WITHOUT PIN when Match PIN is active and rejects actions with SPECTATOR_READ_ONLY', async () => {
    const specServer = createAtelierServer();
    await new Promise((resolve) => specServer.listen(0, '127.0.0.1', resolve));
    const specPort = specServer.address().port;
    try {
      const enable = await httpRequest(
        specPort,
        {
          path: '/api/pin',
          method: 'POST',
          headers: { 'Content-Type': 'application/json' }
        },
        { enabled: true, pin: '4821' }
      );
      assert.equal(enable.statusCode, 200);

      const wsKey = crypto.randomBytes(16).toString('base64');
      await new Promise((resolve, reject) => {
        const sock = net.createConnection({ host: '127.0.0.1', port: specPort });
        let headerDone = false;
        let rawBuf = Buffer.alloc(0);
        let sawInitial = false;

        const timer = setTimeout(() => {
          sock.destroy();
          reject(new Error('Spectator WebSocket test timed out'));
        }, 4000);

        sock.on('connect', () => {
          sock.write(
            [
              'GET /ws?role=spectator HTTP/1.1',
              `Host: 127.0.0.1:${specPort}`,
              'Upgrade: websocket',
              'Connection: Upgrade',
              `Sec-WebSocket-Key: ${wsKey}`,
              'Sec-WebSocket-Version: 13',
              '',
              ''
            ].join('\r\n')
          );
        });

        sock.on('data', (chunk) => {
          rawBuf = Buffer.concat([rawBuf, chunk]);
          if (!headerDone) {
            const sep = rawBuf.indexOf('\r\n\r\n');
            if (sep === -1) return;
            const headersText = rawBuf.subarray(0, sep).toString('utf8');
            assert.ok(headersText.startsWith('HTTP/1.1 101 '), 'Spectator must connect with 101 even when PIN is active');
            rawBuf = rawBuf.subarray(sep + 4);
            headerDone = true;
          }

          while (headerDone && rawBuf.length >= 2) {
            const frame = decodeServerTextFrame(rawBuf);
            if (!frame) break;
            rawBuf = rawBuf.subarray(frame.bytesConsumed);
            const msg = JSON.parse(frame.text);
            if (msg.type === 'state' && !sawInitial) {
              sawInitial = true;
              sock.write(
                encodeClientTextFrame(JSON.stringify({ type: 'action', action: { type: 'SCORE_POINT', team: 'A' } }))
              );
            } else if (msg.type === 'error') {
              assert.equal(msg.error, 'SPECTATOR_READ_ONLY');
              clearTimeout(timer);
              sock.destroy();
              resolve();
            }
          }
        });

        sock.on('error', (err) => {
          clearTimeout(timer);
          reject(err);
        });
      });
    } finally {
      await new Promise((resolve) => {
        specServer.close(resolve);
        if (typeof specServer.closeAllConnections === 'function') specServer.closeAllConnections();
      });
    }
  });
});
