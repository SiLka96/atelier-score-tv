/* atelier · SCORE — Smartphone Referee / Dealer Remote Controller */
(function () {
  'use strict';

  var STORAGE_KEY = 'atelier_score_state_v1';
  var CHANNEL_NAME = 'atelier_score_sync';
  var PIN_STORAGE_KEY = 'atelier_match_pin';

  var Rules = window.AtelierRules;
  var Presets = window.AtelierPresets || {};
  var TEAM_COLORS = Presets.TEAM_COLORS || window.TEAM_COLORS || {};

  var POINT_LABELS = ['0', '15', '30', '40'];

  var MODES = [
    { id: 'padel_tennis', ru: 'Падел / Теннис', en: 'Padel / Tennis' },
    { id: 'basketball', ru: 'Баскетбол', en: 'Basketball' },
    { id: 'team_match', ru: 'Командный', en: 'Team Match' },
    { id: 'billiards', ru: 'Бильярд', en: 'Billiards' },
    { id: 'rounds_hiit', ru: 'Раунды / HIIT', en: 'Rounds / HIIT' },
    { id: 'poker', ru: 'Покер', en: 'Poker' }
  ];

  var PRESET_CRESTS = [
    {
      id: 'crown',
      label: 'Crown',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#262523"/><path d="M12 44L16 20l10 11 6-14 6 14 10-11 4 24H12z" fill="#D4B483"/></svg>'
    },
    {
      id: 'shield',
      label: 'Shield',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#5B7C99"/><path d="M32 12L48 19v13c0 11-7 18-16 22-9-4-16-11-16-22V19l16-7z" fill="#FAF8F5" fill-opacity="0.9"/><path d="M32 18L42 23v8c0 7-4 12-10 15-6-3-10-8-10-15v-8l10-5z" fill="#5B7C99"/></svg>'
    },
    {
      id: 'laurel',
      label: 'Laurel',
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#6E8B74"/><circle cx="32" cy="32" r="18" fill="none" stroke="#FAF8F5" stroke-width="3"/><text x="32" y="38" text-anchor="middle" font-size="18" font-family="Georgia,serif" font-weight="bold" fill="#FAF8F5">A</text></svg>'
    }
  ];

  // ---- Runtime State ----
  var isSpectatorMode = (function () {
    try {
      return window.location.search.indexOf('spectator=1') !== -1 ||
        window.location.pathname.indexOf('/spectator') !== -1;
    } catch (e) {
      return false;
    }
  })();
  if (isSpectatorMode) {
    document.documentElement.classList.add('is-spectator-mode');
    if (document.body) document.body.classList.add('is-spectator-mode');
  }

  var state = loadLocalState() || Rules.createInitialState();
  var connMode = 'local'; // 'ws' | 'rest' | 'local'
  var ws = null;
  var wsReconnectTimer = null;
  var broadcastChannel = null;
  var isHttpOrigin = /^https?:$/i.test(window.location.protocol);
  var pinRequired = false;
  var savedPin = sessionStorage.getItem(PIN_STORAGE_KEY) || '';
  var pinBuffer = '';
  var snookerFoulArmed = false;
  var toastTimer = null;
  var localTickTimer = null;
  var lastLocalTick = Date.now();
  var pendingActionAfterPin = null;
  var wakeLockSentinel = null;
  var resetArmedKey = '';
  var resetArmedTimer = null;

  // ---- DOM Refs ----
  var connBadge = document.getElementById('conn-badge');
  var connLabel = document.getElementById('conn-label');
  var btnUndo = document.getElementById('btn-undo');
  var btnLang = document.getElementById('btn-lang');
  var btnTheme = document.getElementById('btn-theme');
  var btnSwapSides = document.getElementById('btn-swap-sides');
  var modeStrip = document.getElementById('mode-strip');
  var padContainer = document.getElementById('pad-container');
  var acousticBar = document.getElementById('acoustic-bar');
  var acousticTitle = document.getElementById('acoustic-title');
  var customTitle = document.getElementById('custom-title');
  var teamCustomBody = document.getElementById('team-custom-body');
  var pinOverlay = document.getElementById('pin-overlay');
  var pinDots = document.getElementById('pin-dots');
  var pinError = document.getElementById('pin-error');
  var pinKeypad = document.getElementById('pin-keypad');
  var toastEl = document.getElementById('toast');

  // ---- Helpers ----
  function isEn() {
    return state && state.meta && state.meta.lang === 'en';
  }

  function t(ru, en) {
    return isEn() ? en : ru;
  }

  function haptic(pattern) {
    try {
      if (navigator && typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern !== undefined ? pattern : 18);
      }
    } catch (e) {}
  }

  function hapticForAction(action) {
    if (!action || !action.type) return 18;
    var type = action.type;
    if (type === 'UNDO' || type === 'RESET_MATCH' || type === 'HIIT_RESET') {
      return [40, 30, 80];
    }
    if (type === 'BBALL_ADD_FOUL' || type === 'TEAM_ADD_FOUL' || type === 'TEAM_ADD_PENALTY' || action.foul) {
      return [55, 35, 55];
    }
    if (type === 'BBALL_ADD_POINTS' && Number(action.points) >= 2) {
      return [18, 30, 18];
    }
    return 18;
  }

  function requestWakeLock() {
    if (!('wakeLock' in navigator) || !navigator.wakeLock || typeof navigator.wakeLock.request !== 'function') return;
    if (document.visibilityState !== 'visible') return;
    if (wakeLockSentinel) return;
    navigator.wakeLock.request('screen').then(function (sentinel) {
      wakeLockSentinel = sentinel;
      sentinel.addEventListener('release', function () {
        if (wakeLockSentinel === sentinel) wakeLockSentinel = null;
      });
    }).catch(function () {});
  }

  function armReset(key) {
    if (resetArmedKey === key) {
      resetArmedKey = '';
      if (resetArmedTimer) { clearTimeout(resetArmedTimer); resetArmedTimer = null; }
      return true;
    }
    resetArmedKey = key;
    if (resetArmedTimer) clearTimeout(resetArmedTimer);
    resetArmedTimer = setTimeout(function () {
      resetArmedKey = '';
      resetArmedTimer = null;
      renderPad();
    }, 3000);
    haptic([40, 30, 80]);
    showToast(t('Нажмите ещё раз для сброса', 'Tap again to confirm reset'));
    renderPad();
    return false;
  }

  function downloadMatchCsv() {
    if (!Rules || typeof Rules.exportMatchCsv !== 'function') return;
    var csv = Rules.exportMatchCsv(state);
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'atelier-score-' + (state.meta.mode || 'match') + '.csv';
    document.body.appendChild(a);
    a.click();
    setTimeout(function () {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 100);
    showToast(t('CSV экспортирован', 'CSV exported'));
  }

  function openMatchHtmlProtocol() {
    if (!Rules || typeof Rules.exportMatchHtml !== 'function') return;
    var html = Rules.exportMatchHtml(state);
    try {
      var blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var win = window.open(url, '_blank', 'noopener');
      if (!win) {
        var a = document.createElement('a');
        a.href = url;
        a.target = '_blank';
        a.rel = 'noopener';
        a.download = 'atelier-score-protocol.html';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }
      setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
      showToast(t('Протокол открыт для печати', 'Protocol opened for print'));
    } catch (e) {
      showToast(t('Ошибка создания протокола', 'Failed to generate protocol'));
    }
  }

  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('is-visible');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.classList.remove('is-visible');
    }, 1800);
  }

  function formatClockMs(ms) {
    var totalSec = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
    var mins = Math.floor(totalSec / 60);
    var secs = totalSec % 60;
    return String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function getTeamColor(key) {
    var entry = TEAM_COLORS[key];
    return entry || TEAM_COLORS.terracotta || { hex: '#C86D51', soft: 'rgba(200,109,81,0.16)' };
  }

  function svgToDataUrl(svg) {
    try {
      return 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svg)));
    } catch (e) {
      return null;
    }
  }

  function loadLocalState() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return (parsed && parsed.meta && parsed.teams) ? parsed : null;
    } catch (e) {
      return null;
    }
  }

  function saveLocalState(nextState) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(nextState));
    } catch (e) {}
  }

  function setConnectionStatus(mode) {
    connMode = mode;
    if (!connBadge || !connLabel) return;
    connBadge.classList.remove('is-live', 'is-local', 'is-offline', 'is-fallback');
    if (mode === 'ws') {
      connBadge.classList.add('is-live');
      connLabel.textContent = 'LIVE WS';
    } else if (mode === 'rest') {
      connBadge.classList.add('is-fallback');
      connBadge.style.color = '#D99B26';
      connLabel.textContent = 'HTTP';
    } else {
      connBadge.classList.add('is-local');
      connBadge.style.color = '';
      connLabel.textContent = t('ЛОКАЛЬНО', 'LOCAL');
    }
    if (mode === 'ws') connBadge.style.color = '';
  }

  // ---- PIN Overlay ----
  function updatePinDots() {
    if (!pinDots) return;
    var dots = pinDots.querySelectorAll('.pin-dot');
    for (var i = 0; i < dots.length; i++) {
      dots[i].classList.toggle('is-filled', i < pinBuffer.length);
    }
  }

  function showPinOverlay(errorText) {
    if (isSpectatorMode) return;
    pinBuffer = '';
    updatePinDots();
    if (pinError) pinError.textContent = errorText || '';
    if (pinOverlay) pinOverlay.classList.remove('is-hidden');
  }

  function hidePinOverlay() {
    pinBuffer = '';
    updatePinDots();
    if (pinError) pinError.textContent = '';
    if (pinOverlay) pinOverlay.classList.add('is-hidden');
  }

  function submitPin(code) {
    savedPin = code;
    try {
      sessionStorage.setItem(PIN_STORAGE_KEY, code);
    } catch (e) {}

    if (pendingActionAfterPin) {
      var act = pendingActionAfterPin;
      pendingActionAfterPin = null;
      dispatchAction(act);
    } else {
      // Probe via REST to validate PIN without mutating state
      fetch('./api/action', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Match-Pin': code
        },
        body: JSON.stringify({ action: { type: 'TRIGGER_SOUND', sound: 'pip' }, pin: code })
      }).then(function (res) {
        if (res.status === 401) {
          savedPin = '';
          sessionStorage.removeItem(PIN_STORAGE_KEY);
          showPinOverlay(t('Неверный PIN-код', 'Invalid PIN'));
        } else {
          hidePinOverlay();
          showToast(t('Доступ открыт', 'Remote unlocked'));
        }
      }).catch(function () {
        hidePinOverlay();
      });
    }
  }

  // ---- Sync Engine (WebSocket + REST + BroadcastChannel/localStorage) ----
  function initBroadcastChannel() {
    if (typeof BroadcastChannel === 'function') {
      try {
        broadcastChannel = new BroadcastChannel(CHANNEL_NAME);
        broadcastChannel.onmessage = function (ev) {
          if (connMode === 'ws') return; // Prefer authoritative server when live
          var data = ev && ev.data;
          if (data && data.type === 'state' && data.state) {
            state = data.state;
            renderAll();
          } else if (data && data.type === 'action' && data.action) {
            var res = Rules.applyAction(state, data.action);
            state = res.state;
            saveLocalState(state);
            renderAll();
          }
        };
      } catch (e) {}
    }

    window.addEventListener('storage', function (ev) {
      if (connMode === 'ws') return;
      if (ev.key === STORAGE_KEY && ev.newValue) {
        try {
          var parsed = JSON.parse(ev.newValue);
          if (parsed && parsed.meta) {
            state = parsed;
            renderAll();
          }
        } catch (e) {}
      }
    });
  }

  function applyRemoteStatePayload(payload) {
    if (!payload || !payload.state) return;
    state = payload.state;
    if (typeof payload.pinRequired === 'boolean') {
      pinRequired = payload.pinRequired;
      if (pinRequired && !savedPin) {
        showPinOverlay('');
      }
    }
    saveLocalState(state);
    renderAll();
  }

  function connectWebSocket() {
    if (!isHttpOrigin || typeof WebSocket !== 'function') {
      setConnectionStatus('local');
      return;
    }

    var proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    var wsUrl = proto + '//' + window.location.host + (isSpectatorMode ? '/ws?role=spectator' : '/ws');

    try {
      ws = new WebSocket(wsUrl);
    } catch (e) {
      setConnectionStatus('local');
      return;
    }

    ws.onopen = function () {
      setConnectionStatus('ws');
      if (wsReconnectTimer) {
        clearTimeout(wsReconnectTimer);
        wsReconnectTimer = null;
      }
    };

    ws.onmessage = function (ev) {
      var msg;
      try {
        msg = JSON.parse(ev.data);
      } catch (e) {
        return;
      }
      if (msg.type === 'state') {
        applyRemoteStatePayload(msg);
      } else if (msg.type === 'error') {
        if (msg.error === 'PIN_REQUIRED' || msg.error === 'INVALID_PIN') {
          savedPin = '';
          sessionStorage.removeItem(PIN_STORAGE_KEY);
          showPinOverlay(msg.error === 'INVALID_PIN' ? t('Неверный PIN-код', 'Invalid PIN') : t('Требуется PIN-код', 'PIN required'));
        }
      }
    };

    ws.onclose = function () {
      ws = null;
      if (isHttpOrigin) {
        setConnectionStatus('rest');
        if (!wsReconnectTimer) {
          wsReconnectTimer = setTimeout(function () {
            wsReconnectTimer = null;
            connectWebSocket();
          }, 2500);
        }
      } else {
        setConnectionStatus('local');
      }
    };

    ws.onerror = function () {
      // onclose will handle reconnect
    };
  }

  function probeServerInfo() {
    if (!isHttpOrigin) {
      setConnectionStatus('local');
      return;
    }
    fetch('./api/info', { cache: 'no-store' })
      .then(function (res) {
        if (!res.ok) throw new Error('no info');
        return res.json();
      })
      .then(function (info) {
        pinRequired = isSpectatorMode ? false : Boolean(info.pinRequired);
        if (pinRequired && !savedPin) {
          showPinOverlay('');
        }
        return fetch('./api/state', { cache: 'no-store' });
      })
      .then(function (res) {
        if (res && res.ok) return res.json();
        return null;
      })
      .then(function (data) {
        if (data && data.state) {
          applyRemoteStatePayload(data);
        }
        connectWebSocket();
      })
      .catch(function () {
        setConnectionStatus('local');
      });
  }

  function dispatchAction(action) {
    if (isSpectatorMode) return;
    haptic(hapticForAction(action));

    // 1. Live WebSocket
    if (ws && ws.readyState === 1) {
      try {
        ws.send(JSON.stringify({
          type: 'action',
          action: action,
          pin: savedPin || undefined
        }));
        return;
      } catch (e) {}
    }

    // 2. REST API when on HTTP
    if (isHttpOrigin) {
      var headers = { 'Content-Type': 'application/json' };
      if (savedPin) headers['X-Match-Pin'] = savedPin;

      fetch('./api/action', {
        method: 'POST',
        headers: headers,
        body: JSON.stringify({ action: action, pin: savedPin || undefined })
      }).then(function (res) {
        if (res.status === 401) {
          pendingActionAfterPin = action;
          savedPin = '';
          sessionStorage.removeItem(PIN_STORAGE_KEY);
          showPinOverlay(t('Введите 4-значный PIN', 'Enter 4-digit PIN'));
          return null;
        }
        if (!res.ok) throw new Error('http ' + res.status);
        return res.json();
      }).then(function (data) {
        if (data && data.state) {
          hidePinOverlay();
          setConnectionStatus('rest');
          applyRemoteStatePayload(data);
        }
      }).catch(function () {
        // Offline / static server fallback
        applyLocalAction(action);
      });
      return;
    }

    // 3. Standalone BroadcastChannel + localStorage fallback
    applyLocalAction(action);
  }

  function applyLocalAction(action) {
    var result = Rules.applyAction(state, action);
    state = result.state;
    saveLocalState(state);
    if (broadcastChannel) {
      try {
        broadcastChannel.postMessage({ type: 'state', state: state, effects: result.effects });
      } catch (e) {}
    }
    setConnectionStatus('local');
    renderAll();
  }

  function startLocalTickFallback() {
    if (localTickTimer) return;
    lastLocalTick = Date.now();
    localTickTimer = setInterval(function () {
      var now = Date.now();
      var dt = Math.max(0, Math.min(2000, now - lastLocalTick));
      lastLocalTick = now;
      if (connMode === 'ws') return; // Server drives authoritative clock
      var running = Boolean(
        (state.basketball && state.basketball.running) ||
        (state.team && state.team.running) ||
        (state.hiit && state.hiit.running) ||
        (state.poker && state.poker.running)
      );
      if (!running) return;
      var res = Rules.tick(state, dt);
      state = res.state;
      saveLocalState(state);
      renderPad();
    }, 250);
  }

  // ---- Rendering ----
  function syncThemeAndLang() {
    var theme = (state.meta && state.meta.theme) || 'alabaster';
    document.documentElement.setAttribute('data-theme', theme);

    var colorA = getTeamColor(state.teams.A.colorKey);
    var colorB = getTeamColor(state.teams.B.colorKey);
    document.documentElement.style.setProperty('--team-a', colorA.hex);
    document.documentElement.style.setProperty('--team-a-soft', colorA.soft);
    document.documentElement.style.setProperty('--team-b', colorB.hex);
    document.documentElement.style.setProperty('--team-b-soft', colorB.soft);

    if (btnLang) btnLang.textContent = isEn() ? 'EN' : 'RU';
    if (btnUndo) {
      var undoLen = typeof state.undoCount === 'number'
        ? state.undoCount
        : (Array.isArray(state.undoStack) ? state.undoStack.length : 0);
      btnUndo.disabled = undoLen === 0;
    }

    if (acousticTitle) acousticTitle.textContent = t('АКУСТИЧЕСКИЕ СИГНАЛЫ', 'ACOUSTIC SIGNALS');
    if (customTitle) customTitle.textContent = t('КОМАНДЫ И ОФОРМЛЕНИЕ', 'TEAMS & STYLING');
    if (btnSwapSides) btnSwapSides.textContent = t('⇄ Стороны', '⇄ Swap Sides');

    if (acousticBar) {
      var labels = acousticBar.querySelectorAll('[data-label-ru]');
      for (var i = 0; i < labels.length; i++) {
        labels[i].textContent = isEn()
          ? labels[i].getAttribute('data-label-en')
          : labels[i].getAttribute('data-label-ru');
      }
    }

    setConnectionStatus(connMode);
  }

  function renderModeStrip() {
    if (!modeStrip) return;
    var active = state.meta.mode;
    modeStrip.innerHTML = MODES.map(function (m) {
      var cls = 'mode-pill' + (active === m.id ? ' is-active' : '');
      return '<button type="button" class="' + cls + '" data-mode="' + m.id + '">' +
        escapeHtml(isEn() ? m.en : m.ru) + '</button>';
    }).join('');
  }

  function teamHeaderHtml(side, isServing) {
    var team = state.teams[side];
    var logo = team.logoDataUrl
      ? '<img class="team-logo-mini" src="' + escapeHtml(team.logoDataUrl) + '" alt="">'
      : '';
    var dot = isServing ? '<span class="serve-dot"></span>' : '';
    return '<div class="team-head">' +
      '<div class="team-name-row">' + logo + '<span class="team-name">' + escapeHtml(team.name) + '</span></div>' +
      dot + '</div>';
  }

  function formatPadelPoint(padel, side) {
    if (padel.isTiebreak) {
      return String(side === 'A' ? padel.pointIndexA : padel.pointIndexB);
    }
    var idx = side === 'A' ? padel.pointIndexA : padel.pointIndexB;
    if (padel.pointIndexA === 3 && padel.pointIndexB === 3) {
      if (padel.advTeam === side) return 'AD';
      if (padel.advTeam && padel.advTeam !== side) return '40';
      return '40';
    }
    return POINT_LABELS[idx] || String(idx);
  }

  function renderPadelPad() {
    var p = state.padel;
    var setsStr = (p.sets || []).map(function (s) {
      return s.a + '-' + s.b;
    }).join('  ·  ');

    return '' +
      '<div class="status-banner">' +
        '<div>' +
          '<div class="card-title">' + (p.isTiebreak ? (p.superTiebreak ? t('СУПЕР ТАЙ-БРЕЙК', 'SUPER TIE-BREAK') : t('ТАЙ-БРЕЙК', 'TIE-BREAK')) : t('ГЕЙМЫ В СЕТЕ', 'GAMES IN SET')) + '</div>' +
          '<div class="status-clock tabular">' + p.gamesA + ' : ' + p.gamesB + '</div>' +
        '</div>' +
        '<div class="status-meta">' +
          '<div>' + t('Сеты', 'Sets') + ': <strong>' + p.setsWonA + ' : ' + p.setsWonB + '</strong></div>' +
          (setsStr ? '<div class="tabular">' + escapeHtml(setsStr) + '</div>' : '') +
          '<div>' + (p.goldenPoint ? t('Золотое очко', 'Golden Point') : t('Больше / Меньше', 'Advantage')) + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="teams-grid">' +
        '<div class="team-pad is-a' + (p.server === 'A' ? ' is-serving' : '') + '">' +
          teamHeaderHtml('A', p.server === 'A') +
          '<div class="score-display tabular">' + formatPadelPoint(p, 'A') + '</div>' +
          '<button type="button" class="btn btn-giant" data-act="padel_pt" data-team="A">+1</button>' +
          '<button type="button" class="btn btn-sm btn-soft" data-act="padel_dec" data-team="A">−1</button>' +
        '</div>' +
        '<div class="team-pad is-b' + (p.server === 'B' ? ' is-serving' : '') + '">' +
          teamHeaderHtml('B', p.server === 'B') +
          '<div class="score-display tabular">' + formatPadelPoint(p, 'B') + '</div>' +
          '<button type="button" class="btn btn-giant" data-act="padel_pt" data-team="B">+1</button>' +
          '<button type="button" class="btn btn-sm btn-soft" data-act="padel_dec" data-team="B">−1</button>' +
        '</div>' +
      '</div>' +
      '<div class="controls-stack">' +
        '<div class="btn-row">' +
          '<button type="button" class="btn btn-soft" data-act="toggle_server">◉ ' + t('Подача', 'Serve') + '</button>' +
          '<button type="button" class="btn ' + (p.goldenPoint ? 'btn-champagne' : 'btn-soft') + '" data-act="toggle_golden">✦ ' + t('Золотое очко', 'Golden Point') + '</button>' +
        '</div>' +
        '<button type="button" class="btn btn-sm btn-danger" data-act="reset_match">' + (resetArmedKey === 'reset_match' ? t('Нажмите ещё раз', 'Tap again') : t('Сбросить матч', 'Reset Match')) + '</button>' +
      '</div>';
  }

  function renderBasketballPad() {
    var b = state.basketball;
    var shotSec = Math.ceil((b.shotClockMs || 0) / 1000);
    var urgent = shotSec <= 5 && shotSec > 0;
    return '' +
      '<div class="status-banner">' +
        '<div>' +
          '<div class="card-title">Q' + b.period + ' / ' + b.maxPeriods + '</div>' +
          '<div class="status-clock tabular">' + formatClockMs(b.gameClockMs) + '</div>' +
        '</div>' +
        '<div class="shot-badge tabular' + (urgent ? ' is-urgent' : '') + '">' + shotSec + '</div>' +
      '</div>' +
      '<div class="teams-grid">' +
        '<div class="team-pad is-a' + (b.possession === 'A' ? ' is-serving' : '') + '">' +
          teamHeaderHtml('A', b.possession === 'A') +
          '<div class="score-display tabular">' + b.scoreA + '</div>' +
          '<div class="score-sub tabular">' + t('Фолы', 'Fouls') + ': ' + b.foulsA + ' · TO: ' + b.timeoutsA +
            ((b.bonusThreshold > 0 && b.foulsA >= b.bonusThreshold) ? ' <span class="foul-bonus-pill">' + t('БОНУС', 'BONUS') + '</span>' : '') +
          '</div>' +
          '<div class="btn-row">' +
            '<button type="button" class="btn btn-giant" data-act="bball_pts" data-team="A" data-pts="2">+2</button>' +
            '<button type="button" class="btn btn-giant" data-act="bball_pts" data-team="A" data-pts="3">+3</button>' +
          '</div>' +
          '<div class="btn-row">' +
            '<button type="button" class="btn btn-sm btn-soft" data-act="bball_pts" data-team="A" data-pts="1">+1</button>' +
            '<button type="button" class="btn btn-sm btn-soft" data-act="bball_pts" data-team="A" data-pts="-1">−1</button>' +
          '</div>' +
          '<div class="btn-row">' +
            '<button type="button" class="btn btn-sm btn-soft" data-act="bball_foul" data-team="A">' + t('Фол +1', 'Foul +1') + '</button>' +
            '<button type="button" class="btn btn-sm btn-soft" data-act="bball_to" data-team="A">TO</button>' +
          '</div>' +
        '</div>' +
        '<div class="team-pad is-b' + (b.possession === 'B' ? ' is-serving' : '') + '">' +
          teamHeaderHtml('B', b.possession === 'B') +
          '<div class="score-display tabular">' + b.scoreB + '</div>' +
          '<div class="score-sub tabular">' + t('Фолы', 'Fouls') + ': ' + b.foulsB + ' · TO: ' + b.timeoutsB +
            ((b.bonusThreshold > 0 && b.foulsB >= b.bonusThreshold) ? ' <span class="foul-bonus-pill">' + t('БОНУС', 'BONUS') + '</span>' : '') +
          '</div>' +
          '<div class="btn-row">' +
            '<button type="button" class="btn btn-giant" data-act="bball_pts" data-team="B" data-pts="2">+2</button>' +
            '<button type="button" class="btn btn-giant" data-act="bball_pts" data-team="B" data-pts="3">+3</button>' +
          '</div>' +
          '<div class="btn-row">' +
            '<button type="button" class="btn btn-sm btn-soft" data-act="bball_pts" data-team="B" data-pts="1">+1</button>' +
            '<button type="button" class="btn btn-sm btn-soft" data-act="bball_pts" data-team="B" data-pts="-1">−1</button>' +
          '</div>' +
          '<div class="btn-row">' +
            '<button type="button" class="btn btn-sm btn-soft" data-act="bball_foul" data-team="B">' + t('Фол +1', 'Foul +1') + '</button>' +
            '<button type="button" class="btn btn-sm btn-soft" data-act="bball_to" data-team="B">TO</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="controls-stack">' +
        '<div class="btn-row-3">' +
          '<button type="button" class="btn ' + (b.running ? 'btn-danger' : 'btn-champagne') + '" data-act="bball_toggle">' + (b.running ? t('❚❚ Пауза', '❚❚ Pause') : t('▶ Старт', '▶ Start')) + '</button>' +
          '<button type="button" class="btn btn-ink tabular" data-act="bball_shot" data-sec="24">24' + t('с', 's') + '</button>' +
          '<button type="button" class="btn btn-ink tabular" data-act="bball_shot" data-sec="14">14' + t('с', 's') + '</button>' +
        '</div>' +
        '<div class="btn-row">' +
          '<button type="button" class="btn btn-soft" data-act="bball_poss">⇄ ' + t('Владение', 'Possession') + '</button>' +
          '<button type="button" class="btn btn-soft" data-act="bball_next_period">' + t('След. период', 'Next Period') + '</button>' +
        '</div>' +
      '</div>';
  }

  function renderPenaltyChipsHtml(penalties) {
    if (!Array.isArray(penalties) || !penalties.length) return '';
    return '<div class="penalty-chips" style="display:flex;gap:4px;flex-wrap:wrap;justify-content:center;margin:4px 0;">' +
      penalties.map(function (pen) {
        return '<span class="penalty-chip tabular" style="padding:2px 7px;border-radius:6px;background:rgba(196,91,75,0.16);color:#C45B4B;font-size:12px;font-weight:700;">' +
          escapeHtml((pen.player ? '#' + pen.player + ' ' : '') + formatClockMs(pen.remainingMs, false)) +
        '</span>';
      }).join('') +
    '</div>';
  }

  function renderTeamMatchPad() {
    var tm = state.team;
    var hasClock = tm.periodDurationMs > 0;
    return '' +
      '<div class="status-banner">' +
        '<div>' +
          '<div class="card-title">' + t('ПЕРИОД', 'PERIOD') + ' ' + tm.period + ' / ' + tm.maxPeriods + '</div>' +
          '<div class="status-clock tabular">' + (hasClock ? formatClockMs(tm.clockMs) : (tm.setsA + ' : ' + tm.setsB)) + '</div>' +
        '</div>' +
        '<div class="status-meta">' +
          '<div>' + t('Партии', 'Sets') + ': <strong>' + tm.setsA + ' : ' + tm.setsB + '</strong></div>' +
          '<div>' + t('Фолы', 'Fouls') + ': ' + tm.foulsA + ' / ' + tm.foulsB + '</div>' +
        '</div>' +
      '</div>' +
      '<div class="teams-grid">' +
        '<div class="team-pad is-a' + (tm.rallyMode && tm.server === 'A' ? ' is-serving' : '') + '">' +
          teamHeaderHtml('A', tm.rallyMode && tm.server === 'A') +
          '<div class="score-display tabular">' + tm.scoreA + '</div>' +
          ((tm.foulLimit > 0 && tm.foulsA >= tm.foulLimit) ? '<div><span class="foul-bonus-pill">' + t('БОНУС', 'BONUS') + '</span></div>' : '') +
          renderPenaltyChipsHtml(tm.penaltiesA) +
          '<button type="button" class="btn btn-giant" data-act="team_add" data-team="A" data-delta="1">+1</button>' +
          '<div class="btn-row">' +
            '<button type="button" class="btn btn-sm btn-soft" data-act="team_add" data-team="A" data-delta="-1">−1</button>' +
            '<button type="button" class="btn btn-sm btn-soft" data-act="team_foul" data-team="A">' + t('Фол', 'Foul') + '</button>' +
          '</div>' +
          '<div class="btn-row">' +
            '<button type="button" class="btn btn-sm btn-soft" data-act="team_penalty" data-team="A">' + t('+2:00 Штраф', '+2:00 Penalty') + '</button>' +
            '<button type="button" class="btn btn-sm btn-soft" data-act="team_win_set" data-team="A">' + t('+ Сет', '+ Set') + '</button>' +
          '</div>' +
        '</div>' +
        '<div class="team-pad is-b' + (tm.rallyMode && tm.server === 'B' ? ' is-serving' : '') + '">' +
          teamHeaderHtml('B', tm.rallyMode && tm.server === 'B') +
          '<div class="score-display tabular">' + tm.scoreB + '</div>' +
          ((tm.foulLimit > 0 && tm.foulsB >= tm.foulLimit) ? '<div><span class="foul-bonus-pill">' + t('БОНУС', 'BONUS') + '</span></div>' : '') +
          renderPenaltyChipsHtml(tm.penaltiesB) +
          '<button type="button" class="btn btn-giant" data-act="team_add" data-team="B" data-delta="1">+1</button>' +
          '<div class="btn-row">' +
            '<button type="button" class="btn btn-sm btn-soft" data-act="team_add" data-team="B" data-delta="-1">−1</button>' +
            '<button type="button" class="btn btn-sm btn-soft" data-act="team_foul" data-team="B">' + t('Фол', 'Foul') + '</button>' +
          '</div>' +
          '<div class="btn-row">' +
            '<button type="button" class="btn btn-sm btn-soft" data-act="team_penalty" data-team="B">' + t('+2:00 Штраф', '+2:00 Penalty') + '</button>' +
            '<button type="button" class="btn btn-sm btn-soft" data-act="team_win_set" data-team="B">' + t('+ Сет', '+ Set') + '</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="controls-stack">' +
        '<div class="btn-row">' +
          (hasClock
            ? '<button type="button" class="btn ' + (tm.running ? 'btn-danger' : 'btn-champagne') + '" data-act="team_toggle">' + (tm.running ? t('❚❚ Пауза', '❚❚ Pause') : t('▶ Старт', '▶ Start')) + '</button>'
            : '<button type="button" class="btn btn-soft" data-act="toggle_server">◉ ' + t('Подача', 'Serve') + '</button>') +
          '<button type="button" class="btn btn-soft" data-act="team_next_period">' + t('След. период', 'Next Period') + '</button>' +
        '</div>' +
        '<div class="btn-row">' +
          '<button type="button" class="btn btn-sm btn-soft" data-act="csv_export">CSV ' + t('Экспорт', 'Export') + '</button>' +
          '<button type="button" class="btn btn-sm btn-soft" data-act="pdf_print">' + t('PDF / Печать', 'PDF / Print') + '</button>' +
          '<button type="button" class="btn btn-sm btn-danger" data-act="reset_match">' + (resetArmedKey === 'reset_match' ? t('Нажмите ещё раз', 'Tap again') : t('Сброс матча', 'Reset Match')) + '</button>' +
        '</div>' +
      '</div>';
  }

  function renderBilliardsPad() {
    var bl = state.billiards;
    return '' +
      '<div class="status-banner">' +
        '<div>' +
          '<div class="card-title">' + (bl.variant === 'snooker' ? t('СНУКЕР · ФРЕЙМЫ', 'SNOOKER · FRAMES') : t('ПУЛ · ФРЕЙМЫ', 'POOL · FRAMES')) + '</div>' +
          '<div class="status-clock tabular">' + bl.framesA + ' : ' + bl.framesB + '</div>' +
        '</div>' +
        '<div class="status-meta">' +
          '<div>' + t('Серия', 'Break') + ': <strong class="tabular">' + bl.currentBreak + '</strong></div>' +
          (bl.variant === 'snooker' ? '<div>' + t('Красных', 'Reds') + ': <strong class="tabular">' + bl.redsRemaining + '</strong></div>' : '') +
        '</div>' +
      '</div>' +
      '<div class="teams-grid">' +
        '<div class="team-pad is-a' + (bl.activePlayer === 'A' ? ' is-serving' : '') + '">' +
          teamHeaderHtml('A', bl.activePlayer === 'A') +
          '<div class="score-display tabular">' + bl.scoreA + '</div>' +
          '<div class="btn-row-3">' +
            '<button type="button" class="btn btn-sm btn-soft" data-act="bill_pts" data-team="A" data-pts="1">+1</button>' +
            '<button type="button" class="btn btn-sm btn-soft" data-act="bill_pts" data-team="A" data-pts="4">+4</button>' +
            '<button type="button" class="btn btn-sm btn-soft" data-act="bill_pts" data-team="A" data-pts="7">+7</button>' +
          '</div>' +
          '<button type="button" class="btn btn-sm btn-champagne" data-act="bill_frame" data-team="A">' + t('Победа в фрейме', 'Win Frame') + '</button>' +
        '</div>' +
        '<div class="team-pad is-b' + (bl.activePlayer === 'B' ? ' is-serving' : '') + '">' +
          teamHeaderHtml('B', bl.activePlayer === 'B') +
          '<div class="score-display tabular">' + bl.scoreB + '</div>' +
          '<div class="btn-row-3">' +
            '<button type="button" class="btn btn-sm btn-soft" data-act="bill_pts" data-team="B" data-pts="1">+1</button>' +
            '<button type="button" class="btn btn-sm btn-soft" data-act="bill_pts" data-team="B" data-pts="4">+4</button>' +
            '<button type="button" class="btn btn-sm btn-soft" data-act="bill_pts" data-team="B" data-pts="7">+7</button>' +
          '</div>' +
          '<button type="button" class="btn btn-sm btn-champagne" data-act="bill_frame" data-team="B">' + t('Победа в фрейме', 'Win Frame') + '</button>' +
        '</div>' +
      '</div>' +
      '<div class="snooker-grid">' +
        '<button type="button" class="ball-btn ball-red" data-act="snooker_ball" data-pts="1">1<small>' + t('Красн.', 'Red') + '</small></button>' +
        '<button type="button" class="ball-btn ball-yellow" data-act="snooker_ball" data-pts="2">2<small>' + t('Жёлт.', 'Yellow') + '</small></button>' +
        '<button type="button" class="ball-btn ball-green" data-act="snooker_ball" data-pts="3">3<small>' + t('Зел.', 'Green') + '</small></button>' +
        '<button type="button" class="ball-btn ball-brown" data-act="snooker_ball" data-pts="4">4<small>' + t('Корич.', 'Brown') + '</small></button>' +
        '<button type="button" class="ball-btn ball-blue" data-act="snooker_ball" data-pts="5">5<small>' + t('Синий', 'Blue') + '</small></button>' +
        '<button type="button" class="ball-btn ball-pink" data-act="snooker_ball" data-pts="6">6<small>' + t('Розов.', 'Pink') + '</small></button>' +
        '<button type="button" class="ball-btn ball-black" data-act="snooker_ball" data-pts="7">7<small>' + t('Чёрн.', 'Black') + '</small></button>' +
        '<button type="button" class="ball-btn ball-foul' + (snookerFoulArmed ? ' is-armed' : '') + '" data-act="snooker_foul_toggle">!' + '<small>' + (snookerFoulArmed ? t('ФОЛ ВКЛ', 'FOUL ON') : t('Фол', 'Foul')) + '</small></button>' +
      '</div>' +
      '<div class="controls-stack">' +
        '<button type="button" class="btn btn-ink" data-act="bill_end_break">' + t('Завершить серию / Смена хода', 'End Break / Switch Turn') + '</button>' +
      '</div>';
  }

  function renderHiitPad() {
    var h = state.hiit;
    var phaseMap = {
      idle: t('ГОТОВ', 'READY'),
      prep: t('ПОДГОТОВКА', 'PREP'),
      work: t('РАБОТА', 'WORK'),
      rest: t('ОТДЫХ', 'REST'),
      completed: t('ЗАВЕРШЕНО', 'DONE')
    };
    return '' +
      '<div class="status-banner">' +
        '<div>' +
          '<div class="card-title">' + (phaseMap[h.phase] || h.phase.toUpperCase()) + '</div>' +
          '<div class="status-clock tabular" style="font-size:44px;">' + formatClockMs(h.phaseRemainingMs) + '</div>' +
        '</div>' +
        '<div class="status-meta">' +
          '<div>' + t('Раунд', 'Round') + ': <strong class="tabular">' + h.round + ' / ' + h.totalRounds + '</strong></div>' +
          '<div>' + t('Работа', 'Work') + ': ' + Math.round(h.workMs / 1000) + 's · ' + t('Отдых', 'Rest') + ': ' + Math.round(h.restMs / 1000) + 's</div>' +
        '</div>' +
      '</div>' +
      '<div class="controls-stack">' +
        '<button type="button" class="btn btn-giant ' + (h.running ? 'btn-danger' : 'btn-champagne') + '" data-act="hiit_toggle" style="width:100%;">' +
          (h.running ? t('❚❚ Пауза', '❚❚ Pause') : t('▶ Старт раунда', '▶ Start Timer')) +
        '</button>' +
        '<div class="btn-row">' +
          '<button type="button" class="btn btn-soft" data-act="hiit_skip">⏭ ' + t('След. фаза', 'Skip Phase') + '</button>' +
          '<button type="button" class="btn btn-danger" data-act="hiit_reset">↺ ' + (resetArmedKey === 'hiit_reset' ? t('Нажмите ещё раз', 'Tap again') : t('Сброс', 'Reset')) + '</button>' +
        '</div>' +
      '</div>';
  }

  function renderPokerPad() {
    var pk = state.poker;
    var stats = Rules.computePokerStats(pk);
    var cur = stats.currentLevel;
    var blindsStr = cur
      ? (cur.isBreak ? t('ПЕРЕРЫВ', 'BREAK') : (cur.smallBlind + ' / ' + cur.bigBlind + (cur.ante ? ' (A:' + cur.ante + ')' : '')))
      : '—';

    return '' +
      '<div class="status-banner">' +
        '<div>' +
          '<div class="card-title">' + escapeHtml(cur ? (isEn() ? cur.labelEn : cur.labelRu) : 'Poker') + '</div>' +
          '<div class="status-clock tabular">' + formatClockMs(pk.levelRemainingMs) + '</div>' +
        '</div>' +
        '<div class="status-meta">' +
          '<div><strong class="tabular">' + blindsStr + '</strong></div>' +
          '<div>' + t('В игре', 'Active') + ': <strong>' + pk.activePlayers + ' / ' + pk.totalEntries + '</strong></div>' +
        '</div>' +
      '</div>' +
      '<div class="poker-stats-grid">' +
        '<div class="stat-tile"><div class="stat-label">' + t('Фонд', 'Prize Pool') + '</div><div class="stat-value tabular">' + stats.prizePool + '</div></div>' +
        '<div class="stat-tile"><div class="stat-label">' + t('Ср. стек', 'Avg Stack') + '</div><div class="stat-value tabular">' + stats.avgStack + '</div></div>' +
        '<div class="stat-tile"><div class="stat-label">' + t('В ББ', 'Avg BB') + '</div><div class="stat-value tabular">' + stats.avgStackBB + '</div></div>' +
      '</div>' +
      '<div class="controls-stack">' +
        '<div class="btn-row-3">' +
          '<button type="button" class="btn btn-soft" data-act="poker_prev">◀ ' + t('Ур.', 'Lvl') + '</button>' +
          '<button type="button" class="btn ' + (pk.running ? 'btn-danger' : 'btn-champagne') + '" data-act="poker_toggle">' + (pk.running ? t('❚❚ Пауза', '❚❚ Pause') : t('▶ Старт', '▶ Start')) + '</button>' +
          '<button type="button" class="btn btn-soft" data-act="poker_next">' + t('Ур.', 'Lvl') + ' ▶</button>' +
        '</div>' +
        '<div class="btn-row">' +
          '<button type="button" class="btn btn-ink" data-act="poker_join">+ ' + t('Игрок', 'Player Join') + '</button>' +
          '<button type="button" class="btn btn-danger" data-act="poker_bust">− ' + t('Вылет', 'Bust Out') + '</button>' +
        '</div>' +
        '<div class="btn-row">' +
          '<button type="button" class="btn btn-soft" data-act="poker_rebuy">' + t('Ребай', 'Rebuy') + ' (' + pk.rebuys + ')</button>' +
          '<button type="button" class="btn btn-soft" data-act="poker_addon">' + t('Аддон', 'Add-on') + ' (' + pk.addons + ')</button>' +
        '</div>' +
        '<div class="btn-row-3">' +
          ['top2', 'top3', 'top4'].map(function (pm) {
            return '<button type="button" class="btn btn-sm ' + (pk.payoutMode === pm ? 'btn-ink' : 'btn-soft') + '" data-act="poker_payout" data-mode="' + pm + '">Top-' + pm.slice(3) + '</button>';
          }).join('') +
        '</div>' +
      '</div>';
  }

  function renderSpectatorPad() {
    var mode = state.meta.mode;
    var scoreA = 0;
    var scoreB = 0;
    var periodText = '';
    var clockText = '';
    var historyHtml = '';
    var penHtmlA = '';
    var penHtmlB = '';
    var bonusA = false;
    var bonusB = false;

    if (mode === 'padel_tennis') {
      var p = state.padel;
      scoreA = formatPadelPoint(p, 'A');
      scoreB = formatPadelPoint(p, 'B');
      periodText = p.isTiebreak ? t('ТАЙ-БРЕЙК', 'TIE-BREAK') : (t('СЕТ', 'SET') + ' ' + p.currentSet);
      clockText = p.gamesA + ' : ' + p.gamesB;
      if (Array.isArray(p.sets) && p.sets.length) {
        historyHtml = '<div class="status-meta" style="margin-top:8px;">' +
          p.sets.map(function (s, idx) {
            return '<span>' + t('Сет', 'Set') + ' ' + (idx + 1) + ': <strong>' + s.a + '-' + s.b + '</strong></span>';
          }).join(' · ') +
        '</div>';
      }
    } else if (mode === 'basketball') {
      var b = state.basketball;
      scoreA = b.scoreA;
      scoreB = b.scoreB;
      periodText = 'Q' + b.period + ' / ' + b.maxPeriods;
      clockText = formatClockMs(b.gameClockMs);
      bonusA = b.bonusThreshold > 0 && b.foulsA >= b.bonusThreshold;
      bonusB = b.bonusThreshold > 0 && b.foulsB >= b.bonusThreshold;
    } else if (mode === 'team_match') {
      var tm = state.team;
      scoreA = tm.scoreA;
      scoreB = tm.scoreB;
      periodText = t('ПЕРИОД', 'PERIOD') + ' ' + tm.period + ' / ' + tm.maxPeriods;
      clockText = tm.periodDurationMs > 0 ? formatClockMs(tm.clockMs) : (tm.setsA + ' : ' + tm.setsB);
      penHtmlA = renderPenaltyChipsHtml(tm.penaltiesA);
      penHtmlB = renderPenaltyChipsHtml(tm.penaltiesB);
      bonusA = tm.foulLimit > 0 && tm.foulsA >= tm.foulLimit;
      bonusB = tm.foulLimit > 0 && tm.foulsB >= tm.foulLimit;
      if (Array.isArray(tm.setHistory) && tm.setHistory.length) {
        historyHtml = '<div class="status-meta" style="margin-top:8px;">' +
          tm.setHistory.map(function (s, idx) {
            return '<span>' + t('Сет', 'Set') + ' ' + (idx + 1) + ': <strong>' + s.a + '-' + s.b + '</strong></span>';
          }).join(' · ') +
        '</div>';
      }
    } else if (mode === 'billiards') {
      var bl = state.billiards;
      scoreA = bl.scoreA;
      scoreB = bl.scoreB;
      periodText = bl.variant === 'snooker' ? 'SNOOKER' : 'POOL';
      clockText = bl.framesA + ' : ' + bl.framesB;
    } else if (mode === 'rounds_hiit') {
      var h = state.hiit;
      return '<div class="status-banner" style="justify-content:center;text-align:center;">' +
        '<div>' +
          '<div class="card-title">' + escapeHtml(String(h.phase || 'ready').toUpperCase()) + ' · ' + t('Раунд', 'Round') + ' ' + h.round + '/' + h.totalRounds + '</div>' +
          '<div class="status-clock tabular" style="font-size:48px;">' + formatClockMs(h.phaseRemainingMs) + '</div>' +
        '</div>' +
      '</div>';
    } else if (mode === 'poker') {
      var pk = state.poker;
      var stats = Rules.computePokerStats(pk);
      var cur = stats.currentLevel;
      return '<div class="status-banner">' +
        '<div><div class="card-title">' + escapeHtml(cur ? (isEn() ? cur.labelEn : cur.labelRu) : 'Poker') + '</div>' +
        '<div class="status-clock tabular">' + formatClockMs(pk.levelRemainingMs) + '</div></div>' +
        '<div class="status-meta"><div>' + t('Игроки', 'Players') + ': <strong>' + pk.activePlayers + '/' + pk.totalEntries + '</strong></div>' +
        '<div>' + t('Ср. стек', 'Avg Stack') + ': <strong>' + stats.avgStack + '</strong></div></div>' +
      '</div>';
    }

    var sponsor = state.meta && state.meta.sponsorBanner;
    var sponsorHtml = (sponsor && sponsor.active)
      ? '<div class="sponsor-intermission-overlay" role="status"><div class="sponsor-card">' +
          '<div style="font-size:11px;font-weight:700;letter-spacing:0.12em;text-transform:uppercase;color:#A9814D;">' + escapeHtml(sponsor.badge || t('ПАРТНЁР', 'PARTNER')) + '</div>' +
          '<div style="font-size:24px;font-weight:700;margin:6px 0;">' + escapeHtml(sponsor.title || '') + '</div>' +
          (sponsor.subtitle ? '<div style="font-size:14px;color:var(--ink-secondary);">' + escapeHtml(sponsor.subtitle) + '</div>' : '') +
        '</div></div>'
      : '';

    return '' +
      '<div class="status-banner">' +
        '<div>' +
          '<div class="card-title">' + escapeHtml(periodText) + '</div>' +
          '<div class="status-clock tabular">' + escapeHtml(clockText) + '</div>' +
        '</div>' +
        '<div class="status-meta"><span class="free-badge">' + t('Зритель · Read-Only', 'Spectator · Read-Only') + '</span></div>' +
      '</div>' +
      '<div class="teams-grid">' +
        '<div class="team-pad is-a">' +
          teamHeaderHtml('A', false) +
          '<div class="score-display tabular">' + escapeHtml(scoreA) + '</div>' +
          (bonusA ? '<div><span class="foul-bonus-pill">' + t('БОНУС', 'BONUS') + '</span></div>' : '') +
          penHtmlA +
        '</div>' +
        '<div class="team-pad is-b">' +
          teamHeaderHtml('B', false) +
          '<div class="score-display tabular">' + escapeHtml(scoreB) + '</div>' +
          (bonusB ? '<div><span class="foul-bonus-pill">' + t('БОНУС', 'BONUS') + '</span></div>' : '') +
          penHtmlB +
        '</div>' +
      '</div>' +
      historyHtml +
      sponsorHtml;
  }

  function renderSponsorPanel() {
    var btn = document.getElementById('btn-toggle-sponsor');
    var titleEl = document.getElementById('sponsor-card-title');
    var saveBtn = document.getElementById('btn-save-sponsor');
    var badgeInput = document.getElementById('sponsor-badge-input');
    var titleInput = document.getElementById('sponsor-title-input');
    var subInput = document.getElementById('sponsor-subtitle-input');
    if (titleEl) titleEl.textContent = t('БАННЕР ПЕРЕРЫВА (СПОНСОР)', 'INTERMISSION BANNER (SPONSOR)');
    if (saveBtn) saveBtn.textContent = t('Сохранить баннер', 'Save Banner');
    var banner = (state.meta && state.meta.sponsorBanner) || {};
    if (btn) {
      btn.textContent = banner.active ? t('Вкл', 'On') : t('Выкл', 'Off');
      btn.classList.toggle('btn-champagne', Boolean(banner.active));
      btn.classList.toggle('btn-soft', !banner.active);
    }
    var activeTag = document.activeElement;
    if (badgeInput && activeTag !== badgeInput) badgeInput.value = banner.badge || '';
    if (titleInput && activeTag !== titleInput) titleInput.value = banner.title || '';
    if (subInput && activeTag !== subInput) subInput.value = banner.subtitle || '';
  }

  function renderCustomPresetsList() {
    var listEl = document.getElementById('custom-presets-list');
    var summaryEl = document.getElementById('cpb-summary');
    var saveBtn = document.getElementById('btn-save-custom-preset');
    var goldenLbl = document.getElementById('cpb-golden-label');
    if (summaryEl) summaryEl.textContent = t('+ СВОИ РЕГЛАМЕНТЫ (КОНСТРУКТОР)', '+ CUSTOM REGULATIONS BUILDER');
    if (saveBtn) saveBtn.textContent = t('Сохранить регламент', 'Save Regulation');
    if (goldenLbl) goldenLbl.textContent = t('Golden Point', 'Golden Point');
    if (!listEl) return;
    var items = (state.meta && Array.isArray(state.meta.customPresets)) ? state.meta.customPresets : [];
    if (!items.length) {
      listEl.innerHTML = '<div style="font-size:12px;color:var(--ink-secondary);padding:4px 0;">' +
        t('Пока нет пользовательских регламентов.', 'No custom regulations saved yet.') + '</div>';
      return;
    }
    listEl.innerHTML = items.map(function (cp) {
      var label = isEn() ? (cp.titleEn || cp.titleRu || cp.id) : (cp.titleRu || cp.titleEn || cp.id);
      return '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 8px;border:1px solid var(--border-hairline, rgba(0,0,0,0.1));border-radius:10px;">' +
        '<button type="button" class="btn btn-sm btn-soft" style="flex:1;text-align:left;" data-cp-load="' + escapeHtml(cp.id) + '">' +
          escapeHtml(label) + ' <small style="opacity:0.65;">(' + escapeHtml(cp.mode || '') + ')</small>' +
        '</button>' +
        '<button type="button" class="btn btn-sm btn-danger" data-cp-del="' + escapeHtml(cp.id) + '" aria-label="Delete">✕</button>' +
      '</div>';
    }).join('');
  }

  function renderPad() {
    if (!padContainer) return;
    if (isSpectatorMode) {
      padContainer.innerHTML = renderSpectatorPad();
      return;
    }
    var mode = state.meta.mode;
    if (mode === 'basketball') padContainer.innerHTML = renderBasketballPad();
    else if (mode === 'team_match') padContainer.innerHTML = renderTeamMatchPad();
    else if (mode === 'billiards') padContainer.innerHTML = renderBilliardsPad();
    else if (mode === 'rounds_hiit') padContainer.innerHTML = renderHiitPad();
    else if (mode === 'poker') padContainer.innerHTML = renderPokerPad();
    else padContainer.innerHTML = renderPadelPad();
  }

  function renderTeamCustomization() {
    if (!teamCustomBody) return;
    var colorKeys = Object.keys(TEAM_COLORS);

    teamCustomBody.innerHTML = ['A', 'B'].map(function (side) {
      var team = state.teams[side];
      var swatches = colorKeys.map(function (ck) {
        var c = TEAM_COLORS[ck];
        var sel = team.colorKey === ck ? ' is-selected' : '';
        return '<button type="button" class="swatch' + sel + '" style="background:' + c.hex + ';" data-color-side="' + side + '" data-color-key="' + ck + '" aria-label="' + escapeHtml(isEn() ? c.nameEn : c.nameRu) + '"></button>';
      }).join('');

      var crests = PRESET_CRESTS.map(function (cr) {
        return '<button type="button" class="crest-chip" data-crest-side="' + side + '" data-crest-id="' + cr.id + '">' +
          escapeHtml(cr.label) + ' <span class="pro-tag">✦ PRO</span></button>';
      }).join('');

      return '<div class="team-edit-box">' +
        '<div class="card-title">' + t('КОМАНДА', 'TEAM') + ' ' + side + '</div>' +
        '<input type="text" class="text-input" maxlength="32" data-name-side="' + side + '" value="' + escapeHtml(team.name) + '" placeholder="' + t('Название команды', 'Team name') + '">' +
        '<div class="color-swatches">' + swatches + '</div>' +
        '<div class="crest-row">' +
          crests +
          '<label class="file-label">' + t('Логотип', 'Upload Logo') + ' <span class="pro-tag">✦</span>' +
            '<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" data-logo-side="' + side + '">' +
          '</label>' +
          (team.logoDataUrl ? '<button type="button" class="crest-chip" data-logo-clear="' + side + '">✕</button>' : '') +
        '</div>' +
      '</div>';
    }).join('');
  }

  function renderAll() {
    syncThemeAndLang();
    renderModeStrip();
    renderPad();
    if (!isSpectatorMode) {
      // Avoid clobbering focused text input during live sync ticks
      var activeTag = document.activeElement && document.activeElement.tagName;
      if (activeTag !== 'INPUT') {
        renderTeamCustomization();
      }
      renderSponsorPanel();
      renderCustomPresetsList();
    }
  }

  // ---- Image Resize / Validation for Club Logo ----
  function handleLogoUpload(side, file) {
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      showToast(t('Файл слишком большой (макс. 4 МБ)', 'File too large (max 4 MB)'));
      return;
    }
    var reader = new FileReader();
    reader.onload = function () {
      var dataUrl = reader.result;
      if (typeof dataUrl !== 'string') return;
      // Resize raster images to 128x128 WebP/PNG to stay well below server body limit
      if (file.type === 'image/svg+xml') {
        if (dataUrl.length > 150000) {
          showToast(t('SVG слишком большой', 'SVG is too large'));
          return;
        }
        dispatchAction({ type: 'SET_TEAM_META', side: side, logoDataUrl: dataUrl });
        return;
      }
      var img = new Image();
      img.onload = function () {
        var maxDim = 128;
        var scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
        var w = Math.max(1, Math.round((img.width || 1) * scale));
        var h = Math.max(1, Math.round((img.height || 1) * scale));
        var canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        var ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        var resized = canvas.toDataURL('image/png');
        dispatchAction({ type: 'SET_TEAM_META', side: side, logoDataUrl: resized });
      };
      img.onerror = function () {
        showToast(t('Ошибка чтения изображения', 'Invalid image file'));
      };
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  }

  // ---- Event Listeners ----
  if (btnUndo) {
    btnUndo.addEventListener('click', function () {
      dispatchAction({ type: 'UNDO' });
    });
  }

  if (btnLang) {
    btnLang.addEventListener('click', function () {
      dispatchAction({ type: 'SET_LANG', lang: isEn() ? 'ru' : 'en' });
    });
  }

  if (btnTheme) {
    btnTheme.addEventListener('click', function () {
      var next = (state.meta.theme === 'graphite' || state.meta.theme === 'dark') ? 'alabaster' : 'graphite';
      dispatchAction({ type: 'SET_THEME', theme: next });
    });
  }

  if (btnSwapSides) {
    btnSwapSides.addEventListener('click', function () {
      dispatchAction({ type: 'SWAP_SIDES' });
    });
  }

  if (modeStrip) {
    modeStrip.addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-mode]');
      if (!btn) return;
      dispatchAction({ type: 'SET_MODE', mode: btn.getAttribute('data-mode') });
    });
  }

  if (acousticBar) {
    acousticBar.addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-sound]');
      if (!btn) return;
      dispatchAction({ type: 'TRIGGER_SOUND', sound: btn.getAttribute('data-sound') });
    });
  }

  if (padContainer) {
    padContainer.addEventListener('click', function (ev) {
      var btn = ev.target.closest('[data-act]');
      if (!btn) return;
      var act = btn.getAttribute('data-act');
      var team = btn.getAttribute('data-team');

      switch (act) {
        case 'padel_pt':
          dispatchAction({ type: 'SCORE_POINT', team: team });
          break;
        case 'padel_dec':
          dispatchAction({ type: 'DECREMENT_POINT', team: team });
          break;
        case 'toggle_server':
          dispatchAction({ type: 'TOGGLE_SERVER' });
          break;
        case 'toggle_golden':
          dispatchAction({ type: 'TOGGLE_GOLDEN_POINT' });
          break;
        case 'reset_match':
          if (armReset('reset_match')) dispatchAction({ type: 'RESET_MATCH' });
          break;
        case 'bball_pts':
          dispatchAction({ type: 'BBALL_ADD_POINTS', team: team, points: Number(btn.getAttribute('data-pts')) });
          break;
        case 'bball_foul':
          dispatchAction({ type: 'BBALL_ADD_FOUL', team: team, delta: 1 });
          break;
        case 'bball_to':
          dispatchAction({ type: 'BBALL_USE_TIMEOUT', team: team });
          break;
        case 'bball_toggle':
          dispatchAction({ type: 'BBALL_TOGGLE_CLOCK' });
          break;
        case 'bball_shot':
          dispatchAction({ type: 'BBALL_RESET_SHOT_CLOCK', seconds: Number(btn.getAttribute('data-sec')) });
          break;
        case 'bball_poss':
          dispatchAction({ type: 'BBALL_TOGGLE_POSSESSION' });
          break;
        case 'bball_next_period':
          dispatchAction({ type: 'BBALL_NEXT_PERIOD' });
          break;
        case 'team_add':
          dispatchAction({ type: 'TEAM_ADD_SCORE', team: team, delta: Number(btn.getAttribute('data-delta')) });
          break;
        case 'team_foul':
          dispatchAction({ type: 'TEAM_ADD_FOUL', team: team, delta: 1 });
          break;
        case 'team_penalty':
          dispatchAction({ type: 'TEAM_ADD_PENALTY', team: team, durationMs: 120000, kind: 'minor' });
          break;
        case 'csv_export':
          downloadMatchCsv();
          break;
        case 'pdf_print':
          openMatchHtmlProtocol();
          break;
        case 'team_win_set':
          dispatchAction({ type: 'TEAM_WIN_SET', team: team });
          break;
        case 'team_toggle':
          dispatchAction({ type: 'TEAM_TOGGLE_CLOCK' });
          break;
        case 'team_next_period':
          dispatchAction({ type: 'TEAM_NEXT_PERIOD' });
          break;
        case 'bill_pts':
          dispatchAction({ type: 'BILLIARDS_ADD_POINTS', team: team, points: Number(btn.getAttribute('data-pts')) });
          break;
        case 'bill_frame':
          dispatchAction({ type: 'BILLIARDS_WIN_FRAME', team: team });
          break;
        case 'bill_end_break':
          snookerFoulArmed = false;
          dispatchAction({ type: 'BILLIARDS_END_BREAK' });
          break;
        case 'snooker_foul_toggle':
          snookerFoulArmed = !snookerFoulArmed;
          haptic(18);
          renderPad();
          break;
        case 'snooker_ball': {
          var pts = Number(btn.getAttribute('data-pts'));
          var isFoul = snookerFoulArmed;
          snookerFoulArmed = false;
          dispatchAction({ type: 'BILLIARDS_SNOOKER_BALL', points: pts, foul: isFoul });
          break;
        }
        case 'hiit_toggle':
          dispatchAction({ type: 'HIIT_TOGGLE' });
          break;
        case 'hiit_skip':
          dispatchAction({ type: 'HIIT_SKIP_PHASE' });
          break;
        case 'hiit_reset':
          if (armReset('hiit_reset')) dispatchAction({ type: 'HIIT_RESET' });
          break;
        case 'poker_toggle':
          dispatchAction({ type: 'POKER_TOGGLE_CLOCK' });
          break;
        case 'poker_prev':
          dispatchAction({ type: 'POKER_PREV_LEVEL' });
          break;
        case 'poker_next':
          dispatchAction({ type: 'POKER_NEXT_LEVEL' });
          break;
        case 'poker_join':
          dispatchAction({ type: 'POKER_PLAYER_JOIN' });
          break;
        case 'poker_bust':
          dispatchAction({ type: 'POKER_PLAYER_BUST' });
          break;
        case 'poker_rebuy':
          dispatchAction({ type: 'POKER_ADD_REBUY' });
          break;
        case 'poker_addon':
          dispatchAction({ type: 'POKER_ADD_ADDON' });
          break;
        case 'poker_payout':
          dispatchAction({ type: 'POKER_SET_PAYOUT_MODE', payoutMode: btn.getAttribute('data-mode') });
          break;
        default:
          break;
      }
    });
  }

  if (teamCustomBody) {
    teamCustomBody.addEventListener('click', function (ev) {
      var sw = ev.target.closest('[data-color-key]');
      if (sw) {
        dispatchAction({
          type: 'SET_TEAM_META',
          side: sw.getAttribute('data-color-side'),
          colorKey: sw.getAttribute('data-color-key')
        });
        return;
      }
      var cr = ev.target.closest('[data-crest-id]');
      if (cr) {
        var cid = cr.getAttribute('data-crest-id');
        var found = PRESET_CRESTS.find(function (x) { return x.id === cid; });
        if (found) {
          dispatchAction({
            type: 'SET_TEAM_META',
            side: cr.getAttribute('data-crest-side'),
            logoDataUrl: svgToDataUrl(found.svg)
          });
        }
        return;
      }
      var clr = ev.target.closest('[data-logo-clear]');
      if (clr) {
        dispatchAction({
          type: 'SET_TEAM_META',
          side: clr.getAttribute('data-logo-clear'),
          logoDataUrl: null
        });
      }
    });

    teamCustomBody.addEventListener('change', function (ev) {
      var nameInput = ev.target.closest('[data-name-side]');
      if (nameInput) {
        dispatchAction({
          type: 'SET_TEAM_META',
          side: nameInput.getAttribute('data-name-side'),
          name: nameInput.value
        });
        return;
      }
      var fileInput = ev.target.closest('[data-logo-side]');
      if (fileInput && fileInput.files && fileInput.files[0]) {
        handleLogoUpload(fileInput.getAttribute('data-logo-side'), fileInput.files[0]);
      }
    });
  }

  var btnToggleSponsor = document.getElementById('btn-toggle-sponsor');
  var btnSaveSponsor = document.getElementById('btn-save-sponsor');
  var btnSaveCustomPreset = document.getElementById('btn-save-custom-preset');
  var customPresetsList = document.getElementById('custom-presets-list');

  if (btnToggleSponsor) {
    btnToggleSponsor.addEventListener('click', function () {
      dispatchAction({ type: 'TOGGLE_SPONSOR_BANNER' });
    });
  }

  if (btnSaveSponsor) {
    btnSaveSponsor.addEventListener('click', function () {
      var badge = (document.getElementById('sponsor-badge-input') || {}).value || '';
      var title = (document.getElementById('sponsor-title-input') || {}).value || '';
      var subtitle = (document.getElementById('sponsor-subtitle-input') || {}).value || '';
      dispatchAction({
        type: 'SET_SPONSOR_BANNER',
        badge: badge,
        title: title,
        subtitle: subtitle
      });
      showToast(t('Баннер сохранён', 'Banner saved'));
    });
  }

  if (btnSaveCustomPreset) {
    btnSaveCustomPreset.addEventListener('click', function () {
      var cpMode = (document.getElementById('cpb-mode') || {}).value || 'team_match';
      var cpTitle = ((document.getElementById('cpb-title') || {}).value || '').trim();
      var cpMinutes = Math.max(1, Number((document.getElementById('cpb-minutes') || {}).value) || 15);
      var cpPeriods = Math.max(1, Number((document.getElementById('cpb-periods') || {}).value) || 2);
      var cpFoulLimit = Math.max(0, Number((document.getElementById('cpb-foul-limit') || {}).value) || 0);
      var cpGolden = Boolean((document.getElementById('cpb-golden-point') || {}).checked);
      if (!cpTitle) {
        showToast(t('Введите название регламента', 'Enter regulation title'));
        return;
      }
      var config = {};
      if (cpMode === 'team_match') {
        config = { periodDurationMs: cpMinutes * 60000, maxPeriods: cpPeriods, foulLimit: cpFoulLimit };
      } else if (cpMode === 'basketball') {
        config = { gameClockMs: cpMinutes * 60000, maxPeriods: cpPeriods, bonusThreshold: cpFoulLimit || 4 };
      } else if (cpMode === 'padel_tennis') {
        config = { setsToWin: cpPeriods, goldenPoint: cpGolden };
      }
      dispatchAction({
        type: 'SAVE_CUSTOM_PRESET',
        mode: cpMode,
        titleRu: cpTitle,
        titleEn: cpTitle,
        config: config
      });
      var titleEl = document.getElementById('cpb-title');
      if (titleEl) titleEl.value = '';
      showToast(t('Регламент сохранён', 'Regulation saved'));
    });
  }

  if (customPresetsList) {
    customPresetsList.addEventListener('click', function (ev) {
      var loadBtn = ev.target.closest('[data-cp-load]');
      if (loadBtn) {
        dispatchAction({ type: 'LOAD_PRESET', presetId: loadBtn.getAttribute('data-cp-load') });
        showToast(t('Регламент загружен', 'Regulation loaded'));
        return;
      }
      var delBtn = ev.target.closest('[data-cp-del]');
      if (delBtn) {
        dispatchAction({ type: 'DELETE_CUSTOM_PRESET', id: delBtn.getAttribute('data-cp-del') });
        showToast(t('Регламент удалён', 'Regulation deleted'));
      }
    });
  }

  if (pinKeypad) {
    pinKeypad.addEventListener('click', function (ev) {
      var btn = ev.target.closest('button');
      if (!btn) return;
      haptic(15);
      var digit = btn.getAttribute('data-digit');
      var act = btn.getAttribute('data-pin-act');
      if (digit !== null) {
        if (pinBuffer.length < 4) {
          pinBuffer += digit;
          updatePinDots();
          if (pinBuffer.length === 4) {
            submitPin(pinBuffer);
          }
        }
      } else if (act === 'clear') {
        pinBuffer = '';
        updatePinDots();
      } else if (act === 'back') {
        pinBuffer = pinBuffer.slice(0, -1);
        updatePinDots();
      }
    });
  }

  // ---- Lifecycle Reconnect & Wake Lock ----
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') {
      requestWakeLock();
      if (isHttpOrigin) {
        if (!ws || ws.readyState !== 1) connectWebSocket();
        probeServerInfo();
      }
    }
  });
  window.addEventListener('online', function () {
    if (isHttpOrigin) {
      if (!ws || ws.readyState !== 1) connectWebSocket();
      probeServerInfo();
    }
  });

  // ---- Boot ----
  renderAll();
  initBroadcastChannel();
  probeServerInfo();
  startLocalTickFallback();
  requestWakeLock();
})();
