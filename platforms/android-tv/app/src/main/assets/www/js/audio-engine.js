(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.AtelierAudio = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
  'use strict';

  var ctx = null;
  var masterGain = null;
  var volume = 0.75;
  var visibilityBound = false;

  function safeDisconnect() {
    for (var i = 0; i < arguments.length; i++) {
      var node = arguments[i];
      if (node && typeof node.disconnect === 'function') {
        try { node.disconnect(); } catch (e) {}
      }
    }
  }

  function bindVisibility() {
    if (visibilityBound || typeof document === 'undefined' || !document.addEventListener) return;
    visibilityBound = true;
    document.addEventListener('visibilitychange', function () {
      if (!ctx) return;
      try {
        if (document.hidden) {
          if (ctx.state === 'running' && typeof ctx.suspend === 'function') {
            ctx.suspend().catch(function () {});
          }
        } else if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
          ctx.resume().catch(function () {});
        }
      } catch (e) {}
    });
  }

  function ensureContext() {
    if (typeof window === 'undefined') return null;
    var AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!ctx) {
      ctx = new AudioCtx();
      masterGain = ctx.createGain();
      masterGain.gain.value = volume;
      masterGain.connect(ctx.destination);
      bindVisibility();
    }
    return ctx;
  }

  function unlock() {
    try {
      var c = ensureContext();
      if (!c) return false;
      if (c.state === 'suspended' && typeof c.resume === 'function') {
        c.resume().catch(function () {});
      }
      // Silent 1-sample buffer unlock for iOS/tvOS WebView
      var buf = c.createBuffer(1, 1, 22050);
      var src = c.createBufferSource();
      src.buffer = buf;
      src.connect(c.destination);
      src.onended = function () { safeDisconnect(src); };
      src.start(0);
      return true;
    } catch (e) {
      return false;
    }
  }

  function setVolume(v) {
    var num = Number(v);
    if (!Number.isFinite(num)) return;
    volume = Math.max(0, Math.min(1, num));
    if (masterGain && ctx) {
      try {
        masterGain.gain.setTargetAtTime(volume, ctx.currentTime, 0.015);
      } catch (e) {
        masterGain.gain.value = volume;
      }
    }
  }

  function getVolume() {
    return volume;
  }

  // Deep resonant bronze boxing/atelier gong via inharmonic partials + soft noise burst
  function playGong() {
    var c = ensureContext();
    if (!c || !masterGain || volume <= 0.001) return;
    if (c.state === 'suspended' && typeof c.resume === 'function') c.resume().catch(function () {});

    var now = c.currentTime;
    var freqs = [110, 146.8, 198.5, 274.2, 389.0, 512.0];
    var gains = [0.45, 0.30, 0.22, 0.14, 0.09, 0.05];
    var decays = [3.6, 3.1, 2.5, 1.9, 1.4, 1.0];

    for (var i = 0; i < freqs.length; i++) {
      var osc = c.createOscillator();
      var g = c.createGain();
      osc.type = i % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freqs[i], now);
      osc.frequency.exponentialRampToValueAtTime(freqs[i] * 0.985, now + decays[i]);

      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(gains[i], now + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, now + decays[i]);

      osc.connect(g);
      g.connect(masterGain);
      (function (o, gn) {
        o.onended = function () { safeDisconnect(o, gn); };
      })(osc, g);
      osc.start(now);
      osc.stop(now + decays[i] + 0.05);
    }

    // Soft mallet strike transient
    var strikeOsc = c.createOscillator();
    var strikeGain = c.createGain();
    strikeOsc.type = 'sine';
    strikeOsc.frequency.setValueAtTime(82, now);
    strikeOsc.frequency.exponentialRampToValueAtTime(42, now + 0.12);
    strikeGain.gain.setValueAtTime(0.35, now);
    strikeGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
    strikeOsc.connect(strikeGain);
    strikeGain.connect(masterGain);
    strikeOsc.onended = function () { safeDisconnect(strikeOsc, strikeGain); };
    strikeOsc.start(now);
    strikeOsc.stop(now + 0.16);
  }

  // Swiss arena horn / siren (warm brassy dual-detuned sawtooth through lowpass)
  function playSiren() {
    var c = ensureContext();
    if (!c || !masterGain || volume <= 0.001) return;
    if (c.state === 'suspended' && typeof c.resume === 'function') c.resume().catch(function () {});

    var now = c.currentTime;
    var dur = 0.95;
    var filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(980, now);
    filter.frequency.linearRampToValueAtTime(720, now + dur);

    var env = c.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.38, now + 0.04);
    env.gain.setValueAtTime(0.35, now + dur - 0.16);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    var freqs = [220, 277.18, 440.8];
    var ended = 0;
    for (var i = 0; i < freqs.length; i++) {
      var osc = c.createOscillator();
      osc.type = i === 2 ? 'triangle' : 'sawtooth';
      osc.frequency.setValueAtTime(freqs[i], now);
      osc.connect(filter);
      (function (o) {
        o.onended = function () {
          safeDisconnect(o);
          ended += 1;
          if (ended >= freqs.length) {
            safeDisconnect(filter, env);
          }
        };
      })(osc);
      osc.start(now);
      osc.stop(now + dur + 0.05);
    }

    filter.connect(env);
    env.connect(masterGain);
  }

  // Crisp referee pea-whistle (high carrier with subtle FM vibrato)
  function playWhistle() {
    var c = ensureContext();
    if (!c || !masterGain || volume <= 0.001) return;
    if (c.state === 'suspended' && typeof c.resume === 'function') c.resume().catch(function () {});

    var now = c.currentTime;
    var dur = 0.32;

    var carrier = c.createOscillator();
    carrier.type = 'sine';
    carrier.frequency.setValueAtTime(2820, now);
    carrier.frequency.linearRampToValueAtTime(2960, now + 0.05);
    carrier.frequency.setValueAtTime(2900, now + dur);

    var lfo = c.createOscillator();
    var lfoGain = c.createGain();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(34, now);
    lfoGain.gain.setValueAtTime(110, now);
    lfo.connect(lfoGain);
    lfoGain.connect(carrier.frequency);

    var env = c.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(0.28, now + 0.018);
    env.gain.setValueAtTime(0.24, now + dur - 0.06);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    carrier.connect(env);
    env.connect(masterGain);

    carrier.onended = function () { safeDisconnect(carrier, lfo, lfoGain, env); };

    lfo.start(now);
    carrier.start(now);
    lfo.stop(now + dur + 0.03);
    carrier.stop(now + dur + 0.03);
  }

  // Precision Swiss countdown pip (or taller chordal final pip)
  function playPip(isFinal) {
    var c = ensureContext();
    if (!c || !masterGain || volume <= 0.001) return;
    if (c.state === 'suspended' && typeof c.resume === 'function') c.resume().catch(function () {});

    var now = c.currentTime;
    var freq = isFinal ? 1318.5 : 880;
    var dur = isFinal ? 0.55 : 0.13;

    var osc = c.createOscillator();
    var g = c.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(isFinal ? 0.34 : 0.24, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(g);
    g.connect(masterGain);
    osc.onended = function () { safeDisconnect(osc, g); };
    osc.start(now);
    osc.stop(now + dur + 0.03);

    if (isFinal) {
      var osc2 = c.createOscillator();
      var g2 = c.createGain();
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(659.25, now);
      g2.gain.setValueAtTime(0.0001, now);
      g2.gain.linearRampToValueAtTime(0.20, now + 0.01);
      g2.gain.exponentialRampToValueAtTime(0.0001, now + 0.6);
      osc2.connect(g2);
      g2.connect(masterGain);
      osc2.onended = function () { safeDisconnect(osc2, g2); };
      osc2.start(now);
      osc2.stop(now + 0.62);
    }
  }

  // Warm desk/club bell (clear harmonic chime for set/level transitions)
  function playBell() {
    var c = ensureContext();
    if (!c || !masterGain || volume <= 0.001) return;
    if (c.state === 'suspended' && typeof c.resume === 'function') c.resume().catch(function () {});

    var now = c.currentTime;
    var partials = [
      { f: 1046.5, g: 0.28, d: 1.45 },
      { f: 2093.0, g: 0.14, d: 0.95 },
      { f: 3136.0, g: 0.08, d: 0.62 }
    ];

    for (var i = 0; i < partials.length; i++) {
      var p = partials[i];
      var osc = c.createOscillator();
      var g = c.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(p.f, now);
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(p.g, now + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, now + p.d);
      osc.connect(g);
      g.connect(masterGain);
      (function (o, gn) {
        o.onended = function () { safeDisconnect(o, gn); };
      })(osc, g);
      osc.start(now);
      osc.stop(now + p.d + 0.04);
    }
  }

  function play(soundName) {
    switch (soundName) {
      case 'gong': playGong(); break;
      case 'siren': playSiren(); break;
      case 'whistle': playWhistle(); break;
      case 'bell': playBell(); break;
      case 'final_pip': playPip(true); break;
      case 'pip':
      default:
        playPip(false);
        break;
    }
  }

  return {
    unlock: unlock,
    setVolume: setVolume,
    getVolume: getVolume,
    play: play,
    playGong: playGong,
    playSiren: playSiren,
    playWhistle: playWhistle,
    playPip: playPip,
    playBell: playBell
  };
});
