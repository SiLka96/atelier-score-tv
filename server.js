'use strict';

const http = require('node:http');
const crypto = require('node:crypto');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

const AtelierRules = require('./js/rules-engine.js');

const WS_MAGIC_GUID = '258EAFA5-E914-47DA-95C5-C5AB0DC85B11';
const MAX_BODY_BYTES = 256 * 1024; // 256 KB
const MAX_WS_CLIENTS = 32;
const MAX_SSE_CLIENTS = 32;
const PIN_RATE_LIMIT_MAX = 5;
const PIN_RATE_LIMIT_LOCKOUT_MS = 60 * 1000;
const SERVER_VERSION = '1.0.0';
const TICK_INTERVAL_MS = 250;

const ALLOWED_TOP_FILES = new Set([
  'index.html',
  'remote.html',
  'about.html',
  'install.html',
  'privacy.html',
  'terms.html',
  'manifest.webmanifest',
  'sw.js'
]);

const ALLOWED_PREFIXES = ['/css/', '/js/', '/assets/'];

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8'
};

function getLocalIPv4() {
  const nets = os.networkInterfaces();
  const candidates = [];
  for (const name of Object.keys(nets)) {
    const entries = nets[name] || [];
    for (const info of entries) {
      if (info && info.family === 'IPv4' && !info.internal && info.address) {
        candidates.push(info.address);
      }
    }
  }
  // Prefer typical LAN ranges first
  const preferred = candidates.find(function (ip) {
    return ip.startsWith('192.168.') || ip.startsWith('10.') || /^172\.(1[6-9]|2\d|3[01])\./.test(ip);
  });
  return preferred || candidates[0] || '127.0.0.1';
}

function isLoopbackAddress(addr) {
  if (!addr) return false;
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function constantTimeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function setSecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' ws: wss:"
  );
}

function sendJson(res, statusCode, data, extraHeaders) {
  setSecurityHeaders(res);
  const body = JSON.stringify(data);
  res.writeHead(statusCode, Object.assign({
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body)
  }, extraHeaders || {}));
  res.end(body);
}

function readJsonBody(req, maxBytes) {
  return new Promise(function (resolve, reject) {
    let total = 0;
    const chunks = [];
    let aborted = false;

    req.on('data', function (chunk) {
      if (aborted) return;
      total += chunk.length;
      if (total > maxBytes) {
        aborted = true;
        const err = new Error('PAYLOAD_TOO_LARGE');
        err.statusCode = 413;
        reject(err);
        req.resume();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', function () {
      if (aborted) return;
      if (total === 0) {
        resolve({});
        return;
      }
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(JSON.parse(text));
      } catch (e) {
        const err = new Error('INVALID_JSON');
        err.statusCode = 400;
        reject(err);
      }
    });

    req.on('error', function (err) {
      if (!aborted) {
        aborted = true;
        reject(err);
      }
    });
  });
}

function compactState(state) {
  const out = Object.assign({}, state);
  out.undoCount = Array.isArray(state.undoStack) ? state.undoStack.length : 0;
  delete out.undoStack;
  return out;
}

// ---- RFC 6455 WebSocket Frame Helpers ----

function encodeWsFrame(payload, opcode) {
  const op = opcode === undefined ? 0x1 : opcode;
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
  const len = data.length;
  let header;

  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | (op & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | (op & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | (op & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }

  return Buffer.concat([header, data]);
}

function tryDecodeWsFrame(buffer) {
  if (buffer.length < 2) return null;

  const firstByte = buffer[0];
  const secondByte = buffer[1];
  const opcode = firstByte & 0x0f;
  const isMasked = (secondByte & 0x80) !== 0;
  let payloadLen = secondByte & 0x7f;
  let offset = 2;

  if (payloadLen === 126) {
    if (buffer.length < 4) return null;
    payloadLen = buffer.readUInt16BE(2);
    offset = 4;
  } else if (payloadLen === 127) {
    if (buffer.length < 10) return null;
    const bigLen = buffer.readBigUInt64BE(2);
    if (bigLen > BigInt(MAX_BODY_BYTES * 2)) {
      return { error: 'FRAME_TOO_LARGE' };
    }
    payloadLen = Number(bigLen);
    offset = 10;
  }

  if (payloadLen > MAX_BODY_BYTES * 2) {
    return { error: 'FRAME_TOO_LARGE' };
  }

  const maskLen = isMasked ? 4 : 0;
  const frameTotal = offset + maskLen + payloadLen;
  if (buffer.length < frameTotal) return null;

  let maskKey = null;
  if (isMasked) {
    maskKey = buffer.subarray(offset, offset + 4);
    offset += 4;
  }

  const rawPayload = buffer.subarray(offset, offset + payloadLen);
  const payload = Buffer.alloc(payloadLen);
  if (isMasked && maskKey) {
    for (let i = 0; i < payloadLen; i++) {
      payload[i] = rawPayload[i] ^ maskKey[i % 4];
    }
  } else {
    rawPayload.copy(payload);
  }

  return {
    opcode: opcode,
    payload: payload,
    bytesConsumed: frameTotal
  };
}

function createAtelierServer(options) {
  const opts = options || {};
  const rootDir = path.resolve(opts.rootDir || __dirname);

  let state = opts.initialState
    ? JSON.parse(JSON.stringify(opts.initialState))
    : AtelierRules.createInitialState();

  let pinEnabled = Boolean(opts.pinEnabled);
  let matchPin = (typeof opts.pin === 'string' && /^\d{4}$/.test(opts.pin)) ? opts.pin : null;
  if (pinEnabled && !matchPin) {
    pinEnabled = false;
  }

  const wsClients = new Set();
  const sseClients = new Set();
  const activeSockets = new Set();
  const pinFailures = new Map(); // ip -> { count, lockedUntil }
  let lastTickAt = Date.now();
  let tickTimer = null;
  let sseKeepaliveTimer = null;

  function checkPinRateLimit(ip) {
    const now = Date.now();
    const rec = pinFailures.get(ip);
    if (rec && rec.lockedUntil > now) {
      return Math.max(1, Math.ceil((rec.lockedUntil - now) / 1000));
    }
    return 0;
  }

  function recordPinFailure(ip) {
    const now = Date.now();
    const rec = pinFailures.get(ip) || { count: 0, lockedUntil: 0 };
    rec.count += 1;
    if (rec.count >= PIN_RATE_LIMIT_MAX) {
      rec.lockedUntil = now + PIN_RATE_LIMIT_LOCKOUT_MS;
      rec.count = 0;
      pinFailures.set(ip, rec);
      return Math.ceil(PIN_RATE_LIMIT_LOCKOUT_MS / 1000);
    }
    pinFailures.set(ip, rec);
    return 0;
  }

  function clearPinFailures(ip) {
    pinFailures.delete(ip);
  }

  function isPinActive() {
    return Boolean(pinEnabled && matchPin);
  }

  function verifyPin(candidate) {
    if (!isPinActive()) return { ok: true };
    if (candidate === undefined || candidate === null || String(candidate).trim() === '') {
      return { ok: false, error: 'PIN_REQUIRED' };
    }
    if (!constantTimeEqual(String(candidate).trim(), matchPin)) {
      return { ok: false, error: 'INVALID_PIN' };
    }
    return { ok: true };
  }

  function buildPayload(effects) {
    return {
      type: 'state',
      state: compactState(state),
      effects: Array.isArray(effects) ? effects : [],
      pinRequired: isPinActive(),
      serverTime: Date.now()
    };
  }

  function sendWs(socket, obj) {
    if (!socket || socket.destroyed || !socket.writable) return;
    try {
      const frame = encodeWsFrame(JSON.stringify(obj), 0x1);
      socket.write(frame);
    } catch (e) {
      wsClients.delete(socket);
    }
  }

  function broadcast(effects) {
    const payload = buildPayload(effects);
    const json = JSON.stringify(payload);
    const wsFrame = encodeWsFrame(json, 0x1);
    const sseChunk = 'event: state\ndata: ' + json + '\n\n';

    for (const socket of wsClients) {
      if (socket.destroyed || !socket.writable) {
        wsClients.delete(socket);
        continue;
      }
      try {
        socket.write(wsFrame);
      } catch (e) {
        wsClients.delete(socket);
      }
    }

    for (const res of sseClients) {
      if (res.destroyed || res.writableEnded) {
        sseClients.delete(res);
        continue;
      }
      try {
        res.write(sseChunk);
      } catch (e) {
        sseClients.delete(res);
      }
    }
  }

  function isAnyTimerActive() {
    return Boolean(
      (state.meta && state.meta.demo && state.meta.demo.active) ||
      (state.basketball && state.basketball.running) ||
      (state.team && state.team.running) ||
      (state.hiit && state.hiit.running) ||
      (state.poker && state.poker.running)
    );
  }

  function startTimers() {
    lastTickAt = Date.now();
    tickTimer = setInterval(function () {
      const now = Date.now();
      const dt = Math.max(0, Math.min(2000, now - lastTickAt));
      lastTickAt = now;
      if (!isAnyTimerActive()) return;
      const result = AtelierRules.tick(state, dt);
      state = result.state;
      broadcast(result.effects);
    }, TICK_INTERVAL_MS);
    if (tickTimer.unref) tickTimer.unref();

    sseKeepaliveTimer = setInterval(function () {
      for (const res of sseClients) {
        if (res.destroyed || res.writableEnded) {
          sseClients.delete(res);
          continue;
        }
        try {
          res.write(': keepalive\n\n');
        } catch (e) {
          sseClients.delete(res);
        }
      }
    }, 25000);
    if (sseKeepaliveTimer.unref) sseKeepaliveTimer.unref();
  }

  function stopTimers() {
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
    if (sseKeepaliveTimer) {
      clearInterval(sseKeepaliveTimer);
      sseKeepaliveTimer = null;
    }
  }

  function resolveStaticFile(pathname) {
    let decoded;
    try {
      decoded = decodeURIComponent(pathname);
    } catch (e) {
      return null;
    }

    if (decoded.indexOf('\0') !== -1) return null;

    if (decoded === '/' || decoded === '') {
      decoded = '/index.html';
    } else if (decoded === '/remote' || decoded === '/remote/' || decoded === '/spectator' || decoded === '/spectator/') {
      decoded = '/remote.html';
    }

    const normalized = path.posix.normalize(decoded);
    if (!normalized.startsWith('/') || normalized.indexOf('..') !== -1) {
      return null;
    }

    const rel = normalized.slice(1);
    const isTopAllowed = ALLOWED_TOP_FILES.has(rel);
    const isPrefixAllowed = ALLOWED_PREFIXES.some(function (prefix) {
      return normalized.startsWith(prefix);
    });

    if (!isTopAllowed && !isPrefixAllowed) {
      return null;
    }

    const fullPath = path.resolve(rootDir, rel);
    if (fullPath !== rootDir && !fullPath.startsWith(rootDir + path.sep)) {
      return null;
    }

    return fullPath;
  }

  function serveStatic(req, res, pathname) {
    const filePath = resolveStaticFile(pathname);
    if (!filePath) {
      sendJson(res, 404, { error: 'NOT_FOUND' });
      return;
    }

    fs.stat(filePath, function (statErr, stats) {
      if (statErr || !stats.isFile()) {
        sendJson(res, 404, { error: 'NOT_FOUND' });
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';

      setSecurityHeaders(res);
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Length': stats.size,
        'Cache-Control': ext === '.html' || filePath.endsWith('sw.js') ? 'no-cache' : 'public, max-age=300'
      });

      if (req.method === 'HEAD') {
        res.end();
        return;
      }

      const stream = fs.createReadStream(filePath);
      stream.on('error', function () {
        if (!res.headersSent) {
          sendJson(res, 500, { error: 'READ_ERROR' });
        } else {
          res.end();
        }
      });
      stream.pipe(res);
    });
  }

  const server = http.createServer(async function (req, res) {
    setSecurityHeaders(res);

    let urlObj;
    try {
      urlObj = new URL(req.url || '/', 'http://' + (req.headers.host || 'localhost'));
    } catch (e) {
      sendJson(res, 400, { error: 'BAD_REQUEST' });
      return;
    }

    const pathname = urlObj.pathname;
    const method = (req.method || 'GET').toUpperCase();

    // GET /api/info
    if (method === 'GET' && pathname === '/api/info') {
      const addr = server.address();
      const port = (addr && typeof addr === 'object') ? addr.port : (Number(process.env.PORT) || 8787);
      const ip = getLocalIPv4();
      sendJson(res, 200, {
        name: 'atelier · SCORE',
        ip: ip,
        port: port,
        remoteUrl: 'http://' + ip + ':' + port + '/remote',
        spectatorUrl: 'http://' + ip + ':' + port + '/remote?spectator=1',
        pinRequired: isPinActive(),
        pinHint: isPinActive() ? '4-digit PIN enabled' : null,
        clients: wsClients.size + sseClients.size,
        version: SERVER_VERSION
      });
      return;
    }

    // GET /api/state
    if (method === 'GET' && pathname === '/api/state') {
      sendJson(res, 200, {
        state: compactState(state),
        pinRequired: isPinActive(),
        serverTime: Date.now()
      });
      return;
    }

    // GET /api/events (SSE)
    if (method === 'GET' && pathname === '/api/events') {
      if (sseClients.size >= MAX_SSE_CLIENTS) {
        sendJson(res, 503, { error: 'SSE_LIMIT_REACHED' });
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'Connection': 'keep-alive'
      });
      const initialPayload = JSON.stringify(buildPayload([]));
      res.write('event: state\ndata: ' + initialPayload + '\n\n');
      sseClients.add(res);

      const cleanup = function () {
        sseClients.delete(res);
      };
      req.on('close', cleanup);
      res.on('close', cleanup);
      res.on('error', cleanup);
      return;
    }

    // POST /api/pin
    if (method === 'POST' && pathname === '/api/pin') {
      let body;
      try {
        body = await readJsonBody(req, MAX_BODY_BYTES);
      } catch (err) {
        sendJson(res, err.statusCode || 400, { error: err.message });
        return;
      }

      const fromLoopback = isLoopbackAddress(req.socket && req.socket.remoteAddress);
      if (isPinActive() && !fromLoopback) {
        const ip = (req.socket && req.socket.remoteAddress) || 'unknown';
        const lockedSec = checkPinRateLimit(ip);
        if (lockedSec > 0) {
          sendJson(res, 429, { error: 'RATE_LIMITED', retryAfter: lockedSec }, { 'Retry-After': String(lockedSec) });
          return;
        }
        const providedCurrent = req.headers['x-match-pin'] || body.currentPin || body.pin;
        const authCheck = verifyPin(providedCurrent);
        if (!authCheck.ok) {
          const retryAfter = recordPinFailure(ip);
          if (retryAfter > 0) {
            sendJson(res, 429, { error: 'RATE_LIMITED', retryAfter: retryAfter }, { 'Retry-After': String(retryAfter) });
            return;
          }
          sendJson(res, 401, { error: authCheck.error });
          return;
        }
        clearPinFailures(ip);
      }

      const enable = Boolean(body.enabled);
      if (enable) {
        const newPin = body.pin !== undefined ? String(body.pin).trim() : '';
        if (!/^\d{4}$/.test(newPin)) {
          sendJson(res, 400, { error: 'INVALID_PIN_FORMAT' });
          return;
        }
        pinEnabled = true;
        matchPin = newPin;
      } else {
        pinEnabled = false;
        matchPin = null;
      }

      broadcast([]);
      sendJson(res, 200, {
        ok: true,
        pinRequired: isPinActive()
      });
      return;
    }

    // POST /api/action
    if (method === 'POST' && pathname === '/api/action') {
      let body;
      try {
        body = await readJsonBody(req, MAX_BODY_BYTES);
      } catch (err) {
        sendJson(res, err.statusCode || 400, { error: err.message });
        return;
      }

      if (isPinActive()) {
        const ip = (req.socket && req.socket.remoteAddress) || 'unknown';
        const lockedSec = checkPinRateLimit(ip);
        if (lockedSec > 0) {
          sendJson(res, 429, { error: 'RATE_LIMITED', retryAfter: lockedSec }, { 'Retry-After': String(lockedSec) });
          return;
        }
        const headerPin = req.headers['x-match-pin'];
        const candidatePin = headerPin !== undefined ? headerPin : body.pin;
        const authCheck = verifyPin(candidatePin);
        if (!authCheck.ok) {
          const retryAfter = recordPinFailure(ip);
          if (retryAfter > 0) {
            sendJson(res, 429, { error: 'RATE_LIMITED', retryAfter: retryAfter }, { 'Retry-After': String(retryAfter) });
            return;
          }
          sendJson(res, 401, { error: authCheck.error });
          return;
        }
        clearPinFailures(ip);
      }

      const action = (body && typeof body.action === 'object' && body.action !== null) ? body.action : body;
      if (!action || typeof action.type !== 'string') {
        sendJson(res, 400, { error: 'INVALID_ACTION' });
        return;
      }

      const result = AtelierRules.applyAction(state, action);
      state = result.state;
      broadcast(result.effects);

      sendJson(res, 200, {
        ok: true,
        state: compactState(state),
        effects: result.effects
      });
      return;
    }

    // Static assets
    if (method === 'GET' || method === 'HEAD') {
      serveStatic(req, res, pathname);
      return;
    }

    sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED' });
  });

  // ---- RFC 6455 WebSocket Upgrade Handler ----
  server.on('upgrade', function (req, socket) {
    let urlObj;
    try {
      urlObj = new URL(req.url || '/', 'http://' + (req.headers.host || 'localhost'));
    } catch (e) {
      socket.destroy();
      return;
    }

    if (urlObj.pathname !== '/ws') {
      socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const originHeader = req.headers.origin;
    if (originHeader) {
      let originHost = null;
      try {
        originHost = new URL(originHeader).host;
      } catch (e) {
        originHost = null;
      }
      if (!originHost || originHost.toLowerCase() !== String(req.headers.host || '').toLowerCase()) {
        socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
    }

    if (wsClients.size >= MAX_WS_CLIENTS) {
      socket.write('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const upgrade = String(req.headers.upgrade || '').toLowerCase();
    const key = req.headers['sec-websocket-key'];
    if (upgrade !== 'websocket' || !key) {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const acceptKey = crypto
      .createHash('sha1')
      .update(key + WS_MAGIC_GUID)
      .digest('base64');

    const headers = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      'Sec-WebSocket-Accept: ' + acceptKey,
      '',
      ''
    ];
    socket.write(headers.join('\r\n'));

    const isSpectator = urlObj.searchParams.get('role') === 'spectator';
    socket.isSpectator = isSpectator;
    wsClients.add(socket);
    sendWs(socket, buildPayload([]));

    let recvBuffer = Buffer.alloc(0);

    socket.on('data', function (chunk) {
      recvBuffer = Buffer.concat([recvBuffer, chunk]);

      while (recvBuffer.length >= 2) {
        const frame = tryDecodeWsFrame(recvBuffer);
        if (!frame) break;

        if (frame.error) {
          try {
            socket.write(encodeWsFrame(Buffer.alloc(0), 0x8));
          } catch (e) {}
          socket.end();
          return;
        }

        recvBuffer = recvBuffer.subarray(frame.bytesConsumed);

        if (frame.opcode === 0x8) {
          // Close frame
          try {
            socket.write(encodeWsFrame(Buffer.alloc(0), 0x8));
          } catch (e) {}
          socket.end();
          wsClients.delete(socket);
          return;
        } else if (frame.opcode === 0x9) {
          // Ping -> Pong
          try {
            socket.write(encodeWsFrame(frame.payload, 0xA));
          } catch (e) {}
        } else if (frame.opcode === 0xA) {
          // Pong ignored
        } else if (frame.opcode === 0x1) {
          let msg;
          try {
            msg = JSON.parse(frame.payload.toString('utf8'));
          } catch (e) {
            sendWs(socket, { type: 'error', error: 'INVALID_JSON' });
            continue;
          }

          if (!msg || typeof msg !== 'object') continue;

          if (msg.type === 'ping') {
            sendWs(socket, { type: 'pong', serverTime: Date.now() });
          } else if (msg.type === 'action') {
            if (socket.isSpectator) {
              sendWs(socket, { type: 'error', error: 'SPECTATOR_READ_ONLY' });
              continue;
            }
            if (isPinActive()) {
              const authCheck = verifyPin(msg.pin);
              if (!authCheck.ok) {
                sendWs(socket, { type: 'error', error: authCheck.error });
                continue;
              }
            }
            if (msg.action && typeof msg.action.type === 'string') {
              const result = AtelierRules.applyAction(state, msg.action);
              state = result.state;
              broadcast(result.effects);
            } else {
              sendWs(socket, { type: 'error', error: 'INVALID_ACTION' });
            }
          }
        }
      }
    });

    const cleanup = function () {
      wsClients.delete(socket);
    };
    socket.on('close', cleanup);
    socket.on('end', cleanup);
    socket.on('error', cleanup);
  });

  startTimers();

  server.on('connection', function (sock) {
    activeSockets.add(sock);
    sock.on('close', function () {
      activeSockets.delete(sock);
    });
  });

  const origClose = server.close.bind(server);
  server.close = function (cb) {
    stopTimers();
    for (const res of sseClients) {
      try {
        res.end();
      } catch (e) {}
    }
    sseClients.clear();

    for (const socket of wsClients) {
      try {
        socket.destroy();
      } catch (e) {}
    }
    wsClients.clear();

    for (const sock of activeSockets) {
      try {
        sock.destroy();
      } catch (e) {}
    }
    activeSockets.clear();

    if (typeof server.closeAllConnections === 'function') {
      try {
        server.closeAllConnections();
      } catch (e) {}
    }

    return origClose(cb);
  };

  return server;
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 8787;
  const host = process.env.HOST || '0.0.0.0';
  const pin = process.env.MATCH_PIN || null;
  const server = createAtelierServer({
    pinEnabled: Boolean(pin),
    pin: pin
  });

  server.listen(port, host, function () {
    const ip = getLocalIPv4();
    console.log('');
    console.log('  atelier · SCORE  — Local Wi-Fi Server');
    console.log('  ─────────────────────────────────────────────');
    console.log('  TV Display : http://' + ip + ':' + port + '/');
    console.log('  Remote Pad : http://' + ip + ':' + port + '/remote');
    console.log('  Match PIN  : ' + (pin ? 'ENABLED (4-digit)' : 'OFF (set MATCH_PIN=1234 to enable)'));
    console.log('  Local      : http://localhost:' + port + '/');
    console.log('');
  });
}

module.exports = {
  createAtelierServer: createAtelierServer,
  getLocalIPv4: getLocalIPv4
};
