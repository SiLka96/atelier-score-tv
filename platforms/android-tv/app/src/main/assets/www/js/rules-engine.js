(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    var presets = require('./presets.js');
    module.exports = factory(presets);
  } else {
    var presetsApi = root.AtelierPresets || {
      TEAM_COLORS: root.TEAM_COLORS,
      ATELIER_PRESETS: root.ATELIER_PRESETS,
      POKER_DEFAULT_BLINDS: root.POKER_DEFAULT_BLINDS
    };
    root.AtelierRules = factory(presetsApi);
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function (presets) {
  'use strict';

  var MAX_UNDO_STACK = 40;
  var MAX_HISTORY = 100;
  var MAX_MATCH_EVENTS = 200;
  var MAX_CUSTOM_PRESETS = 24;
  var MAX_ACTIVE_PENALTIES = 3;
  var ALLOWED_PRESET_MODES = ['padel_tennis', 'team_match', 'basketball', 'billiards', 'rounds_hiit', 'poker'];
  var MAX_LOGO_LEN = 185000;
  var LOGO_DATA_URL_RE = /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]+$/i;

  var PAYOUT_RATIOS = {
    top2: [0.65, 0.35],
    top3: [0.50, 0.30, 0.20],
    top4: [0.45, 0.27, 0.18, 0.10]
  };

  var TEAM_COLORS = (presets && presets.TEAM_COLORS) || {};
  var ATELIER_PRESETS = (presets && presets.ATELIER_PRESETS) || [];
  var POKER_DEFAULT_BLINDS = (presets && presets.POKER_DEFAULT_BLINDS) || [];

  // ---- Utility Helpers ----

  function deepClone(obj) {
    if (obj === null || typeof obj !== 'object') return obj;
    if (Array.isArray(obj)) {
      var arr = new Array(obj.length);
      for (var i = 0; i < obj.length; i++) {
        arr[i] = deepClone(obj[i]);
      }
      return arr;
    }
    var out = {};
    var keys = Object.keys(obj);
    for (var j = 0; j < keys.length; j++) {
      var k = keys[j];
      out[k] = deepClone(obj[k]);
    }
    return out;
  }

  function sanitizeText(value, maxLen) {
    if (typeof value !== 'string') return '';
    var cleaned = value.replace(/[\u0000-\u001F\u007F]/g, '').trim();
    var limit = typeof maxLen === 'number' && maxLen > 0 ? maxLen : 64;
    return cleaned.slice(0, limit);
  }

  function sanitizeLogoDataUrl(url) {
    if (typeof url !== 'string') return null;
    var trimmed = url.trim();
    if (!trimmed || trimmed.length > MAX_LOGO_LEN) return null;
    return LOGO_DATA_URL_RE.test(trimmed) ? trimmed : null;
  }

  function clampNumber(val, min, max, fallback) {
    var num = Number(val);
    if (!Number.isFinite(num)) return fallback;
    if (num < min) return min;
    if (num > max) return max;
    return num;
  }

  function otherSide(side) {
    return side === 'A' ? 'B' : 'A';
  }

  function findPreset(presetId, customPresets) {
    for (var i = 0; i < ATELIER_PRESETS.length; i++) {
      if (ATELIER_PRESETS[i].id === presetId) return ATELIER_PRESETS[i];
    }
    if (Array.isArray(customPresets)) {
      for (var j = 0; j < customPresets.length; j++) {
        if (customPresets[j] && customPresets[j].id === presetId) return customPresets[j];
      }
    }
    return null;
  }

  function cloneStateForUndo(state) {
    var snap = deepClone(state);
    delete snap.undoStack;
    if (snap.meta) {
      snap.meta.history = [];
    }
    return snap;
  }

  function pushUndo(nextState, prevState) {
    var stack = Array.isArray(prevState.undoStack) ? prevState.undoStack.slice() : [];
    stack.push(cloneStateForUndo(prevState));
    if (stack.length > MAX_UNDO_STACK) {
      stack = stack.slice(stack.length - MAX_UNDO_STACK);
    }
    nextState.undoStack = stack;
  }

  function addHistoryEntry(state, entry) {
    var history = Array.isArray(state.meta.history) ? state.meta.history.slice() : [];
    history.unshift({
      id: 'h_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
      timestamp: Date.now(),
      mode: entry.mode || state.meta.mode,
      presetId: entry.presetId || state.meta.activePresetId,
      teamA: state.teams.A.name,
      teamB: state.teams.B.name,
      scoreSummary: entry.scoreSummary || '',
      winner: entry.winner || null
    });
    if (history.length > MAX_HISTORY) {
      history = history.slice(0, MAX_HISTORY);
    }
    state.meta.history = history;
  }

  function appendMatchEvent(state, actionType, detail, team) {
    if (!state.meta) return;
    var events = Array.isArray(state.meta.matchEvents) ? state.meta.matchEvents.slice() : [];
    events.push({
      id: 'ev_' + Date.now() + '_' + events.length,
      timestamp: Date.now(),
      mode: state.meta.mode,
      type: actionType,
      team: team || '',
      detail: sanitizeText(detail || '', 120)
    });
    if (events.length > MAX_MATCH_EVENTS) {
      events = events.slice(events.length - MAX_MATCH_EVENTS);
    }
    state.meta.matchEvents = events;
  }

  function csvCell(val) {
    var s = val === null || val === undefined ? '' : String(val);
    if (/[",\r\n]/.test(s)) {
      return '"' + s.replace(/"/g, '""') + '"';
    }
    return s;
  }

  function exportMatchCsv(state) {
    var st = state || {};
    var events = (st.meta && Array.isArray(st.meta.matchEvents)) ? st.meta.matchEvents : [];
    var lines = ['timestamp,mode,type,team,detail'];
    for (var i = 0; i < events.length; i++) {
      var ev = events[i] || {};
      lines.push([
        csvCell(ev.timestamp ? new Date(ev.timestamp).toISOString() : ''),
        csvCell(ev.mode || ''),
        csvCell(ev.type || ''),
        csvCell(ev.team || ''),
        csvCell(ev.detail || '')
      ].join(','));
    }
    return lines.join('\n');
  }

  function escapeHtml(val) {
    return String(val === null || val === undefined ? '' : val)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function exportMatchHtml(state) {
    var st = state || {};
    var meta = st.meta || {};
    var teams = st.teams || { A: { name: 'Team A' }, B: { name: 'Team B' } };
    var teamA = (teams.A && teams.A.name) || 'Team A';
    var teamB = (teams.B && teams.B.name) || 'Team B';
    var mode = meta.mode || 'padel_tennis';
    var presetId = meta.activePresetId || '';
    var presetObj = findPreset(presetId, meta.customPresets);
    var lang = meta.lang === 'en' ? 'en' : 'ru';
    var presetTitle = presetObj
      ? (lang === 'en' ? (presetObj.titleEn || presetObj.titleRu || presetId) : (presetObj.titleRu || presetObj.titleEn || presetId))
      : presetId;
    var events = Array.isArray(meta.matchEvents) ? meta.matchEvents : [];
    var generatedAt = new Date().toISOString();

    var scoreText = '0 : 0';
    var historyItems = [];
    var activePenalties = [];

    if (mode === 'padel_tennis' && st.padel) {
      var p = st.padel;
      scoreText = (p.setsWonA || 0) + ' : ' + (p.setsWonB || 0) + ' (games ' + (p.gamesA || 0) + ':' + (p.gamesB || 0) + ')';
      if (Array.isArray(p.sets)) {
        for (var si = 0; si < p.sets.length; si++) {
          var s = p.sets[si];
          historyItems.push('Set ' + (si + 1) + ': ' + s.a + '-' + s.b + (s.tbA !== undefined && s.tbB !== undefined ? ' (' + Math.min(s.tbA, s.tbB) + ')' : ''));
        }
      }
    } else if (mode === 'basketball' && st.basketball) {
      var b = st.basketball;
      scoreText = (b.scoreA || 0) + ' : ' + (b.scoreB || 0) + ' (P' + (b.period || 1) + ')';
    } else if (mode === 'team_match' && st.team) {
      var tm = st.team;
      scoreText = tm.rallyMode
        ? (tm.setsA || 0) + ' : ' + (tm.setsB || 0) + ' (' + (tm.scoreA || 0) + ':' + (tm.scoreB || 0) + ')'
        : (tm.scoreA || 0) + ' : ' + (tm.scoreB || 0) + ' (P' + (tm.period || 1) + ')';
      if (Array.isArray(tm.setHistory)) {
        for (var ti = 0; ti < tm.setHistory.length; ti++) {
          historyItems.push('Set ' + (ti + 1) + ': ' + tm.setHistory[ti].a + '-' + tm.setHistory[ti].b);
        }
      }
      if (Array.isArray(tm.penaltiesA)) {
        for (var pa = 0; pa < tm.penaltiesA.length; pa++) {
          activePenalties.push({ side: 'A', team: teamA, pen: tm.penaltiesA[pa] });
        }
      }
      if (Array.isArray(tm.penaltiesB)) {
        for (var pb = 0; pb < tm.penaltiesB.length; pb++) {
          activePenalties.push({ side: 'B', team: teamB, pen: tm.penaltiesB[pb] });
        }
      }
    } else if (mode === 'billiards' && st.billiards) {
      var bl = st.billiards;
      scoreText = (bl.framesA || 0) + ' : ' + (bl.framesB || 0) + ' (pts ' + (bl.scoreA || 0) + ':' + (bl.scoreB || 0) + ')';
    } else if (mode === 'poker' && st.poker) {
      var pk = st.poker;
      scoreText = 'Level ' + ((pk.levelIndex || 0) + 1) + ' · Active ' + (pk.activePlayers || 0) + '/' + (pk.totalEntries || 0);
    }

    var historyHtml = historyItems.length > 0
      ? '<ul>' + historyItems.map(function (h) { return '<li>' + escapeHtml(h) + '</li>'; }).join('') + '</ul>'
      : '<p class="muted">—</p>';

    var penaltiesHtml = activePenalties.length > 0
      ? '<ul>' + activePenalties.map(function (item) {
          var sec = Math.ceil((Number(item.pen.remainingMs) || 0) / 1000);
          return '<li>' + escapeHtml(item.team) + ': ' + escapeHtml(item.pen.kind || 'minor') +
            (item.pen.player ? ' #' + escapeHtml(item.pen.player) : '') +
            ' (' + escapeHtml(sec + 's') + ')</li>';
        }).join('') + '</ul>'
      : '<p class="muted">—</p>';

    var eventsRowsHtml = events.length > 0
      ? events.map(function (ev) {
          var ts = ev && ev.timestamp ? new Date(ev.timestamp).toISOString() : '';
          return '<tr>' +
            '<td>' + escapeHtml(ts) + '</td>' +
            '<td>' + escapeHtml(ev && ev.type ? ev.type : '') + '</td>' +
            '<td>' + escapeHtml(ev && ev.team ? ev.team : '') + '</td>' +
            '<td>' + escapeHtml(ev && ev.detail ? ev.detail : '') + '</td>' +
            '</tr>';
        }).join('')
      : '<tr><td colspan="4" class="muted">No events recorded</td></tr>';

    var title = 'Match Protocol — ' + teamA + ' vs ' + teamB;

    return '<!DOCTYPE html>\n' +
      '<html lang="' + escapeHtml(lang) + '">\n' +
      '<head>\n' +
      '<meta charset="utf-8">\n' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
      '<title>' + escapeHtml(title) + '</title>\n' +
      '<style>\n' +
      'body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1b1a18;background:#fff;margin:0;padding:32px;line-height:1.45}\n' +
      'header{border-bottom:2px solid #1b1a18;padding-bottom:16px;margin-bottom:24px}\n' +
      'h1{margin:0 0 6px;font-size:24px;letter-spacing:-0.02em}\n' +
      '.meta{color:#5c5954;font-size:13px}\n' +
      '.score-box{display:flex;justify-content:space-between;align-items:center;border:1px solid #d9d4cb;border-radius:10px;padding:18px 24px;margin-bottom:24px;background:#faf8f4}\n' +
      '.team{font-size:20px;font-weight:700}\n' +
      '.score{font-size:28px;font-weight:800;font-variant-numeric:tabular-nums}\n' +
      'h2{font-size:15px;text-transform:uppercase;letter-spacing:0.06em;color:#5c5954;margin:22px 0 8px}\n' +
      'table{width:100%;border-collapse:collapse;font-size:13px}\n' +
      'th,td{border:1px solid #e4dfd6;padding:7px 10px;text-align:left;vertical-align:top}\n' +
      'th{background:#f3efe8;font-weight:600}\n' +
      '.muted{color:#8c877f}\n' +
      '@media print{body{padding:12px}.score-box{background:#fff;-webkit-print-color-adjust:exact}tr{page-break-inside:avoid}}\n' +
      '</style>\n' +
      '</head>\n' +
      '<body>\n' +
      '<header>\n' +
      '<h1>' + escapeHtml(title) + '</h1>\n' +
      '<div class="meta">Mode: ' + escapeHtml(mode) + ' · Preset: ' + escapeHtml(presetTitle) + ' · Generated: ' + escapeHtml(generatedAt) + '</div>\n' +
      '</header>\n' +
      '<section class="score-box">\n' +
      '<div class="team">' + escapeHtml(teamA) + '</div>\n' +
      '<div class="score">' + escapeHtml(scoreText) + '</div>\n' +
      '<div class="team">' + escapeHtml(teamB) + '</div>\n' +
      '</section>\n' +
      '<section><h2>Sets / Periods History</h2>' + historyHtml + '</section>\n' +
      '<section><h2>Active Penalties</h2>' + penaltiesHtml + '</section>\n' +
      '<section><h2>Match Events</h2>\n' +
      '<table><thead><tr><th>Timestamp</th><th>Type</th><th>Team</th><th>Detail</th></tr></thead>\n' +
      '<tbody>' + eventsRowsHtml + '</tbody></table>\n' +
      '</section>\n' +
      '</body>\n' +
      '</html>';
  }

  function touchUpdated(state) {
    state.meta.updatedAt = Date.now();
  }

  function crossedSecond(prevMs, nextMs, targetSec) {
    var threshold = targetSec * 1000;
    return prevMs > threshold && nextMs <= threshold;
  }

  // ---- Bracket Builder ----

  function buildBracket(size, participants) {
    var validSize = (size === 4 || size === 8 || size === 16) ? size : 8;
    var names = Array.isArray(participants) ? participants.slice() : [];
    var filled = [];
    for (var i = 0; i < validSize; i++) {
      var raw = names[i];
      var clean = sanitizeText(typeof raw === 'string' ? raw : (raw && raw.name ? raw.name : ''), 32);
      filled.push(clean || ('Player ' + (i + 1)));
    }

    var rounds = [];
    var totalRounds = Math.round(Math.log(validSize) / Math.log(2));
    var matchCount = validSize / 2;

    for (var r = 0; r < totalRounds; r++) {
      var matches = [];
      for (var m = 0; m < matchCount; m++) {
        var p1 = r === 0 ? filled[m * 2] : null;
        var p2 = r === 0 ? filled[m * 2 + 1] : null;
        matches.push({
          id: 'R' + (r + 1) + 'M' + (m + 1),
          roundIndex: r,
          matchIndex: m,
          p1: p1,
          p2: p2,
          score1: null,
          score2: null,
          winner: null,
          status: (p1 && p2) ? 'ready' : 'pending'
        });
      }
      rounds.push(matches);
      matchCount = matchCount / 2;
    }

    return {
      size: validSize,
      title: 'Atelier Club Cup',
      rounds: rounds,
      champion: null
    };
  }

  // ---- Poker Stats ----

  function computePokerStats(pokerState) {
    var p = pokerState || {};
    var schedule = Array.isArray(p.blindSchedule) && p.blindSchedule.length > 0
      ? p.blindSchedule
      : POKER_DEFAULT_BLINDS;
    var idx = clampNumber(p.levelIndex, 0, schedule.length - 1, 0);
    var currentLevel = schedule[idx] || null;
    var nextLevel = idx + 1 < schedule.length ? schedule[idx + 1] : null;

    var totalEntries = Math.max(0, Math.floor(Number(p.totalEntries) || 0));
    var activePlayers = Math.max(0, Math.floor(Number(p.activePlayers) || 0));
    var rebuys = Math.max(0, Math.floor(Number(p.rebuys) || 0));
    var addons = Math.max(0, Math.floor(Number(p.addons) || 0));
    var startingStack = Math.max(0, Number(p.startingStack) || 0);
    var rebuyChips = p.rebuyChips !== undefined && Number.isFinite(Number(p.rebuyChips))
      ? Math.max(0, Number(p.rebuyChips))
      : startingStack;
    var addonChips = p.addonChips !== undefined && Number.isFinite(Number(p.addonChips))
      ? Math.max(0, Number(p.addonChips))
      : startingStack;
    var buyInAmount = Math.max(0, Number(p.buyInAmount) || 0);
    var rebuyAmount = Math.max(0, Number(p.rebuyAmount) || 0);
    var addonAmount = Math.max(0, Number(p.addonAmount) || 0);

    var totalBuyIns = totalEntries + rebuys;
    var prizePool = Math.round(totalEntries * buyInAmount + rebuys * rebuyAmount + addons * addonAmount);

    var totalChips = totalEntries * startingStack + rebuys * rebuyChips + addons * addonChips;
    var avgStack = activePlayers > 0 ? Math.round(totalChips / activePlayers) : 0;

    var bbForAvg = 0;
    if (currentLevel && !currentLevel.isBreak && currentLevel.bigBlind > 0) {
      bbForAvg = currentLevel.bigBlind;
    } else if (nextLevel && !nextLevel.isBreak && nextLevel.bigBlind > 0) {
      bbForAvg = nextLevel.bigBlind;
    } else {
      for (var i = idx; i >= 0; i--) {
        if (schedule[i] && !schedule[i].isBreak && schedule[i].bigBlind > 0) {
          bbForAvg = schedule[i].bigBlind;
          break;
        }
      }
    }
    var avgStackBB = bbForAvg > 0 ? Number((avgStack / bbForAvg).toFixed(1)) : 0;

    var ratios = PAYOUT_RATIOS[p.payoutMode] || PAYOUT_RATIOS.top3;
    var payouts = [];
    var sum = 0;
    for (var j = 0; j < ratios.length; j++) {
      var amt = Math.round(prizePool * ratios[j]);
      payouts.push({
        place: j + 1,
        percent: Math.round(ratios[j] * 100),
        amount: amt
      });
      sum += amt;
    }
    if (payouts.length > 0 && sum !== prizePool) {
      payouts[0].amount += (prizePool - sum);
    }

    return {
      currentLevel: currentLevel,
      nextLevel: nextLevel,
      totalBuyIns: totalBuyIns,
      prizePool: prizePool,
      avgStack: avgStack,
      avgStackBB: avgStackBB,
      payouts: payouts
    };
  }

  // ---- Default State Builders ----

  function defaultPadelState(cfg) {
    var c = cfg || {};
    var isSuperTb = Boolean(c.superTiebreak);
    return {
      pointIndexA: 0,
      pointIndexB: 0,
      advTeam: null,
      gamesA: 0,
      gamesB: 0,
      sets: [],
      currentSet: 1,
      setsWonA: 0,
      setsWonB: 0,
      setsToWin: clampNumber(c.setsToWin, 1, 5, 1),
      gamesToWinSet: clampNumber(c.gamesToWinSet, 2, 10, 6),
      goldenPoint: typeof c.goldenPoint === 'boolean' ? c.goldenPoint : true,
      server: 'A',
      isTiebreak: isSuperTb,
      tiebreakTarget: clampNumber(c.tiebreakTarget, 3, 21, isSuperTb ? 10 : 7),
      superTiebreak: isSuperTb,
      superTiebreakTarget: clampNumber(c.superTiebreakTarget, 5, 21, 10),
      finalSetSuperTb: Boolean(c.finalSetSuperTb),
      matchWinner: null,
      matchPoint: null,
      totalPointsPlayed: 0
    };
  }

  function defaultBasketballState(cfg) {
    var c = cfg || {};
    var duration = clampNumber(c.periodDurationMs, 60000, 3600000, 600000);
    var shotMax = clampNumber(c.shotClockMax, 5, 35, 24);
    var maxTo = clampNumber(c.maxTimeouts, 0, 10, 2);
    return {
      scoreA: 0,
      scoreB: 0,
      period: 1,
      maxPeriods: clampNumber(c.maxPeriods, 1, 10, 4),
      periodDurationMs: duration,
      overtimeDurationMs: clampNumber(c.overtimeDurationMs, 60000, 1800000, 300000),
      gameClockMs: duration,
      shotClockMs: shotMax * 1000,
      shotClockMax: shotMax,
      offensiveReboundShotClock: clampNumber(c.offensiveReboundShotClock, 5, shotMax, Math.min(14, shotMax)),
      running: false,
      foulsA: 0,
      foulsB: 0,
      bonusThreshold: clampNumber(c.bonusThreshold, 1, 15, 5),
      timeoutsA: maxTo,
      timeoutsB: maxTo,
      maxTimeouts: maxTo,
      possession: 'A'
    };
  }

  function defaultTeamState(cfg) {
    var c = cfg || {};
    var sport = c.sport || 'futsal';
    var duration = clampNumber(c.periodDurationMs, 0, 7200000, 1200000);
    var defaultFoulLimit = sport === 'futsal' ? 5 : 0;
    return {
      sport: sport,
      scoreA: 0,
      scoreB: 0,
      setsA: 0,
      setsB: 0,
      setHistory: [],
      targetSetPoints: clampNumber(c.targetSetPoints, 0, 100, 25),
      decidingSetPoints: clampNumber(c.decidingSetPoints, 0, 100, 15),
      setsToWin: clampNumber(c.setsToWin, 0, 10, 3),
      rallyMode: Boolean(c.rallyMode),
      server: 'A',
      serveCount: 0,
      foulsA: 0,
      foulsB: 0,
      foulLimit: c.foulLimit !== undefined ? clampNumber(c.foulLimit, 0, 20, defaultFoulLimit) : defaultFoulLimit,
      penaltiesA: [],
      penaltiesB: [],
      period: 1,
      maxPeriods: clampNumber(c.maxPeriods, 1, 10, 2),
      periodDurationMs: duration,
      clockMs: duration,
      running: false,
      matchWinner: null
    };
  }

  function defaultBilliardsState(cfg) {
    var c = cfg || {};
    var variant = c.variant === 'snooker' ? 'snooker' : 'pool';
    return {
      variant: variant,
      scoreA: 0,
      scoreB: 0,
      framesA: 0,
      framesB: 0,
      framesToWin: clampNumber(c.framesToWin, 1, 35, variant === 'snooker' ? 3 : 5),
      activePlayer: 'A',
      currentBreak: 0,
      highestBreakA: 0,
      highestBreakB: 0,
      redsRemaining: variant === 'snooker' ? clampNumber(c.redsRemaining, 0, 15, 15) : 0,
      matchWinner: null
    };
  }

  function defaultHiitState(cfg) {
    var c = cfg || {};
    var workMs = clampNumber(c.workMs, 5000, 3600000, 20000);
    return {
      variant: c.variant || 'tabata',
      phase: 'idle',
      round: 1,
      totalRounds: clampNumber(c.totalRounds, 1, 99, 8),
      prepMs: clampNumber(c.prepMs, 0, 60000, 10000),
      workMs: workMs,
      restMs: clampNumber(c.restMs, 0, 600000, 10000),
      phaseRemainingMs: workMs,
      running: false,
      completed: false
    };
  }

  function defaultPokerState(cfg) {
    var c = cfg || {};
    var schedule = deepClone(POKER_DEFAULT_BLINDS);
    var firstDurationMs = schedule.length > 0 ? schedule[0].durationSec * 1000 : 900000;
    return {
      tournamentName: sanitizeText(c.tournamentName || 'Atelier Home Deepstack', 48) || 'Atelier Home Deepstack',
      levelIndex: 0,
      levelRemainingMs: firstDurationMs,
      running: false,
      startingStack: clampNumber(c.startingStack, 100, 1000000, 10000),
      buyInAmount: clampNumber(c.buyInAmount, 0, 1000000, 50),
      rebuyAmount: clampNumber(c.rebuyAmount, 0, 1000000, 50),
      addonAmount: clampNumber(c.addonAmount, 0, 1000000, 50),
      totalEntries: clampNumber(c.totalEntries, 1, 1000, 9),
      activePlayers: clampNumber(c.activePlayers, 0, 1000, 9),
      rebuys: 0,
      addons: 0,
      payoutMode: (c.payoutMode === 'top2' || c.payoutMode === 'top4') ? c.payoutMode : 'top3',
      blindSchedule: schedule
    };
  }

  function createInitialState(overrides) {
    var state = {
      meta: {
        mode: 'padel_tennis',
        activePresetId: 'padel_golden_1set',
        theme: 'alabaster',
        lang: 'ru',
        volume: 0.75,
        oledGuard: true,
        isProUnlocked: false,
        proPlan: null,
        demo: {
          active: false,
          targetMode: null,
          presetId: null,
          secondsLeft: 0,
          totalSeconds: 15
        },
        history: [],
        matchEvents: [],
        customPresets: [],
        sponsorBanner: {
          active: false,
          title: '',
          subtitle: '',
          badge: 'PARTNER'
        },
        version: 1,
        updatedAt: Date.now()
      },
      teams: {
        A: { name: 'Команда A', colorKey: 'terracotta', logoDataUrl: null },
        B: { name: 'Команда B', colorKey: 'slate', logoDataUrl: null }
      },
      padel: defaultPadelState(),
      basketball: defaultBasketballState(),
      team: defaultTeamState(),
      billiards: defaultBilliardsState(),
      hiit: defaultHiitState(),
      poker: defaultPokerState(),
      bracket: buildBracket(8, []),
      undoStack: []
    };

    if (overrides && typeof overrides === 'object') {
      if (overrides.meta) state.meta = Object.assign({}, state.meta, deepClone(overrides.meta));
      if (overrides.teams) {
        if (overrides.teams.A) state.teams.A = Object.assign({}, state.teams.A, deepClone(overrides.teams.A));
        if (overrides.teams.B) state.teams.B = Object.assign({}, state.teams.B, deepClone(overrides.teams.B));
      }
      if (overrides.padel) state.padel = Object.assign({}, state.padel, deepClone(overrides.padel));
      if (overrides.basketball) state.basketball = Object.assign({}, state.basketball, deepClone(overrides.basketball));
      if (overrides.team) state.team = Object.assign({}, state.team, deepClone(overrides.team));
      if (overrides.billiards) state.billiards = Object.assign({}, state.billiards, deepClone(overrides.billiards));
      if (overrides.hiit) state.hiit = Object.assign({}, state.hiit, deepClone(overrides.hiit));
      if (overrides.poker) state.poker = Object.assign({}, state.poker, deepClone(overrides.poker));
      if (overrides.bracket) state.bracket = deepClone(overrides.bracket);
    }

    return state;
  }

  // ---- Padel / Tennis Scoring Math ----

  function isMatchPointForSide(padel, side) {
    if (padel.matchWinner) return null;
    var opp = otherSide(side);
    var mySets = side === 'A' ? padel.setsWonA : padel.setsWonB;
    var myGames = side === 'A' ? padel.gamesA : padel.gamesB;
    var oppGames = side === 'A' ? padel.gamesB : padel.gamesA;
    var myPts = side === 'A' ? padel.pointIndexA : padel.pointIndexB;
    var oppPts = side === 'A' ? padel.pointIndexB : padel.pointIndexA;

    if (mySets !== padel.setsToWin - 1) return null;

    if (padel.isTiebreak) {
      var target = padel.superTiebreak ? padel.superTiebreakTarget : padel.tiebreakTarget;
      return (myPts >= target - 1 && myPts - oppPts >= 1) ? side : null;
    }

    // Must be on set-winning game if won
    var winningGameWinsSet = (myGames + 1 >= padel.gamesToWinSet) && (myGames + 1 - oppGames >= 2);
    if (!winningGameWinsSet) return null;

    if (myPts === 3 && oppPts < 3) return side;
    if (myPts === 3 && oppPts === 3) {
      if (padel.goldenPoint) return side;
      return padel.advTeam === side ? side : null;
    }
    return null;
  }

  function updatePadelMatchPoint(padel) {
    var mpA = isMatchPointForSide(padel, 'A');
    var mpB = isMatchPointForSide(padel, 'B');
    if (mpA && mpB) {
      padel.matchPoint = 'BOTH';
    } else {
      padel.matchPoint = mpA || mpB || null;
    }
  }

  function finishPadelSet(state, winner, effects) {
    var p = state.padel;
    var scoreEntry = p.isTiebreak && p.superTiebreak
      ? { a: p.pointIndexA, b: p.pointIndexB, tiebreak: true, superTiebreak: true }
      : { a: p.gamesA, b: p.gamesB, tiebreak: p.isTiebreak };

    if (p.isTiebreak && !p.superTiebreak) {
      scoreEntry.tbA = p.pointIndexA;
      scoreEntry.tbB = p.pointIndexB;
    }

    p.sets.push(scoreEntry);
    if (winner === 'A') p.setsWonA += 1;
    else p.setsWonB += 1;

    p.pointIndexA = 0;
    p.pointIndexB = 0;
    p.advTeam = null;
    p.gamesA = 0;
    p.gamesB = 0;
    p.isTiebreak = false;

    if (p.setsWonA >= p.setsToWin || p.setsWonB >= p.setsToWin) {
      p.matchWinner = winner;
      p.matchPoint = null;
      var summary = p.sets.map(function (s) {
        if (s.tbA !== undefined && s.tbB !== undefined) {
          return s.a + '-' + s.b + '(' + Math.min(s.tbA, s.tbB) + ')';
        }
        return s.a + '-' + s.b;
      }).join(' · ');
      addHistoryEntry(state, {
        mode: 'padel_tennis',
        presetId: state.meta.activePresetId,
        scoreSummary: summary,
        winner: winner
      });
      effects.push({ type: 'sound', sound: 'gong' });
      effects.push({ type: 'match_finished', winner: winner });
    } else {
      p.currentSet += 1;
      if (p.finalSetSuperTb && p.setsWonA === p.setsToWin - 1 && p.setsWonB === p.setsToWin - 1) {
        p.isTiebreak = true;
        p.superTiebreak = true;
      }
      effects.push({ type: 'sound', sound: 'bell' });
    }
  }

  function finishPadelGame(state, winner, effects) {
    var p = state.padel;
    if (winner === 'A') p.gamesA += 1;
    else p.gamesB += 1;

    p.pointIndexA = 0;
    p.pointIndexB = 0;
    p.advTeam = null;
    p.server = otherSide(p.server);

    var gW = winner === 'A' ? p.gamesA : p.gamesB;
    var gL = winner === 'A' ? p.gamesB : p.gamesA;

    if (gW >= p.gamesToWinSet && gW - gL >= 2) {
      finishPadelSet(state, winner, effects);
    } else if (p.gamesA === p.gamesToWinSet && p.gamesB === p.gamesToWinSet) {
      p.isTiebreak = true;
      p.superTiebreak = false;
      effects.push({ type: 'sound', sound: 'pip' });
    }
  }

  function handlePadelScorePoint(state, team, effects) {
    var p = state.padel;
    if (p.matchWinner) return;
    if (team !== 'A' && team !== 'B') return;

    p.totalPointsPlayed += 1;

    if (p.isTiebreak) {
      if (team === 'A') p.pointIndexA += 1;
      else p.pointIndexB += 1;

      var ptsTotal = p.pointIndexA + p.pointIndexB;
      if (ptsTotal % 2 === 1) {
        p.server = otherSide(p.server);
      }

      var target = p.superTiebreak ? p.superTiebreakTarget : p.tiebreakTarget;
      var myPts = team === 'A' ? p.pointIndexA : p.pointIndexB;
      var oppPts = team === 'A' ? p.pointIndexB : p.pointIndexA;

      if (myPts >= target && myPts - oppPts >= 2) {
        if (!p.superTiebreak) {
          if (team === 'A') p.gamesA += 1;
          else p.gamesB += 1;
        }
        finishPadelSet(state, team, effects);
      }
      updatePadelMatchPoint(p);
      return;
    }

    var myIdx = team === 'A' ? p.pointIndexA : p.pointIndexB;
    var oppIdx = team === 'A' ? p.pointIndexB : p.pointIndexA;

    if (myIdx < 3) {
      if (team === 'A') p.pointIndexA += 1;
      else p.pointIndexB += 1;
    } else if (oppIdx < 3) {
      finishPadelGame(state, team, effects);
    } else {
      // Deuce (40:40)
      if (p.goldenPoint) {
        finishPadelGame(state, team, effects);
      } else if (p.advTeam === team) {
        finishPadelGame(state, team, effects);
      } else if (p.advTeam === otherSide(team)) {
        p.advTeam = null;
      } else {
        p.advTeam = team;
      }
    }

    updatePadelMatchPoint(p);
  }

  // ---- Apply Preset ----

  function applyPreset(state, presetId) {
    var customList = state && state.meta ? state.meta.customPresets : null;
    var preset = findPreset(presetId, customList);
    if (!preset) return deepClone(state);

    var next = deepClone(state);
    next.meta.activePresetId = preset.id;
    next.meta.mode = preset.mode;
    if (!Array.isArray(next.meta.customPresets)) next.meta.customPresets = [];
    if (!next.meta.sponsorBanner || typeof next.meta.sponsorBanner !== 'object') {
      next.meta.sponsorBanner = { active: false, title: '', subtitle: '', badge: 'PARTNER' };
    }

    var cfg = preset.config || {};
    if (preset.mode === 'padel_tennis') {
      next.padel = defaultPadelState(cfg);
    } else if (preset.mode === 'basketball') {
      next.basketball = defaultBasketballState(cfg);
    } else if (preset.mode === 'team_match') {
      next.team = defaultTeamState(cfg);
    } else if (preset.mode === 'billiards') {
      next.billiards = defaultBilliardsState(cfg);
    } else if (preset.mode === 'rounds_hiit') {
      next.hiit = defaultHiitState(cfg);
    } else if (preset.mode === 'poker') {
      next.poker = defaultPokerState(cfg);
    }

    next.undoStack = [];
    touchUpdated(next);
    return next;
  }

  // ---- Bracket Update Helpers ----

  function propagateBracketWinner(bracket, roundIndex, matchIndex, winnerName) {
    if (roundIndex + 1 >= bracket.rounds.length) {
      bracket.champion = winnerName;
      return;
    }
    var nextMatchIdx = Math.floor(matchIndex / 2);
    var nextMatch = bracket.rounds[roundIndex + 1][nextMatchIdx];
    if (!nextMatch) return;
    if (matchIndex % 2 === 0) nextMatch.p1 = winnerName;
    else nextMatch.p2 = winnerName;
    nextMatch.winner = null;
    nextMatch.score1 = null;
    nextMatch.score2 = null;
    nextMatch.status = (nextMatch.p1 && nextMatch.p2) ? 'ready' : 'pending';
  }

  // ---- Action Reducer ----

  function applyAction(prevState, action) {
    var state = deepClone(prevState);
    var effects = [];
    if (!action || typeof action.type !== 'string') {
      return { state: state, effects: effects };
    }

    var type = action.type;
    var payload = action.payload || action;

    switch (type) {
      // --- Global Actions ---
      case 'SET_MODE': {
        var allowedModes = ['padel_tennis', 'team_match', 'basketball', 'billiards', 'rounds_hiit', 'poker', 'bracket', 'presets', 'settings'];
        var targetMode = payload.mode || action.mode;
        if (allowedModes.indexOf(targetMode) !== -1) {
          state.meta.mode = targetMode;
          touchUpdated(state);
        }
        break;
      }

      case 'LOAD_PRESET':
      case 'APPLY_PRESET': {
        var pid = payload.presetId || action.presetId;
        var loaded = applyPreset(state, pid);
        state = loaded;
        break;
      }

      case 'SAVE_CUSTOM_PRESET': {
        var cpMode = payload.mode || action.mode;
        if (ALLOWED_PRESET_MODES.indexOf(cpMode) === -1) break;
        var titleRu = sanitizeText(payload.titleRu !== undefined ? payload.titleRu : action.titleRu, 48);
        var titleEn = sanitizeText(payload.titleEn !== undefined ? payload.titleEn : action.titleEn, 48);
        if (!titleRu && !titleEn) break;
        if (!Array.isArray(state.meta.customPresets)) state.meta.customPresets = [];
        var rawCpId = sanitizeText(payload.id !== undefined ? payload.id : action.id, 48);
        var cpId = rawCpId || ('custom_' + Date.now() + '_' + Math.floor(Math.random() * 1000));
        var cpCfg = (payload.config && typeof payload.config === 'object')
          ? deepClone(payload.config)
          : ((action.config && typeof action.config === 'object') ? deepClone(action.config) : {});
        var cpObj = {
          id: cpId,
          titleRu: titleRu || titleEn,
          titleEn: titleEn || titleRu,
          mode: cpMode,
          badge: 'CUSTOM',
          isCustom: true,
          isPro: false,
          config: cpCfg
        };
        var existingCpIdx = -1;
        for (var cpi = 0; cpi < state.meta.customPresets.length; cpi++) {
          if (state.meta.customPresets[cpi] && state.meta.customPresets[cpi].id === cpId) {
            existingCpIdx = cpi;
            break;
          }
        }
        if (existingCpIdx >= 0) {
          state.meta.customPresets[existingCpIdx] = cpObj;
        } else {
          state.meta.customPresets.push(cpObj);
          if (state.meta.customPresets.length > MAX_CUSTOM_PRESETS) {
            state.meta.customPresets = state.meta.customPresets.slice(state.meta.customPresets.length - MAX_CUSTOM_PRESETS);
          }
        }
        touchUpdated(state);
        break;
      }

      case 'DELETE_CUSTOM_PRESET': {
        var delCpId = sanitizeText(payload.id !== undefined ? payload.id : action.id, 48);
        if (delCpId && Array.isArray(state.meta.customPresets)) {
          state.meta.customPresets = state.meta.customPresets.filter(function (p) {
            return p && p.id !== delCpId;
          });
          touchUpdated(state);
        }
        break;
      }

      case 'SET_SPONSOR_BANNER': {
        var curBanner = (state.meta.sponsorBanner && typeof state.meta.sponsorBanner === 'object')
          ? state.meta.sponsorBanner
          : { active: false, title: '', subtitle: '', badge: 'PARTNER' };
        var nextBanner = {
          active: payload.active !== undefined ? Boolean(payload.active) : (action.active !== undefined ? Boolean(action.active) : Boolean(curBanner.active)),
          title: payload.title !== undefined ? sanitizeText(payload.title, 64) : (action.title !== undefined ? sanitizeText(action.title, 64) : (curBanner.title || '')),
          subtitle: payload.subtitle !== undefined ? sanitizeText(payload.subtitle, 120) : (action.subtitle !== undefined ? sanitizeText(action.subtitle, 120) : (curBanner.subtitle || '')),
          badge: payload.badge !== undefined ? (sanitizeText(payload.badge, 24) || 'PARTNER') : (action.badge !== undefined ? (sanitizeText(action.badge, 24) || 'PARTNER') : (curBanner.badge || 'PARTNER'))
        };
        state.meta.sponsorBanner = nextBanner;
        touchUpdated(state);
        break;
      }

      case 'TOGGLE_SPONSOR_BANNER': {
        var tbBanner = (state.meta.sponsorBanner && typeof state.meta.sponsorBanner === 'object')
          ? deepClone(state.meta.sponsorBanner)
          : { active: false, title: '', subtitle: '', badge: 'PARTNER' };
        tbBanner.active = payload.active !== undefined ? Boolean(payload.active) : !tbBanner.active;
        state.meta.sponsorBanner = tbBanner;
        touchUpdated(state);
        break;
      }

      case 'START_PRO_DEMO': {
        var sec = clampNumber(payload.seconds || action.seconds, 5, 60, 15);
        state.meta.demo = {
          active: true,
          targetMode: payload.targetMode || action.targetMode || state.meta.mode,
          presetId: payload.presetId || action.presetId || null,
          secondsLeft: sec,
          totalSeconds: sec
        };
        if (state.meta.demo.presetId) {
          var savedDemo = deepClone(state.meta.demo);
          state = applyPreset(state, savedDemo.presetId);
          state.meta.demo = savedDemo;
        } else if (state.meta.demo.targetMode) {
          state.meta.mode = state.meta.demo.targetMode;
        }
        touchUpdated(state);
        break;
      }

      case 'END_PRO_DEMO': {
        state.meta.demo.active = false;
        state.meta.demo.secondsLeft = 0;
        touchUpdated(state);
        break;
      }

      case 'UNLOCK_PRO': {
        state.meta.isProUnlocked = true;
        state.meta.proPlan = sanitizeText(payload.plan || action.plan || 'lifetime', 24) || 'lifetime';
        state.meta.demo.active = false;
        state.meta.demo.secondsLeft = 0;
        touchUpdated(state);
        effects.push({ type: 'sound', sound: 'bell' });
        break;
      }

      case 'SET_THEME': {
        var theme = payload.theme || action.theme;
        if (theme === 'alabaster' || theme === 'graphite' || theme === 'sand' || theme === 'dark' || theme === 'light') {
          state.meta.theme = theme;
          touchUpdated(state);
        }
        break;
      }

      case 'SET_LANG': {
        var lang = payload.lang || action.lang;
        if (lang === 'ru' || lang === 'en') {
          state.meta.lang = lang;
          touchUpdated(state);
        }
        break;
      }

      case 'SET_VOLUME': {
        state.meta.volume = clampNumber(payload.volume !== undefined ? payload.volume : action.volume, 0, 1, 0.75);
        touchUpdated(state);
        break;
      }

      case 'SET_OLED_GUARD': {
        state.meta.oledGuard = Boolean(payload.enabled !== undefined ? payload.enabled : action.enabled);
        touchUpdated(state);
        break;
      }

      case 'SET_TEAM_META': {
        var side = payload.side || action.side;
        if (side === 'A' || side === 'B') {
          var t = state.teams[side];
          if (payload.name !== undefined || action.name !== undefined) {
            var nm = sanitizeText(payload.name !== undefined ? payload.name : action.name, 32);
            if (nm) t.name = nm;
          }
          var colorKey = payload.colorKey !== undefined ? payload.colorKey : action.colorKey;
          if (colorKey && TEAM_COLORS[colorKey]) {
            t.colorKey = colorKey;
          }
          if (payload.logoDataUrl !== undefined || action.logoDataUrl !== undefined) {
            var rawLogo = payload.logoDataUrl !== undefined ? payload.logoDataUrl : action.logoDataUrl;
            t.logoDataUrl = rawLogo === null ? null : sanitizeLogoDataUrl(rawLogo);
          }
          touchUpdated(state);
        }
        break;
      }

      case 'SWAP_SIDES': {
        pushUndo(state, prevState);
        var tmpTeam = state.teams.A;
        state.teams.A = state.teams.B;
        state.teams.B = tmpTeam;
        state.padel.server = otherSide(state.padel.server);
        state.team.server = otherSide(state.team.server);
        state.basketball.possession = otherSide(state.basketball.possession);
        state.billiards.activePlayer = otherSide(state.billiards.activePlayer);
        touchUpdated(state);
        break;
      }

      case 'UNDO': {
        if (Array.isArray(prevState.undoStack) && prevState.undoStack.length > 0) {
          var stackCopy = prevState.undoStack.slice();
          var snapshot = stackCopy.pop();
          var restored = deepClone(snapshot);
          // Preserve persistent meta preferences & history & pro status
          restored.meta.history = deepClone(prevState.meta.history || []);
          restored.meta.customPresets = deepClone(prevState.meta.customPresets || []);
          restored.meta.sponsorBanner = deepClone(prevState.meta.sponsorBanner || { active: false, title: '', subtitle: '', badge: 'PARTNER' });
          restored.meta.isProUnlocked = prevState.meta.isProUnlocked;
          restored.meta.proPlan = prevState.meta.proPlan;
          restored.meta.demo = deepClone(prevState.meta.demo);
          restored.meta.theme = prevState.meta.theme;
          restored.meta.lang = prevState.meta.lang;
          restored.meta.volume = prevState.meta.volume;
          restored.meta.oledGuard = prevState.meta.oledGuard;
          restored.undoStack = stackCopy;
          restored.meta.updatedAt = Date.now();
          return { state: restored, effects: effects };
        }
        break;
      }

      case 'RESET_MATCH': {
        pushUndo(state, prevState);
        var presetId = state.meta.activePresetId;
        var mode = state.meta.mode;
        var pObj = findPreset(presetId, state.meta.customPresets);
        var keptCustomPresets = deepClone(state.meta.customPresets || []);
        var keptSponsorBanner = deepClone(state.meta.sponsorBanner || { active: false, title: '', subtitle: '', badge: 'PARTNER' });
        if (pObj && pObj.mode === mode) {
          var resetState = applyPreset(state, presetId);
          resetState.undoStack = state.undoStack;
          state = resetState;
        } else {
          if (mode === 'padel_tennis') state.padel = defaultPadelState();
          else if (mode === 'basketball') state.basketball = defaultBasketballState();
          else if (mode === 'team_match') state.team = defaultTeamState();
          else if (mode === 'billiards') state.billiards = defaultBilliardsState();
          else if (mode === 'rounds_hiit') state.hiit = defaultHiitState();
          else if (mode === 'poker') state.poker = defaultPokerState();
        }
        state.meta.customPresets = keptCustomPresets;
        state.meta.sponsorBanner = keptSponsorBanner;
        touchUpdated(state);
        break;
      }

      case 'SAVE_TO_HISTORY': {
        addHistoryEntry(state, {
          mode: payload.mode || action.mode || state.meta.mode,
          presetId: payload.presetId || action.presetId || state.meta.activePresetId,
          scoreSummary: sanitizeText(payload.scoreSummary || action.scoreSummary || '', 80),
          winner: payload.winner || action.winner || null
        });
        touchUpdated(state);
        break;
      }

      case 'TRIGGER_SOUND': {
        var snd = sanitizeText(payload.sound || action.sound || 'pip', 24);
        effects.push({ type: 'sound', sound: snd });
        break;
      }

      // --- Padel / Tennis Actions ---
      case 'SCORE_POINT': {
        pushUndo(state, prevState);
        handlePadelScorePoint(state, payload.team || action.team, effects);
        touchUpdated(state);
        break;
      }

      case 'DECREMENT_POINT': {
        var dTeam = payload.team || action.team;
        if (dTeam === 'A' || dTeam === 'B') {
          pushUndo(state, prevState);
          var pad = state.padel;
          var decremented = false;
          if (pad.isTiebreak) {
            var prevPtsTotal = pad.pointIndexA + pad.pointIndexB;
            if (dTeam === 'A' && pad.pointIndexA > 0) {
              pad.pointIndexA -= 1;
              decremented = true;
            }
            if (dTeam === 'B' && pad.pointIndexB > 0) {
              pad.pointIndexB -= 1;
              decremented = true;
            }
            if (decremented && prevPtsTotal % 2 === 1) {
              pad.server = otherSide(pad.server);
            }
          } else {
            if (pad.advTeam === dTeam) {
              pad.advTeam = null;
              decremented = true;
            } else {
              if (dTeam === 'A' && pad.pointIndexA > 0) {
                pad.pointIndexA -= 1;
                decremented = true;
              }
              if (dTeam === 'B' && pad.pointIndexB > 0) {
                pad.pointIndexB -= 1;
                decremented = true;
              }
            }
          }
          if (decremented && pad.totalPointsPlayed > 0) {
            pad.totalPointsPlayed -= 1;
          }
          pad.matchWinner = null;
          updatePadelMatchPoint(pad);
          appendMatchEvent(state, 'DECREMENT_POINT', pad.pointIndexA + ':' + pad.pointIndexB, dTeam);
          touchUpdated(state);
        }
        break;
      }

      case 'TOGGLE_GOLDEN_POINT': {
        pushUndo(state, prevState);
        state.padel.goldenPoint = !state.padel.goldenPoint;
        if (state.padel.goldenPoint) state.padel.advTeam = null;
        updatePadelMatchPoint(state.padel);
        touchUpdated(state);
        break;
      }

      case 'TOGGLE_SERVER': {
        pushUndo(state, prevState);
        state.padel.server = otherSide(state.padel.server);
        state.team.server = otherSide(state.team.server);
        touchUpdated(state);
        break;
      }

      // --- Basketball Actions ---
      case 'BBALL_ADD_POINTS': {
        var bTeam = payload.team || action.team;
        var bPts = Math.floor(Number(payload.points !== undefined ? payload.points : action.points) || 1);
        if (bTeam === 'A' || bTeam === 'B') {
          pushUndo(state, prevState);
          if (bTeam === 'A') state.basketball.scoreA = Math.max(0, state.basketball.scoreA + bPts);
          else state.basketball.scoreB = Math.max(0, state.basketball.scoreB + bPts);
          touchUpdated(state);
        }
        break;
      }

      case 'BBALL_TOGGLE_CLOCK': {
        var bb = state.basketball;
        if (!bb.running && bb.gameClockMs <= 0) break;
        bb.running = !bb.running;
        effects.push({ type: 'sound', sound: bb.running ? 'whistle' : 'pip' });
        touchUpdated(state);
        break;
      }

      case 'BBALL_RESET_SHOT_CLOCK': {
        var b = state.basketball;
        var reqSec = payload.seconds !== undefined ? Number(payload.seconds) : (action.seconds !== undefined ? Number(action.seconds) : b.shotClockMax);
        var validSec = clampNumber(reqSec, 1, b.shotClockMax, b.shotClockMax);
        b.shotClockMs = Math.min(validSec * 1000, b.gameClockMs);
        touchUpdated(state);
        break;
      }

      case 'BBALL_ADD_FOUL': {
        var fTeam = payload.team || action.team;
        var fDelta = Math.floor(Number(payload.delta !== undefined ? payload.delta : (action.delta !== undefined ? action.delta : 1)) || 1);
        if (fTeam === 'A' || fTeam === 'B') {
          pushUndo(state, prevState);
          if (fTeam === 'A') state.basketball.foulsA = Math.max(0, state.basketball.foulsA + fDelta);
          else state.basketball.foulsB = Math.max(0, state.basketball.foulsB + fDelta);
          touchUpdated(state);
        }
        break;
      }

      case 'BBALL_USE_TIMEOUT': {
        var toTeam = payload.team || action.team;
        if (toTeam === 'A' && state.basketball.timeoutsA > 0) {
          pushUndo(state, prevState);
          state.basketball.timeoutsA -= 1;
          state.basketball.running = false;
          effects.push({ type: 'sound', sound: 'whistle' });
          touchUpdated(state);
        } else if (toTeam === 'B' && state.basketball.timeoutsB > 0) {
          pushUndo(state, prevState);
          state.basketball.timeoutsB -= 1;
          state.basketball.running = false;
          effects.push({ type: 'sound', sound: 'whistle' });
          touchUpdated(state);
        }
        break;
      }

      case 'BBALL_NEXT_PERIOD': {
        pushUndo(state, prevState);
        var bk = state.basketball;
        var maxP = bk.maxPeriods || 4;
        var enteringOvertime = bk.period >= maxP;
        bk.running = false;
        bk.period += 1;
        bk.gameClockMs = enteringOvertime ? (bk.overtimeDurationMs || 300000) : bk.periodDurationMs;
        bk.shotClockMs = Math.min(bk.shotClockMax * 1000, bk.gameClockMs);
        if (!enteringOvertime) {
          bk.foulsA = 0;
          bk.foulsB = 0;
        }
        bk.possession = otherSide(bk.possession);
        appendMatchEvent(state, 'BBALL_NEXT_PERIOD', enteringOvertime ? ('OT P' + bk.period) : ('Q' + bk.period), '');
        effects.push({ type: 'sound', sound: 'gong' });
        touchUpdated(state);
        break;
      }

      case 'BBALL_TOGGLE_POSSESSION': {
        pushUndo(state, prevState);
        state.basketball.possession = otherSide(state.basketball.possession);
        touchUpdated(state);
        break;
      }

      // --- Team Match Actions ---
      case 'TEAM_ADD_SCORE': {
        var tTeam = payload.team || action.team;
        var tDelta = Math.floor(Number(payload.delta !== undefined ? payload.delta : (action.delta !== undefined ? action.delta : 1)) || 1);
        if (tTeam === 'A' || tTeam === 'B') {
          pushUndo(state, prevState);
          var tm = state.team;
          var prevScore = tTeam === 'A' ? tm.scoreA : tm.scoreB;
          if (tTeam === 'A') tm.scoreA = Math.max(0, tm.scoreA + tDelta);
          else tm.scoreB = Math.max(0, tm.scoreB + tDelta);
          var nextScore = tTeam === 'A' ? tm.scoreA : tm.scoreB;

          // Auto-release oldest opponent minor penalty on goal in penalty sports
          if (!tm.rallyMode && tDelta > 0 && (tm.sport === 'hockey' || tm.sport === 'futsal' || tm.sport === 'handball')) {
            var oppPenKey = tTeam === 'A' ? 'penaltiesB' : 'penaltiesA';
            if (Array.isArray(tm[oppPenKey]) && tm[oppPenKey].length > 0) {
              var releaseIdx = -1;
              for (var pi = 0; pi < tm[oppPenKey].length; pi++) {
                if (tm[oppPenKey][pi] && tm[oppPenKey][pi].kind === 'minor') {
                  releaseIdx = pi;
                  break;
                }
              }
              if (releaseIdx >= 0) {
                tm[oppPenKey].splice(releaseIdx, 1);
              }
            }
          }

          // Roll back table tennis serve count/server when decrementing a point
          if (tm.rallyMode && tm.sport === 'table_tennis' && tDelta < 0 && nextScore < prevScore) {
            var isDecidingDec = tm.setsToWin > 1 && tm.setsA === tm.setsToWin - 1 && tm.setsB === tm.setsToWin - 1;
            var targetPtsDec = isDecidingDec && tm.decidingSetPoints > 0 ? tm.decidingSetPoints : tm.targetSetPoints;
            var deucePointDec = targetPtsDec > 1 && tm.scoreA >= targetPtsDec - 1 && tm.scoreB >= targetPtsDec - 1;
            if (deucePointDec) {
              tm.server = otherSide(tm.server);
              tm.serveCount = 0;
            } else if (tm.serveCount > 0) {
              tm.serveCount -= 1;
            } else {
              tm.server = otherSide(tm.server);
              tm.serveCount = 1;
            }
          }

          // Rally mode automatic set completion & table tennis serve rotation
          if (tm.rallyMode && !tm.matchWinner && tDelta > 0) {
            var isDeciding = tm.setsToWin > 1 && tm.setsA === tm.setsToWin - 1 && tm.setsB === tm.setsToWin - 1;
            var targetPts = isDeciding && tm.decidingSetPoints > 0 ? tm.decidingSetPoints : tm.targetSetPoints;

            if (tm.sport === 'table_tennis') {
              var deucePoint = targetPts > 1 && tm.scoreA >= targetPts - 1 && tm.scoreB >= targetPts - 1;
              if (deucePoint) {
                tm.server = otherSide(tm.server);
                tm.serveCount = 0;
              } else {
                tm.serveCount += 1;
                if (tm.serveCount >= 2) {
                  tm.server = otherSide(tm.server);
                  tm.serveCount = 0;
                }
              }
            }

            if (targetPts > 0) {
              var scW = tTeam === 'A' ? tm.scoreA : tm.scoreB;
              var scL = tTeam === 'A' ? tm.scoreB : tm.scoreA;
              if (scW >= targetPts && scW - scL >= 2) {
                tm.setHistory.push({ a: tm.scoreA, b: tm.scoreB });
                if (tTeam === 'A') tm.setsA += 1;
                else tm.setsB += 1;
                tm.scoreA = 0;
                tm.scoreB = 0;
                tm.serveCount = 0;
                tm.server = otherSide(tm.server);
                if (tm.setsToWin > 0 && (tm.setsA >= tm.setsToWin || tm.setsB >= tm.setsToWin)) {
                  tm.matchWinner = tTeam;
                  addHistoryEntry(state, {
                    mode: 'team_match',
                    presetId: state.meta.activePresetId,
                    scoreSummary: tm.setsA + ':' + tm.setsB + ' (' + tm.setHistory.map(function (s) { return s.a + '-' + s.b; }).join(', ') + ')',
                    winner: tTeam
                  });
                  effects.push({ type: 'sound', sound: 'gong' });
                  effects.push({ type: 'match_finished', winner: tTeam });
                } else {
                  effects.push({ type: 'sound', sound: 'bell' });
                }
              }
            }
          }
          appendMatchEvent(state, 'TEAM_ADD_SCORE', (tDelta >= 0 ? '+' : '') + tDelta + ' (' + tm.scoreA + ':' + tm.scoreB + ')', tTeam);
          touchUpdated(state);
        }
        break;
      }

      case 'TEAM_ADD_PENALTY': {
        var pTeam = payload.team || action.team;
        if (pTeam === 'A' || pTeam === 'B') {
          var penKey = pTeam === 'A' ? 'penaltiesA' : 'penaltiesB';
          if (!Array.isArray(state.team[penKey])) state.team[penKey] = [];
          if (state.team[penKey].length < MAX_ACTIVE_PENALTIES) {
            pushUndo(state, prevState);
            var penDur = clampNumber(payload.durationMs !== undefined ? payload.durationMs : action.durationMs, 1000, 3600000, 120000);
            var penKind = sanitizeText(payload.kind || action.kind || 'minor', 24) || 'minor';
            var penPlayer = sanitizeText(payload.player || action.player || '', 24);
            var penObj = {
              id: 'pen_' + Date.now() + '_' + Math.floor(Math.random() * 10000),
              player: penPlayer,
              kind: penKind,
              remainingMs: penDur,
              durationMs: penDur
            };
            state.team[penKey].push(penObj);
            appendMatchEvent(state, 'TEAM_ADD_PENALTY', penKind + (penPlayer ? ' #' + penPlayer : '') + ' ' + Math.round(penDur / 1000) + 's', pTeam);
            touchUpdated(state);
          }
        }
        break;
      }

      case 'TEAM_CLEAR_PENALTY': {
        var cpTeam = payload.team || action.team;
        var cpId = payload.id !== undefined ? payload.id : action.id;
        if (cpTeam === 'A' || cpTeam === 'B') {
          var cpKey = cpTeam === 'A' ? 'penaltiesA' : 'penaltiesB';
          if (Array.isArray(state.team[cpKey]) && state.team[cpKey].length > 0) {
            pushUndo(state, prevState);
            if (cpId) {
              state.team[cpKey] = state.team[cpKey].filter(function (p) { return p.id !== cpId; });
            } else {
              state.team[cpKey].shift();
            }
            appendMatchEvent(state, 'TEAM_CLEAR_PENALTY', cpId || 'oldest', cpTeam);
            touchUpdated(state);
          }
        }
        break;
      }

      case 'TEAM_TOGGLE_CLOCK': {
        if (state.team.periodDurationMs > 0) {
          if (!state.team.running && state.team.clockMs <= 0) break;
          state.team.running = !state.team.running;
          effects.push({ type: 'sound', sound: state.team.running ? 'whistle' : 'pip' });
          touchUpdated(state);
        }
        break;
      }

      case 'TEAM_ADD_FOUL': {
        var tfTeam = payload.team || action.team;
        var tfDelta = Math.floor(Number(payload.delta !== undefined ? payload.delta : (action.delta !== undefined ? action.delta : 1)) || 1);
        if (tfTeam === 'A' || tfTeam === 'B') {
          pushUndo(state, prevState);
          if (tfTeam === 'A') state.team.foulsA = Math.max(0, state.team.foulsA + tfDelta);
          else state.team.foulsB = Math.max(0, state.team.foulsB + tfDelta);
          touchUpdated(state);
        }
        break;
      }

      case 'TEAM_NEXT_PERIOD': {
        pushUndo(state, prevState);
        state.team.running = false;
        state.team.period += 1;
        state.team.clockMs = state.team.periodDurationMs;
        state.team.foulsA = 0;
        state.team.foulsB = 0;
        effects.push({ type: 'sound', sound: 'gong' });
        touchUpdated(state);
        break;
      }

      case 'TEAM_WIN_SET': {
        var wTeam = payload.team || action.team;
        if (wTeam === 'A' || wTeam === 'B') {
          pushUndo(state, prevState);
          var tms = state.team;
          tms.setHistory.push({ a: tms.scoreA, b: tms.scoreB });
          if (wTeam === 'A') tms.setsA += 1;
          else tms.setsB += 1;
          tms.scoreA = 0;
          tms.scoreB = 0;
          tms.serveCount = 0;
          if (tms.setsToWin > 0 && (tms.setsA >= tms.setsToWin || tms.setsB >= tms.setsToWin)) {
            tms.matchWinner = wTeam;
            addHistoryEntry(state, {
              mode: 'team_match',
              presetId: state.meta.activePresetId,
              scoreSummary: tms.setsA + ':' + tms.setsB + ' (' + tms.setHistory.map(function (s) { return s.a + '-' + s.b; }).join(', ') + ')',
              winner: wTeam
            });
            effects.push({ type: 'sound', sound: 'gong' });
            effects.push({ type: 'match_finished', winner: wTeam });
          } else {
            effects.push({ type: 'sound', sound: 'bell' });
          }
          touchUpdated(state);
        }
        break;
      }

      // --- Billiards Actions ---
      case 'BILLIARDS_ADD_POINTS': {
        var blTeam = payload.team || action.team || state.billiards.activePlayer;
        var blPts = Math.floor(Number(payload.points !== undefined ? payload.points : (action.points !== undefined ? action.points : 1)) || 1);
        if (blTeam === 'A' || blTeam === 'B') {
          pushUndo(state, prevState);
          var bl = state.billiards;
          if (blTeam === 'A') bl.scoreA = Math.max(0, bl.scoreA + blPts);
          else bl.scoreB = Math.max(0, bl.scoreB + blPts);
          touchUpdated(state);
        }
        break;
      }

      case 'BILLIARDS_SNOOKER_BALL': {
        pushUndo(state, prevState);
        var sn = state.billiards;
        var pts = clampNumber(payload.points !== undefined ? payload.points : action.points, 1, 7, 1);
        var isFoul = Boolean(payload.foul !== undefined ? payload.foul : action.foul);

        if (isFoul) {
          var foulPts = Math.max(4, pts);
          var opp = otherSide(sn.activePlayer);
          if (opp === 'A') sn.scoreA += foulPts;
          else sn.scoreB += foulPts;
          sn.currentBreak = 0;
          sn.activePlayer = opp;
        } else {
          if (sn.activePlayer === 'A') {
            sn.scoreA += pts;
            sn.currentBreak += pts;
            if (sn.currentBreak > sn.highestBreakA) sn.highestBreakA = sn.currentBreak;
          } else {
            sn.scoreB += pts;
            sn.currentBreak += pts;
            if (sn.currentBreak > sn.highestBreakB) sn.highestBreakB = sn.currentBreak;
          }
          if (pts === 1 && sn.redsRemaining > 0) {
            sn.redsRemaining -= 1;
          }
        }
        touchUpdated(state);
        break;
      }

      case 'BILLIARDS_END_BREAK': {
        pushUndo(state, prevState);
        state.billiards.currentBreak = 0;
        state.billiards.activePlayer = otherSide(state.billiards.activePlayer);
        touchUpdated(state);
        break;
      }

      case 'BILLIARDS_WIN_FRAME': {
        var fwTeam = payload.team || action.team || state.billiards.activePlayer;
        if (fwTeam === 'A' || fwTeam === 'B') {
          pushUndo(state, prevState);
          var br = state.billiards;
          if (fwTeam === 'A') br.framesA += 1;
          else br.framesB += 1;
          br.scoreA = 0;
          br.scoreB = 0;
          br.currentBreak = 0;
          br.redsRemaining = br.variant === 'snooker' ? 15 : 0;
          if (br.framesA >= br.framesToWin || br.framesB >= br.framesToWin) {
            br.matchWinner = fwTeam;
            addHistoryEntry(state, {
              mode: 'billiards',
              presetId: state.meta.activePresetId,
              scoreSummary: br.framesA + ':' + br.framesB,
              winner: fwTeam
            });
            effects.push({ type: 'sound', sound: 'gong' });
            effects.push({ type: 'match_finished', winner: fwTeam });
          } else {
            effects.push({ type: 'sound', sound: 'bell' });
          }
          touchUpdated(state);
        }
        break;
      }

      // --- HIIT / Rounds Actions ---
      case 'HIIT_TOGGLE': {
        var h = state.hiit;
        if (h.completed) {
          h.completed = false;
          h.round = 1;
          h.phase = h.prepMs > 0 ? 'prep' : 'work';
          h.phaseRemainingMs = h.prepMs > 0 ? h.prepMs : h.workMs;
          h.running = true;
          effects.push({ type: 'sound', sound: h.phase === 'work' ? 'gong' : 'pip' });
        } else if (h.phase === 'idle') {
          h.phase = h.prepMs > 0 ? 'prep' : 'work';
          h.phaseRemainingMs = h.prepMs > 0 ? h.prepMs : h.workMs;
          h.running = true;
          effects.push({ type: 'sound', sound: h.phase === 'work' ? 'gong' : 'pip' });
        } else {
          h.running = !h.running;
        }
        touchUpdated(state);
        break;
      }

      case 'HIIT_SKIP_PHASE': {
        advanceHiitPhase(state.hiit, effects);
        touchUpdated(state);
        break;
      }

      case 'HIIT_RESET': {
        var hr = state.hiit;
        hr.running = false;
        hr.completed = false;
        hr.phase = 'idle';
        hr.round = 1;
        hr.phaseRemainingMs = hr.workMs;
        touchUpdated(state);
        break;
      }

      case 'HIIT_CONFIGURE': {
        var hc = state.hiit;
        if (payload.totalRounds !== undefined) hc.totalRounds = clampNumber(payload.totalRounds, 1, 99, hc.totalRounds);
        if (payload.prepMs !== undefined) hc.prepMs = clampNumber(payload.prepMs, 0, 60000, hc.prepMs);
        if (payload.workMs !== undefined) hc.workMs = clampNumber(payload.workMs, 5000, 3600000, hc.workMs);
        if (payload.restMs !== undefined) hc.restMs = clampNumber(payload.restMs, 0, 600000, hc.restMs);
        if (payload.variant !== undefined) hc.variant = sanitizeText(payload.variant, 24) || hc.variant;
        hc.running = false;
        hc.completed = false;
        hc.phase = 'idle';
        hc.round = 1;
        hc.phaseRemainingMs = hc.workMs;
        touchUpdated(state);
        break;
      }

      // --- Poker Actions ---
      case 'POKER_TOGGLE_CLOCK': {
        state.poker.running = !state.poker.running;
        touchUpdated(state);
        break;
      }

      case 'POKER_NEXT_LEVEL': {
        var pk = state.poker;
        var nextIdx = pk.levelIndex + 1;
        if (nextIdx >= pk.blindSchedule.length) {
          pk.running = false;
          break;
        }
        if (!state.meta.isProUnlocked && !state.meta.demo.active && nextIdx >= 3) {
          pk.running = false;
          effects.push({ type: 'pro_gate', feature: 'poker_full_schedule' });
          touchUpdated(state);
          break;
        }
        pk.levelIndex = nextIdx;
        pk.levelRemainingMs = pk.blindSchedule[nextIdx].durationSec * 1000;
        effects.push({ type: 'sound', sound: 'bell' });
        touchUpdated(state);
        break;
      }

      case 'POKER_PREV_LEVEL': {
        var pkp = state.poker;
        if (pkp.levelIndex > 0) {
          pkp.levelIndex -= 1;
          pkp.levelRemainingMs = pkp.blindSchedule[pkp.levelIndex].durationSec * 1000;
          touchUpdated(state);
        }
        break;
      }

      case 'POKER_PLAYER_JOIN': {
        pushUndo(state, prevState);
        state.poker.totalEntries += 1;
        state.poker.activePlayers += 1;
        touchUpdated(state);
        break;
      }

      case 'POKER_PLAYER_BUST': {
        if (state.poker.activePlayers > 0) {
          pushUndo(state, prevState);
          state.poker.activePlayers -= 1;
          touchUpdated(state);
        }
        break;
      }

      case 'POKER_ADD_REBUY': {
        pushUndo(state, prevState);
        state.poker.rebuys += 1;
        touchUpdated(state);
        break;
      }

      case 'POKER_ADD_ADDON': {
        pushUndo(state, prevState);
        state.poker.addons += 1;
        touchUpdated(state);
        break;
      }

      case 'POKER_SET_PAYOUT_MODE': {
        var pm = payload.payoutMode || action.payoutMode;
        if (pm === 'top2' || pm === 'top3' || pm === 'top4') {
          state.poker.payoutMode = pm;
          touchUpdated(state);
        }
        break;
      }

      case 'POKER_UPDATE_CONFIG': {
        var pku = state.poker;
        if (payload.tournamentName !== undefined) {
          var tName = sanitizeText(payload.tournamentName, 48);
          if (tName) pku.tournamentName = tName;
        }
        if (payload.startingStack !== undefined) pku.startingStack = clampNumber(payload.startingStack, 100, 1000000, pku.startingStack);
        if (payload.buyInAmount !== undefined) pku.buyInAmount = clampNumber(payload.buyInAmount, 0, 1000000, pku.buyInAmount);
        if (payload.rebuyAmount !== undefined) pku.rebuyAmount = clampNumber(payload.rebuyAmount, 0, 1000000, pku.rebuyAmount);
        if (payload.addonAmount !== undefined) pku.addonAmount = clampNumber(payload.addonAmount, 0, 1000000, pku.addonAmount);
        if (payload.totalEntries !== undefined) pku.totalEntries = clampNumber(payload.totalEntries, 0, 1000, pku.totalEntries);
        if (payload.activePlayers !== undefined) pku.activePlayers = clampNumber(payload.activePlayers, 0, 1000, pku.activePlayers);
        if (payload.payoutMode === 'top2' || payload.payoutMode === 'top3' || payload.payoutMode === 'top4') {
          pku.payoutMode = payload.payoutMode;
        }
        if (Array.isArray(payload.blindSchedule) && payload.blindSchedule.length > 0) {
          pku.blindSchedule = deepClone(payload.blindSchedule);
          pku.levelIndex = clampNumber(pku.levelIndex, 0, pku.blindSchedule.length - 1, 0);
          pku.levelRemainingMs = pku.blindSchedule[pku.levelIndex].durationSec * 1000;
        }
        touchUpdated(state);
        break;
      }

      // --- Bracket Actions ---
      case 'BRACKET_INIT': {
        var bSize = Number(payload.size || action.size || 8);
        var bParts = payload.participants || action.participants || [];
        state.bracket = buildBracket(bSize, bParts);
        if (payload.title !== undefined || action.title !== undefined) {
          var bt = sanitizeText(payload.title !== undefined ? payload.title : action.title, 48);
          if (bt) state.bracket.title = bt;
        }
        touchUpdated(state);
        break;
      }

      case 'BRACKET_REPORT_SCORE': {
        var rIdx = Number(payload.roundIndex !== undefined ? payload.roundIndex : action.roundIndex);
        var mIdx = Number(payload.matchIndex !== undefined ? payload.matchIndex : action.matchIndex);
        var round = state.bracket.rounds[rIdx];
        var match = round && round[mIdx];
        if (match) {
          pushUndo(state, prevState);
          match.score1 = payload.score1 !== undefined ? Number(payload.score1) : match.score1;
          match.score2 = payload.score2 !== undefined ? Number(payload.score2) : match.score2;
          if (match.score1 !== null && match.score2 !== null && match.score1 !== match.score2) {
            var winName = match.score1 > match.score2 ? match.p1 : match.p2;
            if (winName) {
              match.winner = winName;
              match.status = 'finished';
              propagateBracketWinner(state.bracket, rIdx, mIdx, winName);
            }
          }
          touchUpdated(state);
        }
        break;
      }

      case 'BRACKET_ADVANCE_WINNER': {
        var arIdx = Number(payload.roundIndex !== undefined ? payload.roundIndex : action.roundIndex);
        var amIdx = Number(payload.matchIndex !== undefined ? payload.matchIndex : action.matchIndex);
        var aRound = state.bracket.rounds[arIdx];
        var aMatch = aRound && aRound[amIdx];
        if (aMatch) {
          var wSlot = payload.winnerSlot || action.winnerSlot;
          var wName = payload.winner || action.winner || (wSlot === 'p1' ? aMatch.p1 : (wSlot === 'p2' ? aMatch.p2 : null));
          if (wName) {
            pushUndo(state, prevState);
            aMatch.winner = wName;
            aMatch.status = 'finished';
            propagateBracketWinner(state.bracket, arIdx, amIdx, wName);
            touchUpdated(state);
          }
        }
        break;
      }

      case 'BRACKET_LAUNCH_MATCH': {
        var lrIdx = Number(payload.roundIndex !== undefined ? payload.roundIndex : action.roundIndex);
        var lmIdx = Number(payload.matchIndex !== undefined ? payload.matchIndex : action.matchIndex);
        var lRound = state.bracket.rounds[lrIdx];
        var lMatch = lRound && lRound[lmIdx];
        if (lMatch && lMatch.p1 && lMatch.p2) {
          state.teams.A.name = sanitizeText(lMatch.p1, 32) || state.teams.A.name;
          state.teams.B.name = sanitizeText(lMatch.p2, 32) || state.teams.B.name;
          state.meta.mode = payload.targetMode || action.targetMode || 'padel_tennis';
          touchUpdated(state);
        }
        break;
      }

      default:
        break;
    }

    return { state: state, effects: effects };
  }

  // ---- HIIT Phase Transition Helper ----

  function advanceHiitPhase(hiit, effects) {
    if (hiit.phase === 'prep' || hiit.phase === 'idle') {
      hiit.phase = 'work';
      hiit.phaseRemainingMs = hiit.workMs;
      effects.push({ type: 'sound', sound: 'gong' });
    } else if (hiit.phase === 'work') {
      if (hiit.restMs > 0 && hiit.round < hiit.totalRounds) {
        hiit.phase = 'rest';
        hiit.phaseRemainingMs = hiit.restMs;
        effects.push({ type: 'sound', sound: 'gong' });
      } else if (hiit.round < hiit.totalRounds) {
        hiit.round += 1;
        hiit.phase = 'work';
        hiit.phaseRemainingMs = hiit.workMs;
        effects.push({ type: 'sound', sound: 'gong' });
      } else {
        hiit.phase = 'completed';
        hiit.running = false;
        hiit.completed = true;
        hiit.phaseRemainingMs = 0;
        effects.push({ type: 'sound', sound: 'final_pip' });
      }
    } else if (hiit.phase === 'rest') {
      if (hiit.round < hiit.totalRounds) {
        hiit.round += 1;
        hiit.phase = 'work';
        hiit.phaseRemainingMs = hiit.workMs;
        effects.push({ type: 'sound', sound: 'gong' });
      } else {
        hiit.phase = 'completed';
        hiit.running = false;
        hiit.completed = true;
        hiit.phaseRemainingMs = 0;
        effects.push({ type: 'sound', sound: 'final_pip' });
      }
    }
  }

  // ---- Deterministic Timer Tick ----

  function tick(prevState, deltaMs) {
    var state = deepClone(prevState);
    var effects = [];
    var dt = Number(deltaMs);
    if (!Number.isFinite(dt) || dt <= 0) {
      return { state: state, effects: effects };
    }

    // 1. Pro demo countdown
    if (state.meta.demo && state.meta.demo.active) {
      state.meta.demo.secondsLeft = Math.max(0, state.meta.demo.secondsLeft - dt / 1000);
      if (state.meta.demo.secondsLeft <= 0) {
        state.meta.demo.active = false;
        state.meta.demo.secondsLeft = 0;
        state.basketball.running = false;
        state.team.running = false;
        state.hiit.running = false;
        state.poker.running = false;
        effects.push({ type: 'demo_expired' });
      }
    }

    // 2. Basketball clocks
    if (state.basketball.running) {
      var bb = state.basketball;
      var nextGame = Math.max(0, bb.gameClockMs - dt);
      var nextShot = Math.max(0, bb.shotClockMs - dt);

      // Clamp shot clock to game clock if shorter
      if (nextShot > nextGame) nextShot = nextGame;

      var gameHitZero = bb.gameClockMs > 0 && nextGame === 0;
      var shotHitZero = bb.shotClockMs > 0 && nextShot === 0;

      bb.gameClockMs = nextGame;
      bb.shotClockMs = nextShot;

      if (gameHitZero || shotHitZero) {
        bb.running = false;
        effects.push({ type: 'sound', sound: 'siren' });
      }
    }

    // 3. Team match clock & active penalties
    if (state.team.running) {
      var tm = state.team;
      if (tm.periodDurationMs > 0) {
        var nextTeamClock = Math.max(0, tm.clockMs - dt);
        if (tm.clockMs > 0 && nextTeamClock === 0) {
          tm.clockMs = 0;
          tm.running = false;
          effects.push({ type: 'sound', sound: 'siren' });
        } else {
          tm.clockMs = nextTeamClock;
        }
      }
      if (Array.isArray(tm.penaltiesA) && tm.penaltiesA.length > 0) {
        tm.penaltiesA = tm.penaltiesA
          .map(function (p) { return Object.assign({}, p, { remainingMs: Math.max(0, p.remainingMs - dt) }); })
          .filter(function (p) { return p.remainingMs > 0; });
      }
      if (Array.isArray(tm.penaltiesB) && tm.penaltiesB.length > 0) {
        tm.penaltiesB = tm.penaltiesB
          .map(function (p) { return Object.assign({}, p, { remainingMs: Math.max(0, p.remainingMs - dt) }); })
          .filter(function (p) { return p.remainingMs > 0; });
      }
    }

    // 4. HIIT / Rounds timer
    if (state.hiit.running && !state.hiit.completed) {
      var h = state.hiit;
      var prevRem = h.phaseRemainingMs;
      var nextRem = Math.max(0, prevRem - dt);

      if (h.phase === 'work' && h.workMs >= 30000 && crossedSecond(prevRem, nextRem, 10)) {
        effects.push({ type: 'sound', sound: 'whistle' });
      }

      if (crossedSecond(prevRem, nextRem, 3) || crossedSecond(prevRem, nextRem, 2) || crossedSecond(prevRem, nextRem, 1)) {
        effects.push({ type: 'sound', sound: 'pip' });
      }

      h.phaseRemainingMs = nextRem;
      if (nextRem === 0) {
        advanceHiitPhase(h, effects);
      }
    }

    // 5. Poker blind clock
    if (state.poker.running) {
      var pk = state.poker;
      var nextPk = Math.max(0, pk.levelRemainingMs - dt);
      pk.levelRemainingMs = nextPk;

      if (nextPk === 0) {
        var nextIdx = pk.levelIndex + 1;
        if (nextIdx >= pk.blindSchedule.length) {
          pk.running = false;
          effects.push({ type: 'sound', sound: 'bell' });
        } else if (!state.meta.isProUnlocked && !state.meta.demo.active && nextIdx >= 3) {
          pk.running = false;
          pk.levelRemainingMs = 0;
          effects.push({ type: 'pro_gate', feature: 'poker_full_schedule' });
        } else {
          pk.levelIndex = nextIdx;
          pk.levelRemainingMs = pk.blindSchedule[nextIdx].durationSec * 1000;
          effects.push({ type: 'sound', sound: 'bell' });
        }
      }
    }

    return { state: state, effects: effects };
  }

  return {
    createInitialState: createInitialState,
    applyPreset: applyPreset,
    applyAction: applyAction,
    tick: tick,
    computePokerStats: computePokerStats,
    buildBracket: buildBracket,
    exportMatchCsv: exportMatchCsv,
    exportMatchHtml: exportMatchHtml
  };
});
