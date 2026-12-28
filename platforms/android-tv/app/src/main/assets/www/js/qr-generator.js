(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AtelierQR = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
  'use strict';

  // Pure offline ISO/IEC 18004 QR Code encoder (Byte mode, Versions 1–6, ECC L & M)
  // Zero external dependencies.

  // GF(256) log/exp tables with primitive polynomial 0x11d
  var GF_EXP = new Array(512);
  var GF_LOG = new Array(256);
  (function initGF() {
    var x = 1;
    for (var i = 0; i < 255; i++) {
      GF_EXP[i] = x;
      GF_LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (var j = 255; j < 512; j++) {
      GF_EXP[j] = GF_EXP[j - 255];
    }
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return GF_EXP[GF_LOG[a] + GF_LOG[b]];
  }

  function polyMul(p, q) {
    var res = new Array(p.length + q.length - 1);
    for (var i = 0; i < res.length; i++) res[i] = 0;
    for (var a = 0; a < p.length; a++) {
      for (var b = 0; b < q.length; b++) {
        res[a + b] ^= gfMul(p[a], q[b]);
      }
    }
    return res;
  }

  function rsGeneratorPoly(degree) {
    var g = [1];
    for (var i = 0; i < degree; i++) {
      g = polyMul(g, [1, GF_EXP[i]]);
    }
    return g;
  }

  function rsEncode(data, ecCount) {
    var gen = rsGeneratorPoly(ecCount);
    var msg = data.slice();
    for (var i = 0; i < ecCount; i++) msg.push(0);
    for (var j = 0; j < data.length; j++) {
      var factor = msg[j];
      if (factor !== 0) {
        for (var k = 0; k < gen.length; k++) {
          msg[j + k] ^= gfMul(gen[k], factor);
        }
      }
    }
    return msg.slice(data.length);
  }

  // Version tables (single block or multi-block per ISO 18004)
  // Format: [totalDataCodewords, ecPerBlock, blocksG1, dataPerBlockG1, blocksG2, dataPerBlockG2]
  var VERSION_INFO = {
    M: {
      1: [16, 10, 1, 16, 0, 0],
      2: [28, 16, 1, 28, 0, 0],
      3: [44, 26, 1, 44, 0, 0],
      4: [64, 18, 2, 32, 0, 0],
      5: [86, 24, 2, 43, 0, 0],
      6: [108, 16, 4, 27, 0, 0]
    },
    L: {
      1: [19, 7, 1, 19, 0, 0],
      2: [34, 10, 1, 34, 0, 0],
      3: [55, 15, 1, 55, 0, 0],
      4: [80, 20, 1, 80, 0, 0],
      5: [108, 26, 1, 108, 0, 0],
      6: [136, 18, 2, 68, 0, 0]
    }
  };

  var ALIGN_POS = {
    1: [],
    2: [6, 18],
    3: [6, 22],
    4: [6, 26],
    5: [6, 30],
    6: [6, 34]
  };

  // ECC format indicator bits: L = 01 (1), M = 00 (0)
  var ECC_BITS = { L: 1, M: 0 };

  function stringToUtf8Bytes(str) {
    var bytes = [];
    for (var i = 0; i < str.length; i++) {
      var code = str.charCodeAt(i);
      if (code < 0x80) {
        bytes.push(code);
      } else if (code < 0x800) {
        bytes.push(0xc0 | (code >> 6));
        bytes.push(0x80 | (code & 0x3f));
      } else if (code < 0xd800 || code >= 0xe000) {
        bytes.push(0xe0 | (code >> 12));
        bytes.push(0x80 | ((code >> 6) & 0x3f));
        bytes.push(0x80 | (code & 0x3f));
      } else {
        i++;
        code = 0x10000 + (((code & 0x3ff) << 10) | (str.charCodeAt(i) & 0x3ff));
        bytes.push(0xf0 | (code >> 18));
        bytes.push(0x80 | ((code >> 12) & 0x3f));
        bytes.push(0x80 | ((code >> 6) & 0x3f));
        bytes.push(0x80 | (code & 0x3f));
      }
    }
    return bytes;
  }

  function pickVersion(byteLen, ecc) {
    var tbl = VERSION_INFO[ecc] || VERSION_INFO.M;
    for (var v = 1; v <= 6; v++) {
      // Byte mode header: 4 bits mode + 8 bits length (versions 1–9) = 12 bits
      var capacityBits = tbl[v][0] * 8;
      if (12 + byteLen * 8 <= capacityBits) return v;
    }
    return -1;
  }

  function buildCodewords(bytes, version, ecc) {
    var info = VERSION_INFO[ecc][version];
    var totalData = info[0];
    var ecPerBlock = info[1];
    var g1Blocks = info[2];
    var g1Data = info[3];
    var g2Blocks = info[4];
    var g2Data = info[5];

    var bits = [];
    function pushBits(val, count) {
      for (var i = count - 1; i >= 0; i--) {
        bits.push((val >> i) & 1);
      }
    }

    // Mode 0100 (Byte)
    pushBits(4, 4);
    // Character count (8 bits for versions 1-6)
    pushBits(bytes.length, 8);
    for (var i = 0; i < bytes.length; i++) {
      pushBits(bytes[i], 8);
    }

    var maxBits = totalData * 8;
    var terminator = Math.min(4, maxBits - bits.length);
    for (var t = 0; t < terminator; t++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    var data = [];
    for (var b = 0; b < bits.length; b += 8) {
      var val = 0;
      for (var k = 0; k < 8; k++) val = (val << 1) | bits[b + k];
      data.push(val);
    }

    var pad = [0xec, 0x11];
    var pIdx = 0;
    while (data.length < totalData) {
      data.push(pad[pIdx % 2]);
      pIdx++;
    }

    // Split into blocks and compute RS ECC
    var dataBlocks = [];
    var ecBlocks = [];
    var offset = 0;

    for (var i1 = 0; i1 < g1Blocks; i1++) {
      var blk1 = data.slice(offset, offset + g1Data);
      offset += g1Data;
      dataBlocks.push(blk1);
      ecBlocks.push(rsEncode(blk1, ecPerBlock));
    }
    for (var i2 = 0; i2 < g2Blocks; i2++) {
      var blk2 = data.slice(offset, offset + g2Data);
      offset += g2Data;
      dataBlocks.push(blk2);
      ecBlocks.push(rsEncode(blk2, ecPerBlock));
    }

    // Interleave data codewords
    var out = [];
    var maxDataLen = Math.max(g1Data, g2Data);
    for (var c = 0; c < maxDataLen; c++) {
      for (var bi = 0; bi < dataBlocks.length; bi++) {
        if (c < dataBlocks[bi].length) out.push(dataBlocks[bi][c]);
      }
    }
    // Interleave EC codewords
    for (var e = 0; e < ecPerBlock; e++) {
      for (var bj = 0; bj < ecBlocks.length; bj++) {
        out.push(ecBlocks[bj][e]);
      }
    }
    return out;
  }

  function formatInfoBits(ecc, mask) {
    var data = ((ECC_BITS[ecc] << 3) | mask) << 10;
    var rem = data;
    var gen = 0x537;
    for (var i = 14; i >= 10; i--) {
      if ((rem >> i) & 1) {
        rem ^= gen << (i - 10);
      }
    }
    return ((data | rem) ^ 0x5412) & 0x7fff;
  }

  function createMatrix(size) {
    var m = new Array(size);
    for (var y = 0; y < size; y++) {
      m[y] = new Array(size);
      for (var x = 0; x < size; x++) m[y][x] = null;
    }
    return m;
  }

  function placeFinder(m, isFunc, ox, oy) {
    var size = m.length;
    for (var dy = -1; dy <= 7; dy++) {
      for (var dx = -1; dx <= 7; dx++) {
        var x = ox + dx;
        var y = oy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        var inOuter = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6;
        var dark = inOuter && (
          dx === 0 || dx === 6 || dy === 0 || dy === 6 ||
          (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4)
        );
        m[y][x] = dark;
        isFunc[y][x] = true;
      }
    }
  }

  function placeAlignment(m, isFunc, cx, cy) {
    for (var dy = -2; dy <= 2; dy++) {
      for (var dx = -2; dx <= 2; dx++) {
        var x = cx + dx;
        var y = cy + dy;
        var dark = Math.max(Math.abs(dx), Math.abs(dy)) !== 1;
        m[y][x] = dark;
        isFunc[y][x] = true;
      }
    }
  }

  function maskCondition(mask, r, c) {
    switch (mask) {
      case 0: return (r + c) % 2 === 0;
      case 1: return r % 2 === 0;
      case 2: return c % 3 === 0;
      case 3: return (r + c) % 3 === 0;
      case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
      case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
      case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
      case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
      default: return false;
    }
  }

  function placeFormatBits(m, isFunc, ecc, mask) {
    var size = m.length;
    var bits = formatInfoBits(ecc, mask);

    // Around top-left finder
    for (var i = 0; i <= 5; i++) { m[8][i] = Boolean((bits >> i) & 1); isFunc[8][i] = true; }
    m[8][7] = Boolean((bits >> 6) & 1); isFunc[8][7] = true;
    m[8][8] = Boolean((bits >> 7) & 1); isFunc[8][8] = true;
    m[7][8] = Boolean((bits >> 8) & 1); isFunc[7][8] = true;
    for (var j = 9; j <= 14; j++) { m[14 - j][8] = Boolean((bits >> j) & 1); isFunc[14 - j][8] = true; }

    // Bottom-left and top-right
    for (var k = 0; k <= 6; k++) { m[size - 1 - k][8] = Boolean((bits >> k) & 1); isFunc[size - 1 - k][8] = true; }
    for (var n = 7; n <= 14; n++) { m[8][size - 15 + n] = Boolean((bits >> n) & 1); isFunc[8][size - 15 + n] = true; }
  }

  function penaltyScore(m) {
    var size = m.length;
    var score = 0;

    // Rule 1: 5+ consecutive same-color modules
    for (var r = 0; r < size; r++) {
      var run = 1;
      for (var c = 1; c < size; c++) {
        if (m[r][c] === m[r][c - 1]) {
          run++;
        } else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1;
        }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
    for (var c2 = 0; c2 < size; c2++) {
      var run2 = 1;
      for (var r2 = 1; r2 < size; r2++) {
        if (m[r2][c2] === m[r2 - 1][c2]) {
          run2++;
        } else {
          if (run2 >= 5) score += 3 + (run2 - 5);
          run2 = 1;
        }
      }
      if (run2 >= 5) score += 3 + (run2 - 5);
    }

    // Rule 2: 2x2 blocks
    for (var ry = 0; ry < size - 1; ry++) {
      for (var cx = 0; cx < size - 1; cx++) {
        var v = m[ry][cx];
        if (v === m[ry][cx + 1] && v === m[ry + 1][cx] && v === m[ry + 1][cx + 1]) {
          score += 3;
        }
      }
    }

    // Rule 3: Finder-like 1:1:3:1:1 patterns (10111010000 or 00001011101)
    for (var r3 = 0; r3 < size; r3++) {
      for (var c3 = 0; c3 <= size - 11; c3++) {
        var row3 = m[r3];
        var matchA =
          row3[c3] && !row3[c3 + 1] && row3[c3 + 2] && row3[c3 + 3] &&
          row3[c3 + 4] && !row3[c3 + 5] && row3[c3 + 6] &&
          !row3[c3 + 7] && !row3[c3 + 8] && !row3[c3 + 9] && !row3[c3 + 10];
        var matchB =
          !row3[c3] && !row3[c3 + 1] && !row3[c3 + 2] && !row3[c3 + 3] &&
          row3[c3 + 4] && !row3[c3 + 5] && row3[c3 + 6] &&
          row3[c3 + 7] && row3[c3 + 8] && !row3[c3 + 9] && row3[c3 + 10];
        if (matchA || matchB) score += 40;
      }
    }
    for (var c4 = 0; c4 < size; c4++) {
      for (var r4 = 0; r4 <= size - 11; r4++) {
        var colA =
          m[r4][c4] && !m[r4 + 1][c4] && m[r4 + 2][c4] && m[r4 + 3][c4] &&
          m[r4 + 4][c4] && !m[r4 + 5][c4] && m[r4 + 6][c4] &&
          !m[r4 + 7][c4] && !m[r4 + 8][c4] && !m[r4 + 9][c4] && !m[r4 + 10][c4];
        var colB =
          !m[r4][c4] && !m[r4 + 1][c4] && !m[r4 + 2][c4] && !m[r4 + 3][c4] &&
          m[r4 + 4][c4] && !m[r4 + 5][c4] && m[r4 + 6][c4] &&
          m[r4 + 7][c4] && m[r4 + 8][c4] && !m[r4 + 9][c4] && m[r4 + 10][c4];
        if (colA || colB) score += 40;
      }
    }

    // Rule 4: dark/light balance
    var darkCount = 0;
    for (var y = 0; y < size; y++) {
      for (var x = 0; x < size; x++) {
        if (m[y][x]) darkCount++;
      }
    }
    var pct = (darkCount * 100) / (size * size);
    score += Math.floor(Math.abs(pct - 50) / 5) * 10;
    return score;
  }

  function buildBase(version) {
    var size = version * 4 + 17;
    var m = createMatrix(size);
    var isFunc = createMatrix(size);
    for (var y = 0; y < size; y++) {
      for (var x = 0; x < size; x++) isFunc[y][x] = false;
    }

    placeFinder(m, isFunc, 0, 0);
    placeFinder(m, isFunc, size - 7, 0);
    placeFinder(m, isFunc, 0, size - 7);

    // Timing patterns
    for (var i = 8; i < size - 8; i++) {
      var dark = i % 2 === 0;
      m[6][i] = dark; isFunc[6][i] = true;
      m[i][6] = dark; isFunc[i][6] = true;
    }

    // Alignment patterns
    var pos = ALIGN_POS[version];
    for (var a = 0; a < pos.length; a++) {
      for (var b = 0; b < pos.length; b++) {
        var ax = pos[a];
        var ay = pos[b];
        if ((ax === 6 && ay === 6) || (ax === 6 && ay === size - 7) || (ax === size - 7 && ay === 6)) continue;
        placeAlignment(m, isFunc, ax, ay);
      }
    }

    // Dark module
    m[4 * version + 9][8] = true;
    isFunc[4 * version + 9][8] = true;

    // Reserve format areas
    for (var f = 0; f < 9; f++) {
      if (f !== 6) {
        isFunc[8][f] = true;
        isFunc[f][8] = true;
      }
    }
    for (var g = 0; g < 8; g++) {
      isFunc[8][size - 1 - g] = true;
      isFunc[size - 1 - g][8] = true;
    }

    return { m: m, isFunc: isFunc };
  }

  function encodeMatrix(text, opts) {
    var str = String(text || '');
    var bytes = stringToUtf8Bytes(str);
    var preferredEcc = (opts && opts.ecc === 'L') ? 'L' : 'M';
    var ecc = preferredEcc;
    var version = pickVersion(bytes.length, ecc);
    if (version === -1 && ecc === 'M') {
      ecc = 'L';
      version = pickVersion(bytes.length, ecc);
    }
    if (version === -1) {
      throw new RangeError('QR payload length (' + bytes.length + ' bytes) exceeds Version 6 ECC-L capacity (134 bytes)');
    }

    var codewords = buildCodewords(bytes, version, ecc);
    var bitStream = [];
    for (var i = 0; i < codewords.length; i++) {
      for (var b = 7; b >= 0; b--) {
        bitStream.push((codewords[i] >> b) & 1);
      }
    }

    var base = buildBase(version);
    var size = base.m.length;

    // Place data bits in zig-zag order
    var bitIdx = 0;
    var upward = true;
    for (var col = size - 1; col > 0; col -= 2) {
      if (col === 6) col--;
      for (var step = 0; step < size; step++) {
        var row = upward ? size - 1 - step : step;
        for (var dx = 0; dx < 2; dx++) {
          var cx = col - dx;
          if (!base.isFunc[row][cx]) {
            var bit = bitIdx < bitStream.length ? bitStream[bitIdx] : 0;
            base.m[row][cx] = Boolean(bit);
            bitIdx++;
          }
        }
      }
      upward = !upward;
    }

    // Try all 8 masks and select lowest penalty
    var bestMask = 0;
    var bestScore = Infinity;
    var bestMatrix = null;

    for (var mask = 0; mask < 8; mask++) {
      var cand = createMatrix(size);
      var candFunc = createMatrix(size);
      for (var r = 0; r < size; r++) {
        for (var c = 0; c < size; c++) {
          candFunc[r][c] = base.isFunc[r][c];
          if (base.isFunc[r][c]) {
            cand[r][c] = base.m[r][c];
          } else {
            cand[r][c] = maskCondition(mask, r, c) ? !base.m[r][c] : base.m[r][c];
          }
        }
      }
      placeFormatBits(cand, candFunc, ecc, mask);
      var p = penaltyScore(cand);
      if (p < bestScore) {
        bestScore = p;
        bestMask = mask;
        bestMatrix = cand;
      }
    }

    return bestMatrix;
  }

  function renderSVG(text, opts) {
    var options = opts || {};
    var matrix = encodeMatrix(text, options);
    var quiet = typeof options.quiet === 'number' ? options.quiet : 3;
    var fg = options.fg || '#262523';
    var bg = options.bg || '#FAF8F5';
    var sizePx = typeof options.size === 'number' ? options.size : 220;
    var dim = matrix.length + quiet * 2;

    var rects = [];
    for (var y = 0; y < matrix.length; y++) {
      for (var x = 0; x < matrix.length; x++) {
        if (matrix[y][x]) {
          rects.push('<rect x="' + (x + quiet) + '" y="' + (y + quiet) + '" width="1" height="1"/>');
        }
      }
    }

    return (
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + dim + ' ' + dim + '" ' +
      'width="' + sizePx + '" height="' + sizePx + '" shape-rendering="crispEdges" role="img" aria-label="QR code">' +
      '<rect width="100%" height="100%" fill="' + bg + '"/>' +
      '<g fill="' + fg + '">' + rects.join('') + '</g>' +
      '</svg>'
    );
  }

  function renderCanvas(canvas, text, opts) {
    if (!canvas || !canvas.getContext) return null;
    var options = opts || {};
    var matrix = encodeMatrix(text, options);
    var quiet = typeof options.quiet === 'number' ? options.quiet : 3;
    var fg = options.fg || '#262523';
    var bg = options.bg || '#FAF8F5';
    var dim = matrix.length + quiet * 2;
    var targetSize = typeof options.size === 'number' ? options.size : 240;
    var scale = Math.max(2, Math.floor(targetSize / dim));
    var px = dim * scale;

    canvas.width = px;
    canvas.height = px;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, px, px);
    ctx.fillStyle = fg;

    for (var y = 0; y < matrix.length; y++) {
      for (var x = 0; x < matrix.length; x++) {
        if (matrix[y][x]) {
          ctx.fillRect((x + quiet) * scale, (y + quiet) * scale, scale, scale);
        }
      }
    }
    return matrix;
  }

  return {
    encodeMatrix: encodeMatrix,
    renderSVG: renderSVG,
    renderCanvas: renderCanvas
  };
});
