(function () {
  'use strict';

  var STORAGE_KEY = 'atelier_score_tv_state_v1';
  var PIN_STORAGE_KEY = 'atelier_score_pin_v1';
  var SYNC_CHANNEL_NAME = 'atelier_score_sync';
  var PADEL_POINTS = ['0', '15', '30', '40'];

  var Rules = window.AtelierRules;
  var Presets = window.ATELIER_PRESETS || [];
  var TeamColors = window.TEAM_COLORS || {};
  var AudioEng = window.AtelierAudio;
  var QR = window.AtelierQR;
  var I18n = window.AtelierI18n;
  var Nav = window.AtelierNav;

  var appEl = document.getElementById('app');
  var homeScreen = document.getElementById('screen-home');
  var sbScreen = document.getElementById('screen-scoreboard');
  var drawerBackdrop = document.getElementById('drawer-backdrop');
  var qrModal = document.getElementById('modal-qr');
  var proModal = document.getElementById('modal-pro');
  var demoBar = document.getElementById('demo-bar');

  var state = loadInitialState();
  var activeView = 'home'; // 'home' | 'history' | mode name
  var drawerOpen = false;
  var drawerTab = 'special'; // 'special' | 'presets' | 'settings'
  var qrModalOpen = false;
  var qrMode = 'referee'; // 'referee' | 'spectator'
  var proModalOpen = false;

  var serverInfo = {
    online: false,
    lanUrl: '',
    pinEnabled: true,
    pin: loadOrCreatePin()
  };

  var ws = null;
  var wsRetryTimer = null;
  var broadcast = null;
  var tickTimer = null;
  var lastTickAt = Date.now();
  var lastFullRenderKey = '';

  function t(key, vars) {
    return I18n.t(state.meta.lang, key, vars);
  }

  function esc(str) {
    return String(str === null || str === undefined ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function loadOrCreatePin() {
    try {
      var saved = localStorage.getItem(PIN_STORAGE_KEY);
      if (saved && /^\d{4}$/.test(saved)) return saved;
    } catch (e) {}
    var generated = String(Math.floor(1000 + Math.random() * 9000));
    try { localStorage.setItem(PIN_STORAGE_KEY, generated); } catch (e) {}
    return generated;
  }

  function loadInitialState() {
    var base = Rules.createInitialState();
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        var parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && parsed.meta) {
          return Rules.createInitialState(parsed);
        }
      }
    } catch (e) {}
    return base;
  }

  function persistState() {
    try {
      var clone = JSON.parse(JSON.stringify(state));
      delete clone.undoStack;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(clone));
    } catch (e) {}
  }

  function isDarkTheme(theme) {
    return theme === 'charcoal' || theme === 'graphite' || theme === 'dark';
  }

  function applyTheme() {
    var norm = isDarkTheme(state.meta.theme) ? 'charcoal' : 'alabaster';
    document.documentElement.setAttribute('data-theme', norm);
    document.documentElement.lang = state.meta.lang === 'en' ? 'en' : 'ru';
  }

  function teamColor(side) {
    var key = state.teams[side] ? state.teams[side].colorKey : (side === 'A' ? 'terracotta' : 'slate');
    return (TeamColors[key] && TeamColors[key].hex) ? TeamColors[key].hex : (side === 'A' ? '#C86D51' : '#5B7C99');
  }

  function formatClockMs(ms, showTenths) {
    var clamped = Math.max(0, Number(ms) || 0);
    if (showTenths && clamped < 10000) {
      return (clamped / 1000).toFixed(1);
    }
    var totalSec = Math.ceil(clamped / 1000);
    var mins = Math.floor(totalSec / 60);
    var secs = totalSec % 60;
    return String(mins).padStart(2, '0') + ':' + String(secs).padStart(2, '0');
  }

  function formatShotClock(ms) {
    var clamped = Math.max(0, Number(ms) || 0);
    if (clamped < 5000 && clamped > 0) {
      return (clamped / 1000).toFixed(1);
    }
    return String(Math.ceil(clamped / 1000));
  }

  function findPreset(id) {
    for (var i = 0; i < Presets.length; i++) {
      if (Presets[i].id === id) return Presets[i];
    }
    return null;
  }

  function presetTitle(p) {
    if (!p) return '';
    return state.meta.lang === 'en' ? p.titleEn : p.titleRu;
  }

  function presetSub(p) {
    if (!p) return '';
    return state.meta.lang === 'en' ? p.subtitleEn : p.subtitleRu;
  }

  function runEffects(effects) {
    if (!Array.isArray(effects) || !effects.length) return;
    for (var i = 0; i < effects.length; i++) {
      var ef = effects[i];
      if (!ef) continue;
      if (ef.type === 'sound' && AudioEng) {
        AudioEng.play(ef.sound);
        if (window.AtelierNativeBridge && typeof window.AtelierNativeBridge.onSound === 'function') {
          try { window.AtelierNativeBridge.onSound(ef.sound); } catch (e) {}
        }
      } else if (ef.type === 'demo_expired') {
        openProModal();
      } else if (ef.type === 'pro_gate') {
        openProModal();
      }
    }
  }

  function broadcastState() {
    if (broadcast) {
      try {
        broadcast.postMessage({ type: 'state_update', state: state });
      } catch (e) {}
    }
  }

  function dispatch(action, opts) {
    var options = opts || {};
    if (AudioEng) AudioEng.unlock();

    var result = Rules.applyAction(state, action);
    state = result.state;
    applyTheme();
    if (AudioEng) AudioEng.setVolume(state.meta.volume);
    persistState();
    runEffects(result.effects);

    if (!options.fromRemote) {
      broadcastState();
      if (serverInfo.online && isHttpOrigin()) {
        fetch('./api/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: action, pin: serverInfo.pin })
        }).catch(function () {});
      }
    }

    if (window.AtelierNativeBridge) {
      if (typeof window.AtelierNativeBridge.publishState === 'function') {
        try { window.AtelierNativeBridge.publishState(JSON.stringify(state)); } catch (e) {}
      } else if (typeof window.AtelierNativeBridge.onStateChanged === 'function') {
        try { window.AtelierNativeBridge.onStateChanged(JSON.stringify(state)); } catch (e) {}
      }
    }

    renderAll();
  }

  function isHttpOrigin() {
    return typeof location !== 'undefined' && (location.protocol === 'http:' || location.protocol === 'https:');
  }

  function isStaticRemoteHost() {
    return typeof location !== 'undefined' &&
      (location.protocol === 'file:' || (location.hostname && location.hostname.endsWith('.github.io')));
  }

  function readNativeRemoteInfo() {
    if (!window.AtelierNativeBridge || typeof window.AtelierNativeBridge.getRemoteInfoJson !== 'function') {
      return;
    }
    try {
      var raw = window.AtelierNativeBridge.getRemoteInfoJson();
      var info = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (info && info.url) {
        serverInfo.online = true;
        serverInfo.lanUrl = String(info.url);
      }
      if (info && typeof info.pin === 'string' && info.pin.length >= 4) {
        serverInfo.pin = info.pin;
        serverInfo.pinEnabled = true;
      }
    } catch (e) {}
  }

  function renderPenaltyChips(penalties) {
    if (!Array.isArray(penalties) || !penalties.length) return '';
    return '<div class="penalty-chips" style="display:flex;gap:6px;flex-wrap:wrap;justify-content:center;margin-top:6px;">' +
      penalties.map(function (pen, idx) {
        var pid = pen.id || ('idx_' + idx);
        var label = pen.player ? ('#' + esc(pen.player) + ' ') : '';
        return '<span class="penalty-chip tabular" data-penalty-clock="' + esc(pid) + '" style="padding:3px 8px;border-radius:8px;background:rgba(196,91,75,0.18);color:#C45B4B;font-size:13px;font-weight:700;">' +
          label + esc(formatClockMs(pen.remainingMs, false)) + '</span>';
      }).join('') +
    '</div>';
  }

  function launchModeOrPreset(opts) {
    var isPro = Boolean(opts.isPro);
    var presetId = opts.presetId || null;
    var mode = opts.mode || 'padel_tennis';

    if (isPro && !state.meta.isProUnlocked) {
      drawerOpen = false;
      activeView = mode;
      dispatch({
        type: 'START_PRO_DEMO',
        targetMode: mode,
        presetId: presetId,
        seconds: 15
      });
      return;
    }

    drawerOpen = false;
    activeView = mode;
    if (presetId) {
      dispatch({ type: 'LOAD_PRESET', presetId: presetId });
    } else if (mode === 'history') {
      renderAll();
    } else {
      dispatch({ type: 'SET_MODE', mode: mode });
    }
    setTimeout(function () { Nav.focusFirst(); }, 60);
  }

  function openHome() {
    drawerOpen = false;
    qrModalOpen = false;
    proModalOpen = false;
    activeView = 'home';
    renderAll();
    setTimeout(function () { Nav.focusFirst(); }, 60);
  }

  function openDrawer(tab) {
    if (tab) drawerTab = tab;
    drawerOpen = true;
    qrModalOpen = false;
    proModalOpen = false;
    renderAll();
    setTimeout(function () { Nav.focusFirst(); }, 80);
  }

  function closeDrawer() {
    drawerOpen = false;
    renderAll();
    setTimeout(function () { Nav.focusFirst(); }, 60);
  }

  function openQrModal() {
    qrModalOpen = true;
    proModalOpen = false;
    renderQrModal();
    renderModalsVisibility();
    setTimeout(function () { Nav.focusFirst(); }, 60);
  }

  function closeQrModal() {
    qrModalOpen = false;
    renderModalsVisibility();
    setTimeout(function () { Nav.focusFirst(); }, 60);
  }

  function openProModal() {
    proModalOpen = true;
    qrModalOpen = false;
    renderProModal();
    renderModalsVisibility();
    setTimeout(function () { Nav.focusFirst(); }, 60);
  }

  function closeProModal() {
    proModalOpen = false;
    renderModalsVisibility();
    setTimeout(function () { Nav.focusFirst(); }, 60);
  }

  function handleBack() {
    if (proModalOpen) { closeProModal(); return; }
    if (qrModalOpen) { closeQrModal(); return; }
    if (drawerOpen) { closeDrawer(); return; }
    if (activeView !== 'home') { openHome(); return; }
  }

  // ---- Rendering: Level 1 Home ----

  function renderHome() {
    var dark = isDarkTheme(state.meta.theme);
    var quickIds = [
      'padel_golden_1set',
      'tennis_classic_1set',
      'futsal_2x20',
      'hiit_tabata_8x20',
      'boxing_12x3m'
    ];
    var quickHtml = quickIds.map(function (id) {
      var p = findPreset(id);
      if (!p) return '';
      return '<button type="button" class="quick-chip" data-nav data-action="quick-preset" data-preset="' + esc(p.id) + '">' +
        '<span>' + esc(presetTitle(p)) + '</span>' +
        '</button>';
    }).join('');

    var proPillText = state.meta.isProUnlocked ? t('btn_pro_active') : t('btn_pro_pill');

    homeScreen.innerHTML =
      '<header class="topbar">' +
        '<div class="brand">' +
          '<span class="brand-word">atelier</span>' +
          '<span class="brand-tag">' + esc(t('brand_sub')) + '</span>' +
        '</div>' +
        '<div class="topbar-actions">' +
          '<span class="sync-dot ' + (serverInfo.online ? 'is-online' : '') + '">' + esc(serverInfo.online ? t('sync_online') : t('sync_local')) + '</span>' +
          '<button type="button" class="pill-btn" data-nav data-action="open-drawer">' + esc(t('btn_more')) + '</button>' +
          '<button type="button" class="pill-btn" data-nav data-action="toggle-theme">' + esc(dark ? t('btn_theme_alabaster') : t('btn_theme_charcoal')) + '</button>' +
          '<button type="button" class="pill-btn" data-nav data-action="open-qr">' + esc(t('btn_qr')) + '</button>' +
          '<button type="button" class="pill-btn is-pro" data-nav data-action="open-pro">' + esc(proPillText) + '</button>' +
        '</div>' +
      '</header>' +

      '<main class="home-center">' +
        '<div class="home-intro">' +
          '<span class="home-tagline">' + esc(t('home_tagline')) + '</span>' +
        '</div>' +

        '<section class="home-grid" aria-label="Primary modes">' +
          homeCardHtml({
            key: 'padel',
            accent: '#C86D51',
            icon: '◎',
            title: t('card_padel_title'),
            sub: t('card_padel_sub'),
            meta: 'PADEL / TENNIS',
            isPro: false,
            mode: 'padel_tennis',
            presetId: 'padel_golden_1set',
            isDefault: true
          }) +
          homeCardHtml({
            key: 'team',
            accent: '#5B7C99',
            icon: '◫',
            title: t('card_team_title'),
            sub: t('card_team_sub'),
            meta: 'FUTSAL / VOLLEY',
            isPro: false,
            mode: 'team_match',
            presetId: 'futsal_2x20'
          }) +
          homeCardHtml({
            key: 'hiit',
            accent: '#6E8B74',
            icon: '◷',
            title: t('card_hiit_title'),
            sub: t('card_hiit_sub'),
            meta: 'TABATA / BOXING',
            isPro: false,
            mode: 'rounds_hiit',
            presetId: 'hiit_tabata_8x20'
          }) +
          homeCardHtml({
            key: 'poker',
            accent: '#A9814D',
            icon: '✦',
            title: t('card_poker_title'),
            sub: t('card_poker_sub'),
            meta: '12 BLIND LEVELS',
            isPro: true,
            mode: 'poker',
            presetId: 'poker_home_deepstack'
          }) +
        '</section>' +
      '</main>' +

      '<footer class="home-bottom">' +
        '<div class="quick-strip">' +
          '<span class="quick-label">' + esc(t('quick_presets_label')) + '</span>' +
          quickHtml +
        '</div>' +
        '<div class="home-footer">' +
          '<span class="remote-legend">' + esc(t('remote_legend')) + '</span>' +
          '<nav class="footer-links" aria-label="Info">' +
            '<a class="footer-link" href="./about.html" data-nav>' + esc(t('footer_about')) + '</a>' +
            '<a class="footer-link" href="./install.html" data-nav>' + esc(t('footer_install')) + '</a>' +
            '<a class="footer-link" href="./privacy.html" data-nav>' + esc(t('footer_privacy')) + '</a>' +
            '<a class="footer-link" href="./terms.html" data-nav>' + esc(t('footer_terms')) + '</a>' +
          '</nav>' +
        '</div>' +
      '</footer>';
  }

  function homeCardHtml(c) {
    var badge = c.isPro && !state.meta.isProUnlocked
      ? '<span class="pro-badge">' + esc(t('badge_pro')) + '</span>'
      : '<span class="free-badge">' + esc(t('badge_free')) + '</span>';

    return '<button type="button" class="home-card" style="--card-accent:' + esc(c.accent) + ';" ' +
      'data-nav ' + (c.isDefault ? 'data-nav-default="true"' : '') + ' ' +
      'data-action="launch" data-mode="' + esc(c.mode) + '" data-preset="' + esc(c.presetId) + '" data-pro="' + (c.isPro ? '1' : '0') + '">' +
      '<div class="home-card-top">' +
        '<span class="home-card-icon" aria-hidden="true">' + c.icon + '</span>' +
        badge +
      '</div>' +
      '<div class="home-card-body">' +
        '<div class="home-card-title">' + esc(c.title) + '</div>' +
        '<div class="home-card-sub">' + esc(c.sub) + '</div>' +
      '</div>' +
      '<div class="home-card-meta">' +
        '<span>' + esc(c.meta) + '</span>' +
        '<span>→</span>' +
      '</div>' +
    '</button>';
  }

  // ---- Rendering: Active Scoreboards ----

  function sbHeaderHtml(titleText) {
    var preset = findPreset(state.meta.activePresetId);
    var subtitle = activeView !== 'history' && preset ? presetTitle(preset) : titleText;
    return '<header class="sb-header">' +
      '<div class="sb-mode-meta">' +
        '<button type="button" class="pill-btn" data-nav data-action="go-home">← ' + esc(t('btn_home')) + '</button>' +
        '<span class="sb-mode-title">' + esc(subtitle) + '</span>' +
      '</div>' +
      '<div class="topbar-actions">' +
        '<button type="button" class="pill-btn" data-nav data-action="open-drawer">' + esc(t('btn_more')) + '</button>' +
        '<button type="button" class="pill-btn" data-nav data-action="open-qr">' + esc(t('btn_qr')) + '</button>' +
        '<button type="button" class="pill-btn is-pro" data-nav data-action="open-pro">' + esc(state.meta.isProUnlocked ? t('btn_pro_active') : '✦ PRO') + '</button>' +
      '</div>' +
    '</header>';
  }

  function formatPadelPoint(padel, side) {
    if (padel.isTiebreak) {
      return String(side === 'A' ? padel.pointIndexA : padel.pointIndexB);
    }
    var idx = side === 'A' ? padel.pointIndexA : padel.pointIndexB;
    if (padel.pointIndexA >= 3 && padel.pointIndexB >= 3 && !padel.goldenPoint) {
      if (padel.advTeam === side) return 'AD';
      return '40';
    }
    return PADEL_POINTS[Math.min(3, idx)] || '0';
  }

  function teamHeadHtml(side, isServing) {
    var tm = state.teams[side] || { name: side };
    var logo = tm.logoDataUrl ? '<img class="team-logo" src="' + esc(tm.logoDataUrl) + '" alt="">' : '<span class="team-dot"></span>';
    return '<div class="team-head">' +
      logo +
      '<span class="team-name">' + esc(tm.name) + '</span>' +
      (isServing ? '<span class="serve-pill">' + esc(t('serve')) + '</span>' : '') +
    '</div>';
  }

  function renderScoreboard() {
    var body = '';
    var controls = '';
    var title = '';

    if (activeView === 'padel_tennis') {
      var p = state.padel;
      var ptA = formatPadelPoint(p, 'A');
      var ptB = formatPadelPoint(p, 'B');
      var centerBanner = '';
      if (p.matchWinner) centerBanner = '<span class="status-banner is-accent">' + esc(t('winner_label')) + ': ' + esc(state.teams[p.matchWinner].name) + '</span>';
      else if (p.matchPoint) centerBanner = '<span class="status-banner is-accent">' + esc(t('match_point')) + '</span>';
      else if (p.isTiebreak) centerBanner = '<span class="status-banner">' + esc(p.superTiebreak ? t('super_tiebreak') : t('tiebreak')) + '</span>';
      else centerBanner = '<span class="status-banner">' + esc(p.goldenPoint ? t('golden_point') : t('advantage')) + '</span>';

      var setsHtml = p.sets.map(function (s, idx) {
        return '<div class="set-chip"><span>' + esc(t('set_label')) + ' ' + (idx + 1) + '</span><strong>' + s.a + ' : ' + s.b + '</strong></div>';
      }).join('');

      title = t('card_padel_title');
      body = '<div class="sb-split">' +
        '<button type="button" class="score-tap-card ' + (p.server === 'A' ? 'is-serving' : '') + '" style="--team-color:' + teamColor('A') + ';" data-nav data-nav-default="true" data-action="dispatch" data-type="SCORE_POINT" data-team="A">' +
          teamHeadHtml('A', p.server === 'A') +
          '<div class="massive-digit ' + (ptA === 'AD' ? 'is-ad' : '') + '">' + esc(ptA) + '</div>' +
          '<div class="team-substats tabular">' +
            '<span>' + esc(t('games_label')) + '<strong>' + p.gamesA + '</strong></span>' +
            '<span>' + esc(t('sets_label')) + '<strong>' + p.setsWonA + '</strong></span>' +
          '</div>' +
        '</button>' +

        '<div class="sb-center-col">' +
          centerBanner +
          '<div class="clock-massive tabular">' + p.gamesA + ' : ' + p.gamesB + '</div>' +
          '<div class="sets-strip">' + (setsHtml || '<div class="set-chip"><span>' + esc(t('set_label')) + ' ' + p.currentSet + '</span><strong>0 : 0</strong></div>') + '</div>' +
        '</div>' +

        '<button type="button" class="score-tap-card ' + (p.server === 'B' ? 'is-serving' : '') + '" style="--team-color:' + teamColor('B') + ';" data-nav data-action="dispatch" data-type="SCORE_POINT" data-team="B">' +
          teamHeadHtml('B', p.server === 'B') +
          '<div class="massive-digit ' + (ptB === 'AD' ? 'is-ad' : '') + '">' + esc(ptB) + '</div>' +
          '<div class="team-substats tabular">' +
            '<span>' + esc(t('games_label')) + '<strong>' + p.gamesB + '</strong></span>' +
            '<span>' + esc(t('sets_label')) + '<strong>' + p.setsWonB + '</strong></span>' +
          '</div>' +
        '</button>' +
      '</div>';

      controls =
        '<button type="button" class="ctrl-btn is-clay" data-nav data-action="dispatch" data-type="SCORE_POINT" data-team="A">+1 ' + esc(state.teams.A.name) + '</button>' +
        '<button type="button" class="ctrl-btn is-slate" data-nav data-action="dispatch" data-type="SCORE_POINT" data-team="B">+1 ' + esc(state.teams.B.name) + '</button>' +
        '<span class="ctrl-divider"></span>' +
        '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="TOGGLE_SERVER">' + esc(t('serve')) + '</button>' +
        '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="TOGGLE_GOLDEN_POINT">' + esc(p.goldenPoint ? t('golden_point') : t('advantage')) + '</button>' +
        '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="SWAP_SIDES">' + esc(t('btn_swap')) + '</button>' +
        '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="UNDO">' + esc(t('btn_undo')) + '</button>' +
        '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="TRIGGER_SOUND" data-sound="whistle">' + esc(t('btn_sound')) + '</button>' +
        '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="RESET_MATCH">' + esc(t('btn_reset')) + '</button>';

    } else if (activeView === 'team_match') {
      var tm = state.team;
      title = t('card_team_title');
      var hasClock = tm.periodDurationMs > 0;
      var centerTm = hasClock
        ? '<span class="status-banner">' + esc(t('half_label')) + ' ' + tm.period + ' / ' + tm.maxPeriods + '</span>' +
          '<div class="clock-massive tabular" data-clock-main="team">' + esc(formatClockMs(tm.clockMs, true)) + '</div>'
        : '<span class="status-banner">' + esc(t('sets_label')) + '</span>' +
          '<div class="clock-massive tabular">' + tm.setsA + ' : ' + tm.setsB + '</div>';

      body = '<div class="sb-split">' +
        '<button type="button" class="score-tap-card ' + (tm.rallyMode && tm.server === 'A' ? 'is-serving' : '') + '" style="--team-color:' + teamColor('A') + ';" data-nav data-nav-default="true" data-action="dispatch" data-type="TEAM_ADD_SCORE" data-team="A" data-delta="1">' +
          teamHeadHtml('A', tm.rallyMode && tm.server === 'A') +
          '<div class="massive-digit">' + tm.scoreA + '</div>' +
          '<div class="team-substats tabular">' +
            (hasClock ? '<span>' + esc(t('fouls_label')) + '<strong>' + tm.foulsA + '</strong></span>' + ((tm.foulLimit > 0 && tm.foulsA >= tm.foulLimit) ? '<span class="foul-bonus-pill">' + esc(t('foul_bonus_label')) + '</span>' : '') : '<span>' + esc(t('sets_label')) + '<strong>' + tm.setsA + '</strong></span>') +
          '</div>' +
          renderPenaltyChips(tm.penaltiesA) +
        '</button>' +

        '<div class="sb-center-col">' +
          centerTm +
          (tm.matchWinner ? '<span class="status-banner is-accent">' + esc(t('winner_label')) + ': ' + esc(state.teams[tm.matchWinner].name) + '</span>' : '') +
        '</div>' +

        '<button type="button" class="score-tap-card ' + (tm.rallyMode && tm.server === 'B' ? 'is-serving' : '') + '" style="--team-color:' + teamColor('B') + ';" data-nav data-action="dispatch" data-type="TEAM_ADD_SCORE" data-team="B" data-delta="1">' +
          teamHeadHtml('B', tm.rallyMode && tm.server === 'B') +
          '<div class="massive-digit">' + tm.scoreB + '</div>' +
          '<div class="team-substats tabular">' +
            (hasClock ? '<span>' + esc(t('fouls_label')) + '<strong>' + tm.foulsB + '</strong></span>' + ((tm.foulLimit > 0 && tm.foulsB >= tm.foulLimit) ? '<span class="foul-bonus-pill">' + esc(t('foul_bonus_label')) + '</span>' : '') : '<span>' + esc(t('sets_label')) + '<strong>' + tm.setsB + '</strong></span>') +
          '</div>' +
          renderPenaltyChips(tm.penaltiesB) +
        '</button>' +
      '</div>';

      controls =
        '<button type="button" class="ctrl-btn is-clay" data-nav data-action="dispatch" data-type="TEAM_ADD_SCORE" data-team="A" data-delta="1">+1 A</button>' +
        '<button type="button" class="ctrl-btn is-slate" data-nav data-action="dispatch" data-type="TEAM_ADD_SCORE" data-team="B" data-delta="1">+1 B</button>' +
        (hasClock
          ? '<button type="button" class="ctrl-btn is-primary" data-nav data-action="dispatch" data-type="TEAM_TOGGLE_CLOCK">' + esc(tm.running ? t('btn_pause') : t('btn_start')) + '</button>' +
            '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="TEAM_ADD_FOUL" data-team="A" data-delta="1">' + esc(t('foul_short')) + ' A</button>' +
            '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="TEAM_ADD_FOUL" data-team="B" data-delta="1">' + esc(t('foul_short')) + ' B</button>' +
            '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="TEAM_NEXT_PERIOD">' + esc(t('next_period')) + '</button>'
          : '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="TEAM_WIN_SET" data-team="A">' + esc(t('win_set')) + ' A</button>' +
            '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="TEAM_WIN_SET" data-team="B">' + esc(t('win_set')) + ' B</button>') +
        '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="UNDO">' + esc(t('btn_undo')) + '</button>' +
        '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="TRIGGER_SOUND" data-sound="siren">' + esc(t('btn_sound')) + '</button>' +
        '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="RESET_MATCH">' + esc(t('btn_reset')) + '</button>';

    } else if (activeView === 'basketball') {
      var bb = state.basketball;
      var urgentShot = bb.shotClockMs <= 5000;
      title = t('spec_bball_title');

      body = '<div class="sb-split">' +
        '<button type="button" class="score-tap-card ' + (bb.possession === 'A' ? 'is-serving' : '') + '" style="--team-color:' + teamColor('A') + ';" data-nav data-nav-default="true" data-action="dispatch" data-type="BBALL_ADD_POINTS" data-team="A" data-points="2">' +
          teamHeadHtml('A', bb.possession === 'A') +
          '<div class="massive-digit">' + bb.scoreA + '</div>' +
          '<div class="team-substats tabular">' +
            '<span>' + esc(t('fouls_label')) + '<strong>' + bb.foulsA + '</strong></span>' +
            (bb.foulsA >= bb.bonusThreshold ? '<span class="foul-bonus-pill">' + esc(t('bonus_label')) + '</span>' : '') +
            '<span>TO<strong>' + bb.timeoutsA + '</strong></span>' +
          '</div>' +
        '</button>' +

        '<div class="sb-center-col">' +
          '<span class="status-banner">' + esc(t('quarter_label')) + ' ' + bb.period + ' / ' + bb.maxPeriods + '</span>' +
          '<div class="clock-massive tabular" data-clock-main="basketball">' + esc(formatClockMs(bb.gameClockMs, true)) + '</div>' +
          '<div class="shot-clock-box ' + (urgentShot ? 'is-urgent' : '') + '" data-clock-shot-wrap>' +
            '<span class="shot-clock-label">' + esc(t('shot_clock')) + '</span>' +
            '<span class="shot-clock-val tabular" data-clock-shot="basketball">' + esc(formatShotClock(bb.shotClockMs)) + '</span>' +
          '</div>' +
        '</div>' +

        '<button type="button" class="score-tap-card ' + (bb.possession === 'B' ? 'is-serving' : '') + '" style="--team-color:' + teamColor('B') + ';" data-nav data-action="dispatch" data-type="BBALL_ADD_POINTS" data-team="B" data-points="2">' +
          teamHeadHtml('B', bb.possession === 'B') +
          '<div class="massive-digit">' + bb.scoreB + '</div>' +
          '<div class="team-substats tabular">' +
            '<span>' + esc(t('fouls_label')) + '<strong>' + bb.foulsB + '</strong></span>' +
            (bb.foulsB >= bb.bonusThreshold ? '<span class="foul-bonus-pill">' + esc(t('bonus_label')) + '</span>' : '') +
            '<span>TO<strong>' + bb.timeoutsB + '</strong></span>' +
          '</div>' +
        '</button>' +
      '</div>';

      controls =
        '<button type="button" class="ctrl-btn is-primary" data-nav data-action="dispatch" data-type="BBALL_TOGGLE_CLOCK">' + esc(bb.running ? t('btn_pause') : t('btn_start')) + '</button>' +
        '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="BBALL_RESET_SHOT_CLOCK" data-seconds="' + bb.shotClockMax + '">' + bb.shotClockMax + 's</button>' +
        '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="BBALL_RESET_SHOT_CLOCK" data-seconds="' + bb.offensiveReboundShotClock + '">' + bb.offensiveReboundShotClock + 's</button>' +
        '<span class="ctrl-divider"></span>' +
        '<button type="button" class="ctrl-btn is-clay" data-nav data-action="dispatch" data-type="BBALL_ADD_POINTS" data-team="A" data-points="2">+2 A</button>' +
        '<button type="button" class="ctrl-btn is-clay" data-nav data-action="dispatch" data-type="BBALL_ADD_POINTS" data-team="A" data-points="3">+3 A</button>' +
        '<button type="button" class="ctrl-btn is-slate" data-nav data-action="dispatch" data-type="BBALL_ADD_POINTS" data-team="B" data-points="2">+2 B</button>' +
        '<button type="button" class="ctrl-btn is-slate" data-nav data-action="dispatch" data-type="BBALL_ADD_POINTS" data-team="B" data-points="3">+3 B</button>' +
        '<span class="ctrl-divider"></span>' +
        '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="BBALL_ADD_FOUL" data-team="A" data-delta="1">' + esc(t('foul_short')) + ' A</button>' +
        '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="BBALL_ADD_FOUL" data-team="B" data-delta="1">' + esc(t('foul_short')) + ' B</button>' +
        '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="UNDO">' + esc(t('btn_undo')) + '</button>' +
        '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="TRIGGER_SOUND" data-sound="siren">' + esc(t('btn_sound')) + '</button>';

    } else if (activeView === 'billiards') {
      var bl = state.billiards;
      var isSnooker = bl.variant === 'snooker';
      title = t('spec_billiards_title');

      body = '<div class="sb-split">' +
        '<button type="button" class="score-tap-card ' + (bl.activePlayer === 'A' ? 'is-serving' : '') + '" style="--team-color:' + teamColor('A') + ';" data-nav data-nav-default="true" data-action="dispatch" data-type="' + (isSnooker ? 'BILLIARDS_SNOOKER_BALL' : 'BILLIARDS_WIN_FRAME') + '" data-team="A" data-points="1">' +
          teamHeadHtml('A', bl.activePlayer === 'A') +
          '<div class="massive-digit">' + (isSnooker ? bl.scoreA : bl.framesA) + '</div>' +
          '<div class="team-substats tabular">' +
            '<span>' + esc(t('frames_label')) + '<strong>' + bl.framesA + '</strong></span>' +
            (isSnooker ? '<span>' + esc(t('high_break')) + '<strong>' + bl.highestBreakA + '</strong></span>' : '') +
          '</div>' +
        '</button>' +

        '<div class="sb-center-col">' +
          '<span class="status-banner">' + esc(isSnooker ? 'SNOOKER' : 'POOL · RACE ' + bl.framesToWin) + '</span>' +
          '<div class="clock-massive tabular">' + bl.framesA + ' : ' + bl.framesB + '</div>' +
          (isSnooker
            ? '<div class="sets-strip">' +
                '<div class="set-chip"><span>' + esc(t('break_label')) + '</span><strong>' + bl.currentBreak + '</strong></div>' +
                '<div class="set-chip"><span>' + esc(t('reds_left')) + '</span><strong>' + bl.redsRemaining + '</strong></div>' +
              '</div>'
            : '') +
        '</div>' +

        '<button type="button" class="score-tap-card ' + (bl.activePlayer === 'B' ? 'is-serving' : '') + '" style="--team-color:' + teamColor('B') + ';" data-nav data-action="dispatch" data-type="' + (isSnooker ? 'BILLIARDS_SNOOKER_BALL' : 'BILLIARDS_WIN_FRAME') + '" data-team="B" data-points="1">' +
          teamHeadHtml('B', bl.activePlayer === 'B') +
          '<div class="massive-digit">' + (isSnooker ? bl.scoreB : bl.framesB) + '</div>' +
          '<div class="team-substats tabular">' +
            '<span>' + esc(t('frames_label')) + '<strong>' + bl.framesB + '</strong></span>' +
            (isSnooker ? '<span>' + esc(t('high_break')) + '<strong>' + bl.highestBreakB + '</strong></span>' : '') +
          '</div>' +
        '</button>' +
      '</div>';

      if (isSnooker) {
        controls =
          '<button type="button" class="ctrl-btn is-clay" data-nav data-action="dispatch" data-type="BILLIARDS_SNOOKER_BALL" data-points="1">+1</button>' +
          '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="BILLIARDS_SNOOKER_BALL" data-points="2">+2</button>' +
          '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="BILLIARDS_SNOOKER_BALL" data-points="3">+3</button>' +
          '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="BILLIARDS_SNOOKER_BALL" data-points="4">+4</button>' +
          '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="BILLIARDS_SNOOKER_BALL" data-points="5">+5</button>' +
          '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="BILLIARDS_SNOOKER_BALL" data-points="6">+6</button>' +
          '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="BILLIARDS_SNOOKER_BALL" data-points="7">+7</button>' +
          '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="BILLIARDS_SNOOKER_BALL" data-points="4" data-foul="1">' + esc(t('foul_min4')) + '</button>' +
          '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="BILLIARDS_END_BREAK">' + esc(t('end_break')) + '</button>' +
          '<button type="button" class="ctrl-btn is-primary" data-nav data-action="dispatch" data-type="BILLIARDS_WIN_FRAME">' + esc(t('win_frame')) + '</button>' +
          '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="UNDO">' + esc(t('btn_undo')) + '</button>';
      } else {
        controls =
          '<button type="button" class="ctrl-btn is-clay" data-nav data-action="dispatch" data-type="BILLIARDS_WIN_FRAME" data-team="A">' + esc(t('win_frame')) + ' A</button>' +
          '<button type="button" class="ctrl-btn is-slate" data-nav data-action="dispatch" data-type="BILLIARDS_WIN_FRAME" data-team="B">' + esc(t('win_frame')) + ' B</button>' +
          '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="BILLIARDS_END_BREAK">' + esc(t('end_break')) + '</button>' +
          '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="UNDO">' + esc(t('btn_undo')) + '</button>' +
          '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="RESET_MATCH">' + esc(t('btn_reset')) + '</button>';
      }

    } else if (activeView === 'rounds_hiit') {
      var h = state.hiit;
      title = t('card_hiit_title');
      var phaseMap = {
        idle: { label: t('hiit_idle'), color: '#969188', total: h.workMs },
        prep: { label: t('hiit_prep'), color: '#C5A880', total: h.prepMs },
        work: { label: t('hiit_work'), color: '#6E8B74', total: h.workMs },
        rest: { label: t('hiit_rest'), color: '#5B7C99', total: h.restMs },
        completed: { label: t('hiit_done'), color: '#A9814D', total: 1 }
      };
      var ph = phaseMap[h.phase] || phaseMap.idle;
      var pct = ph.total > 0 ? Math.max(0, Math.min(100, ((ph.total - h.phaseRemainingMs) / ph.total) * 100)) : 100;

      body = '<div class="hiit-stage" style="--phase-color:' + ph.color + ';">' +
        '<span class="hiit-phase-pill">' + esc(ph.label) + '</span>' +
        '<div class="hiit-clock tabular" data-clock-main="hiit">' + esc(formatClockMs(h.phaseRemainingMs, true)) + '</div>' +
        '<div class="hiit-progress"><div class="hiit-progress-fill" data-hiit-progress style="width:' + pct.toFixed(1) + '%;"></div></div>' +
        '<div class="hiit-meta tabular">' + esc(t('hiit_round')) + ' ' + h.round + ' / ' + h.totalRounds + '</div>' +
      '</div>';

      controls =
        '<button type="button" class="ctrl-btn is-primary" data-nav data-nav-default="true" data-action="dispatch" data-type="HIIT_TOGGLE">' + esc(h.running ? t('btn_pause') : t('btn_start')) + '</button>' +
        '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="HIIT_SKIP_PHASE">' + esc(t('hiit_skip')) + '</button>' +
        '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="TRIGGER_SOUND" data-sound="gong">' + esc(t('btn_sound')) + '</button>' +
        '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="HIIT_RESET">' + esc(t('btn_reset')) + '</button>';

    } else if (activeView === 'poker') {
      var pk = state.poker;
      var stats = Rules.computePokerStats(pk);
      var cur = stats.currentLevel;
      var nxt = stats.nextLevel;
      title = pk.tournamentName || t('card_poker_title');

      var curLabel = cur && cur.isBreak
        ? t('poker_break')
        : (cur ? cur.smallBlind + ' / ' + cur.bigBlind + (cur.ante ? ' · ' + t('poker_ante') + ' ' + cur.ante : '') : '—');
      var nxtLabel = nxt
        ? (nxt.isBreak ? t('poker_break') : nxt.smallBlind + ' / ' + nxt.bigBlind + (nxt.ante ? ' (' + nxt.ante + ')' : ''))
        : '—';

      var payoutsHtml = stats.payouts.map(function (po) {
        return '<div class="payout-row"><span>' + po.place + ' ' + esc(t('poker_place')) + ' (' + po.percent + '%)</span><strong>$' + po.amount.toLocaleString() + '</strong></div>';
      }).join('');

      body = '<div class="poker-layout">' +
        '<div class="poker-main">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;">' +
            '<span class="status-banner ' + (cur && cur.isBreak ? 'is-accent' : '') + '">' + esc(cur ? (state.meta.lang === 'en' ? cur.labelEn : cur.labelRu) : '—') + '</span>' +
            (!state.meta.isProUnlocked ? '<span class="free-badge">' + esc(t('poker_free_limit')) + '</span>' : '') +
          '</div>' +
          '<div class="poker-clock tabular" data-clock-main="poker">' + esc(formatClockMs(pk.levelRemainingMs, false)) + '</div>' +
          '<div>' +
            '<div class="poker-stat-label">' + esc(t('poker_blinds')) + '</div>' +
            '<div class="poker-blinds-val tabular">' + esc(curLabel) + '</div>' +
            '<div style="margin-top:8px;color:var(--ink-secondary);font-size:15px;">' + esc(t('poker_next_level')) + ': <strong>' + esc(nxtLabel) + '</strong></div>' +
          '</div>' +
        '</div>' +

        '<div class="poker-side">' +
          '<div class="poker-stats-grid">' +
            '<div class="poker-stat-box"><div class="poker-stat-label">' + esc(t('poker_players')) + '</div><div class="poker-stat-value">' + pk.activePlayers + ' / ' + pk.totalEntries + '</div></div>' +
            '<div class="poker-stat-box"><div class="poker-stat-label">' + esc(t('poker_avg_stack')) + '</div><div class="poker-stat-value">' + stats.avgStack.toLocaleString() + '</div></div>' +
            '<div class="poker-stat-box"><div class="poker-stat-label">' + esc(t('poker_prize_pool')) + '</div><div class="poker-stat-value">$' + stats.prizePool.toLocaleString() + '</div></div>' +
            '<div class="poker-stat-box"><div class="poker-stat-label">AVG BB</div><div class="poker-stat-value">' + stats.avgStackBB + '</div></div>' +
          '</div>' +
          '<div>' +
            '<div class="poker-stat-label">' + esc(t('poker_payouts')) + '</div>' +
            '<div class="payout-list">' + payoutsHtml + '</div>' +
          '</div>' +
        '</div>' +
      '</div>';

      controls =
        '<button type="button" class="ctrl-btn is-primary" data-nav data-nav-default="true" data-action="dispatch" data-type="POKER_TOGGLE_CLOCK">' + esc(pk.running ? t('btn_pause') : t('btn_start')) + '</button>' +
        '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="POKER_PREV_LEVEL">' + esc(t('poker_prev')) + '</button>' +
        '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="POKER_NEXT_LEVEL">' + esc(t('poker_next')) + '</button>' +
        '<span class="ctrl-divider"></span>' +
        '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="POKER_PLAYER_JOIN">' + esc(t('poker_join')) + '</button>' +
        '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="POKER_PLAYER_BUST">' + esc(t('poker_bust')) + '</button>' +
        '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="POKER_ADD_REBUY">' + esc(t('poker_rebuy')) + '</button>' +
        '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="POKER_ADD_ADDON">' + esc(t('poker_addon')) + '</button>' +
        '<button type="button" class="ctrl-btn" data-nav data-action="dispatch" data-type="TRIGGER_SOUND" data-sound="bell">' + esc(t('btn_sound')) + '</button>';

    } else if (activeView === 'bracket') {
      var br = state.bracket;
      title = br.title || t('bracket_title');
      var roundsHtml = br.rounds.map(function (round, rIdx) {
        var rName = rIdx === br.rounds.length - 1 ? t('bracket_final')
          : (rIdx === br.rounds.length - 2 ? t('bracket_sf')
          : (rIdx === br.rounds.length - 3 ? t('bracket_qf') : t('bracket_round_1')));
        var matchesHtml = round.map(function (m, mIdx) {
          return '<div class="bracket-match" data-nav>' +
            '<div class="bracket-slot ' + (m.winner && m.winner === m.p1 ? 'is-winner' : '') + '">' +
              '<span>' + esc(m.p1 || '—') + '</span>' +
              (m.p1 && m.p2 ? '<button type="button" class="bracket-slot-btn" data-nav data-action="bracket-win" data-r="' + rIdx + '" data-m="' + mIdx + '" data-slot="p1">✓</button>' : '') +
            '</div>' +
            '<div class="bracket-slot ' + (m.winner && m.winner === m.p2 ? 'is-winner' : '') + '">' +
              '<span>' + esc(m.p2 || '—') + '</span>' +
              (m.p1 && m.p2 ? '<button type="button" class="bracket-slot-btn" data-nav data-action="bracket-win" data-r="' + rIdx + '" data-m="' + mIdx + '" data-slot="p2">✓</button>' : '') +
            '</div>' +
          '</div>';
        }).join('');
        return '<div class="bracket-round"><div class="bracket-round-label">' + esc(rName) + '</div>' + matchesHtml + '</div>';
      }).join('');

      body = '<div style="display:flex;flex-direction:column;gap:14px;height:100%;">' +
        (br.champion ? '<div style="text-align:center;"><span class="status-banner is-accent">' + esc(t('bracket_champion')) + ': ' + esc(br.champion) + '</span></div>' : '') +
        '<div class="bracket-wrap">' + roundsHtml + '</div>' +
      '</div>';

      controls =
        '<button type="button" class="ctrl-btn ' + (br.size === 4 ? 'is-primary' : '') + '" data-nav data-action="dispatch" data-type="BRACKET_INIT" data-size="4">' + esc(t('bracket_size_4')) + '</button>' +
        '<button type="button" class="ctrl-btn ' + (br.size === 8 ? 'is-primary' : '') + '" data-nav data-action="dispatch" data-type="BRACKET_INIT" data-size="8">' + esc(t('bracket_size_8')) + '</button>' +
        '<button type="button" class="ctrl-btn ' + (br.size === 16 ? 'is-primary' : '') + '" data-nav data-action="dispatch" data-type="BRACKET_INIT" data-size="16">' + esc(t('bracket_size_16')) + '</button>';

    } else if (activeView === 'history') {
      title = t('history_title');
      var hist = Array.isArray(state.meta.history) ? state.meta.history : [];
      if (!hist.length) {
        body = '<div style="text-align:center;color:var(--ink-secondary);font-size:18px;padding:60px 20px;">' + esc(t('history_empty')) + '</div>';
      } else {
        body = '<div class="history-list">' + hist.map(function (item) {
          var d = new Date(item.timestamp || Date.now());
          var dateStr = d.toLocaleDateString() + ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          return '<div class="history-row">' +
            '<span style="color:var(--ink-tertiary);font-size:13px;" class="tabular">' + esc(dateStr) + '</span>' +
            '<strong>' + esc(item.teamA) + ' — ' + esc(item.teamB) + '</strong>' +
            '<span style="text-align:right;font-weight:600;" class="tabular">' + esc(item.scoreSummary) + '</span>' +
          '</div>';
        }).join('') + '</div>';
      }
      controls = '<button type="button" class="ctrl-btn is-primary" data-nav data-nav-default="true" data-action="go-home">' + esc(t('btn_home')) + '</button>';
    }

    var sponsor = state.meta && state.meta.sponsorBanner;
    var sponsorOverlayHtml = (sponsor && sponsor.active)
      ? '<div class="sponsor-intermission-overlay" role="status" aria-live="polite">' +
          '<div class="sponsor-card">' +
            '<div style="font-size:13px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:#A9814D;margin-bottom:10px;">' +
              esc(sponsor.badge || t('sponsor_badge_default')) +
            '</div>' +
            '<div style="font-size:44px;font-weight:700;line-height:1.15;margin-bottom:10px;">' +
              esc(sponsor.title || t('sponsor_banner_title')) +
            '</div>' +
            (sponsor.subtitle
              ? '<div style="font-size:20px;color:var(--ink-secondary);line-height:1.4;">' + esc(sponsor.subtitle) + '</div>'
              : '') +
          '</div>' +
        '</div>'
      : '';

    sbScreen.innerHTML =
      sbHeaderHtml(title) +
      '<main class="sb-body">' + body + '</main>' +
      '<div class="sb-controls">' + controls + '</div>' +
      sponsorOverlayHtml;
  }

  // ---- Rendering: Level 2 Secondary Drawer (3 Tabs) ----

  function renderDrawer() {
    drawerBackdrop.classList.toggle('is-open', drawerOpen);
    drawerBackdrop.setAttribute('aria-hidden', drawerOpen ? 'false' : 'true');
    if (!drawerOpen) return;

    var tabContent = '';
    if (drawerTab === 'special') {
      var specials = [
        { title: t('spec_bball_title'), sub: t('spec_bball_sub'), mode: 'basketball', presetId: 'basketball_fiba_10m', isPro: true },
        { title: t('spec_billiards_title'), sub: t('spec_billiards_sub'), mode: 'billiards', presetId: 'billiards_pool_race5', isPro: false },
        { title: t('spec_tt_title'), sub: t('spec_tt_sub'), mode: 'team_match', presetId: 'table_tennis_11', isPro: false },
        { title: t('spec_bracket_title'), sub: t('spec_bracket_sub'), mode: 'bracket', presetId: '', isPro: true },
        { title: t('spec_history_title'), sub: t('spec_history_sub'), mode: 'history', presetId: '', isPro: false }
      ];
      tabContent = '<div class="drawer-grid-special">' + specials.map(function (s, idx) {
        var badge = s.isPro && !state.meta.isProUnlocked
          ? '<span class="pro-badge">' + esc(t('badge_pro')) + '</span>'
          : '<span class="free-badge">' + esc(t('badge_free')) + '</span>';
        return '<button type="button" class="drawer-card" data-nav ' + (idx === 0 ? 'data-nav-default="true"' : '') + ' data-action="launch" data-mode="' + esc(s.mode) + '" data-preset="' + esc(s.presetId) + '" data-pro="' + (s.isPro ? '1' : '0') + '">' +
          '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;">' +
            '<div class="drawer-card-title">' + esc(s.title) + '</div>' + badge +
          '</div>' +
          '<div class="drawer-card-sub">' + esc(s.sub) + '</div>' +
        '</button>';
      }).join('') + '</div>';
    } else if (drawerTab === 'presets') {
      var customPresets = Array.isArray(state.meta.customPresets) ? state.meta.customPresets : [];
      var allPresetsList = customPresets.concat(Presets);
      tabContent = '<div class="presets-grid">' + allPresetsList.map(function (p, idx) {
        var isCurrent = p.id === state.meta.activePresetId;
        var badge = p.isCustom
          ? '<span class="free-badge">' + esc(t('custom_preset_badge')) + '</span>'
          : (p.isPro && !state.meta.isProUnlocked
              ? '<span class="pro-badge">' + esc(t('badge_pro')) + '</span>'
              : '<span class="free-badge">' + esc(t('badge_free')) + '</span>');
        return '<button type="button" class="preset-card ' + (isCurrent ? 'is-current' : '') + '" data-nav ' + (idx === 0 ? 'data-nav-default="true"' : '') + ' data-action="launch" data-mode="' + esc(p.mode) + '" data-preset="' + esc(p.id) + '" data-pro="' + (p.isPro ? '1' : '0') + '">' +
          '<div class="preset-card-top">' +
            '<span class="preset-card-title">' + esc(presetTitle(p)) + '</span>' +
            badge +
          '</div>' +
          '<div class="preset-card-sub">' + esc(presetSub(p) || (p.isCustom ? String(p.mode || '').replace(/_/g, ' ') : '')) + '</div>' +
        '</button>';
      }).join('') + '</div>';
    } else if (drawerTab === 'settings') {
      var dark = isDarkTheme(state.meta.theme);
      var volPct = Math.round((state.meta.volume || 0) * 100);
      tabContent = '<div class="settings-list">' +
        '<div class="setting-row">' +
          '<div class="setting-info"><div class="setting-label">' + esc(t('set_theme')) + '</div><div class="setting-desc">' + esc(t('set_theme_desc')) + '</div></div>' +
          '<div class="setting-ctrl">' +
            '<button type="button" class="pill-btn ' + (!dark ? 'is-active' : '') + '" data-nav data-nav-default="true" data-action="set-theme" data-theme="alabaster">' + esc(t('set_alabaster')) + '</button>' +
            '<button type="button" class="pill-btn ' + (dark ? 'is-active' : '') + '" data-nav data-action="set-theme" data-theme="graphite">' + esc(t('set_charcoal')) + '</button>' +
          '</div>' +
        '</div>' +

        '<div class="setting-row">' +
          '<div class="setting-info"><div class="setting-label">' + esc(t('set_volume')) + ' · ' + volPct + '%</div><div class="setting-desc">' + esc(t('set_volume_desc')) + '</div></div>' +
          '<div class="setting-ctrl">' +
            '<input type="range" class="volume-slider" min="0" max="100" value="' + volPct + '" data-action="set-volume" aria-label="Volume">' +
            '<button type="button" class="pill-btn" data-nav data-action="test-gong">' + esc(t('set_test_gong')) + '</button>' +
          '</div>' +
        '</div>' +

        '<div class="setting-row">' +
          '<div class="setting-info"><div class="setting-label">' + esc(t('set_pin')) + '</div><div class="setting-desc">' + esc(t('set_pin_desc')) + '</div></div>' +
          '<div class="setting-ctrl">' +
            '<span class="pin-display">' + esc(serverInfo.pinEnabled ? serverInfo.pin : '----') + '</span>' +
            '<button type="button" class="pill-btn ' + (serverInfo.pinEnabled ? 'is-active' : '') + '" data-nav data-action="toggle-pin">' + esc(serverInfo.pinEnabled ? t('set_on') : t('set_off')) + '</button>' +
            '<button type="button" class="pill-btn" data-nav data-action="regen-pin">' + esc(t('set_pin_regen')) + '</button>' +
          '</div>' +
        '</div>' +

        '<div class="setting-row">' +
          '<div class="setting-info"><div class="setting-label">' + esc(t('set_oled')) + '</div><div class="setting-desc">' + esc(t('set_oled_desc')) + '</div></div>' +
          '<div class="setting-ctrl">' +
            '<button type="button" class="pill-btn ' + (state.meta.oledGuard ? 'is-active' : '') + '" data-nav data-action="toggle-oled">' + esc(state.meta.oledGuard ? t('set_on') : t('set_off')) + '</button>' +
          '</div>' +
        '</div>' +

        '<div class="setting-row">' +
          '<div class="setting-info"><div class="setting-label">' + esc(t('set_lang')) + '</div><div class="setting-desc">' + esc(t('set_lang_desc')) + '</div></div>' +
          '<div class="setting-ctrl">' +
            '<button type="button" class="pill-btn ' + (state.meta.lang === 'ru' ? 'is-active' : '') + '" data-nav data-action="set-lang" data-lang="ru">Русский</button>' +
            '<button type="button" class="pill-btn ' + (state.meta.lang === 'en' ? 'is-active' : '') + '" data-nav data-action="set-lang" data-lang="en">English</button>' +
          '</div>' +
        '</div>' +
      '</div>';
    }

    drawerBackdrop.innerHTML =
      '<div class="drawer-panel" role="dialog" aria-modal="true">' +
        '<div class="drawer-head">' +
          '<h2 class="drawer-title">' + esc(t('drawer_title')) + '</h2>' +
          '<button type="button" class="pill-btn" data-nav data-action="close-drawer">' + esc(t('btn_close')) + ' ✕</button>' +
        '</div>' +
        '<div class="drawer-tabs" role="tablist">' +
          '<button type="button" class="tab-btn ' + (drawerTab === 'special' ? 'is-active' : '') + '" data-nav data-action="drawer-tab" data-tab="special">' + esc(t('tab_special')) + '</button>' +
          '<button type="button" class="tab-btn ' + (drawerTab === 'presets' ? 'is-active' : '') + '" data-nav data-action="drawer-tab" data-tab="presets">' + esc(t('tab_presets')) + '</button>' +
          '<button type="button" class="tab-btn ' + (drawerTab === 'settings' ? 'is-active' : '') + '" data-nav data-action="drawer-tab" data-tab="settings">' + esc(t('tab_settings')) + '</button>' +
        '</div>' +
        '<div class="drawer-content">' + tabContent + '</div>' +
      '</div>';
  }

  // ---- Rendering: QR Modal & Pro Modal & Demo Bar ----

  function getRemoteUrl() {
    readNativeRemoteInfo();
    if (serverInfo.lanUrl) return serverInfo.lanUrl;
    if (isStaticRemoteHost() || !serverInfo.online) return '';
    if (isHttpOrigin()) {
      var base = location.origin + location.pathname.replace(/\/[^\/]*$/, '/');
      return base + 'remote.html' + (serverInfo.pinEnabled ? '?pin=' + serverInfo.pin : '');
    }
    return '';
  }

  function buildSpectatorUrl(remoteUrl) {
    if (!remoteUrl) return '';
    try {
      var u = new URL(remoteUrl);
      u.searchParams.delete('pin');
      u.searchParams.set('spectator', '1');
      return u.toString();
    } catch (e) {
      var base = remoteUrl.split('?')[0];
      return base + '?spectator=1';
    }
  }

  function renderQrModal() {
    var remoteUrl = getRemoteUrl();
    var spectatorUrl = buildSpectatorUrl(remoteUrl);
    var activeUrl = qrMode === 'spectator' ? spectatorUrl : remoteUrl;
    var hasServer = Boolean(activeUrl) && !isStaticRemoteHost() && serverInfo.online;
    var svg = hasServer && QR ? QR.renderSVG(activeUrl, { fg: '#262523', bg: '#FAF8F5', size: 176, quiet: 2 }) : '';
    var tabsHtml = '<div class="drawer-tabs" role="tablist" style="margin-bottom:14px;">' +
      '<button type="button" class="tab-btn ' + (qrMode === 'referee' ? 'is-active' : '') + '" data-nav data-action="qr-mode" data-qr-mode="referee">' + esc(t('qr_tab_referee')) + '</button>' +
      '<button type="button" class="tab-btn ' + (qrMode === 'spectator' ? 'is-active' : '') + '" data-nav data-action="qr-mode" data-qr-mode="spectator">' + esc(t('qr_tab_spectator')) + '</button>' +
    '</div>';
    var stageHtml = hasServer
      ? '<div class="qr-stage">' +
          '<div class="qr-box">' + svg + '</div>' +
          '<div class="qr-meta">' +
            (qrMode === 'spectator'
              ? '<div style="font-size:14px;font-weight:600;color:var(--ink-primary);">' + esc(t('qr_spectator_sub')) + '</div>'
              : '<div>' +
                  '<div class="poker-stat-label">' + esc(t('qr_pin_label')) + '</div>' +
                  '<div style="margin-top:6px;">' +
                    (serverInfo.pinEnabled
                      ? '<span class="pin-display">' + esc(serverInfo.pin) + '</span>'
                      : '<span style="color:var(--ink-secondary);font-size:14px;">' + esc(t('qr_pin_disabled')) + '</span>') +
                  '</div>' +
                '</div>') +
            '<div class="qr-url">' + esc(activeUrl) + '</div>' +
            '<div style="font-size:12px;color:var(--ink-secondary);line-height:1.45;">' + esc(t('qr_wifi_tips')) + '</div>' +
          '</div>' +
        '</div>'
      : '<div class="qr-stage" style="display:flex;flex-direction:column;gap:10px;padding:18px;border-radius:14px;background:rgba(128,128,128,0.08);">' +
          '<div style="font-size:18px;font-weight:700;">' + esc(t('qr_standalone_title')) + '</div>' +
          '<div style="font-size:14px;color:var(--ink-secondary);line-height:1.5;">' + esc(t('qr_standalone_desc')) + '</div>' +
        '</div>';
    qrModal.innerHTML =
      '<div class="modal-card" role="dialog" aria-modal="true">' +
        '<div class="modal-head">' +
          '<div>' +
            '<h3 class="modal-title">' + esc(qrMode === 'spectator' ? t('qr_tab_spectator') : t('qr_title')) + '</h3>' +
            '<p class="modal-sub">' + esc(qrMode === 'spectator' ? t('qr_spectator_sub') : t('qr_sub')) + '</p>' +
          '</div>' +
          '<button type="button" class="pill-btn" data-nav data-nav-default="true" data-action="close-qr">' + esc(t('btn_close')) + '</button>' +
        '</div>' +
        tabsHtml +
        stageHtml +
      '</div>';
  }

  function getNativeBillingBridge() {
    if (window.AtelierNativeBilling && (typeof window.AtelierNativeBilling.purchase === 'function' || typeof window.AtelierNativeBilling.restore === 'function')) {
      return window.AtelierNativeBilling;
    }
    if (window.AndroidBilling && (typeof window.AndroidBilling.purchase === 'function' || typeof window.AndroidBilling.restore === 'function')) {
      return window.AndroidBilling;
    }
    return null;
  }

  function renderProModal() {
    var nativeBridge = getNativeBillingBridge();
    var localizedPrices = {};
    if (nativeBridge && typeof nativeBridge.getPrices === 'function') {
      try {
        var rawPrices = nativeBridge.getPrices();
        var parsedPrices = typeof rawPrices === 'string' ? JSON.parse(rawPrices) : rawPrices;
        if (parsedPrices && typeof parsedPrices === 'object') localizedPrices = parsedPrices;
      } catch (e) { /* ignore */ }
    }
    var priceMonth = localizedPrices.monthly || t('pro_price_month');
    var priceYear = localizedPrices.annual || localizedPrices.yearly || t('pro_price_year');
    var priceLife = localizedPrices.lifetime || t('pro_price_life');
    var rows = [
      { key: 'pro_feat_1', free: true, pro: true },
      { key: 'pro_feat_2', free: true, pro: true },
      { key: 'pro_feat_3', free: false, pro: true },
      { key: 'pro_feat_4', free: false, pro: true },
      { key: 'pro_feat_5', free: false, pro: true },
      { key: 'pro_feat_6', free: false, pro: true },
      { key: 'pro_feat_7', free: false, pro: true }
    ];
    var rowsHtml = rows.map(function (r) {
      return '<tr>' +
        '<td>' + esc(t(r.key)) + '</td>' +
        '<td>' + (r.free ? '✓' : '—') + '</td>' +
        '<td style="color:#A9814D;font-weight:700;">' + (r.pro ? '✦ ✓' : '—') + '</td>' +
      '</tr>';
    }).join('');

    var restoreHtml = nativeBridge && typeof nativeBridge.restore === 'function'
      ? '<button type="button" class="pill-btn" style="width:100%;height:42px;margin-top:8px;" data-nav data-action="restore-pro">' +
          esc(state.meta.lang === 'en' ? 'Restore Purchases' : 'Восстановить покупки') +
        '</button>'
      : '';
    var footerNote = nativeBridge
      ? (state.meta.lang === 'en' ? 'Processed securely via device store.' : 'Оплата через магазин устройства.')
      : t('pro_activate_note');

    proModal.innerHTML =
      '<div class="modal-card is-wide" role="dialog" aria-modal="true">' +
        '<div class="modal-head">' +
          '<div>' +
            '<h3 class="modal-title">' + esc(t('pro_modal_title')) + '</h3>' +
            '<p class="modal-sub">' + esc(t('pro_modal_sub')) + '</p>' +
          '</div>' +
          '<button type="button" class="pill-btn" data-nav data-action="close-pro">' + esc(t('btn_close')) + '</button>' +
        '</div>' +
        '<table class="compare-table">' +
          '<thead><tr><th>' + esc(t('pro_compare_feature')) + '</th><th>' + esc(t('pro_compare_free')) + '</th><th>' + esc(t('pro_compare_pro')) + '</th></tr></thead>' +
          '<tbody>' + rowsHtml + '</tbody>' +
        '</table>' +
        '<div class="plans-grid">' +
          '<button type="button" class="plan-card" data-nav data-action="unlock-pro" data-plan="monthly">' +
            '<span class="plan-name">' + esc(t('pro_plan_month')) + '</span>' +
            '<span class="plan-price">' + esc(priceMonth) + '</span>' +
          '</button>' +
          '<button type="button" class="plan-card is-featured" data-nav data-nav-default="true" data-action="unlock-pro" data-plan="annual">' +
            '<span class="plan-name">' + esc(t('pro_plan_year')) + '</span>' +
            '<span class="plan-price">' + esc(priceYear) + '</span>' +
          '</button>' +
          '<button type="button" class="plan-card" data-nav data-action="unlock-pro" data-plan="lifetime">' +
            '<span class="plan-name">' + esc(t('pro_plan_life')) + '</span>' +
            '<span class="plan-price">' + esc(priceLife) + '</span>' +
          '</button>' +
        '</div>' +
        '<button type="button" class="pill-btn is-pro" style="width:100%;height:48px;font-size:15px;" data-nav data-action="unlock-pro" data-plan="trial">' + esc(t('pro_trial_btn')) + '</button>' +
        restoreHtml +
        '<div class="modal-note">' + esc(footerNote) + '</div>' +
      '</div>';
  }

  function renderModalsVisibility() {
    qrModal.classList.toggle('is-open', qrModalOpen);
    qrModal.setAttribute('aria-hidden', qrModalOpen ? 'false' : 'true');
    proModal.classList.toggle('is-open', proModalOpen);
    proModal.setAttribute('aria-hidden', proModalOpen ? 'false' : 'true');
  }

  function renderDemoBar() {
    var active = Boolean(state.meta.demo && state.meta.demo.active);
    demoBar.classList.toggle('is-active', active);
    demoBar.setAttribute('aria-hidden', active ? 'false' : 'true');
    if (active) {
      var secs = Math.ceil(state.meta.demo.secondsLeft || 0);
      demoBar.innerHTML =
        '<div class="demo-bar-text">' +
          '<span>' + esc(t('demo_label')) + '</span>' +
          '<span class="demo-bar-timer tabular">' + esc(t('demo_remaining', { sec: secs })) + '</span>' +
        '</div>' +
        '<button type="button" class="pro-cta" data-nav data-action="open-pro">' + esc(t('demo_unlock_btn')) + '</button>';
    }
  }

  function renderAll() {
    var isHome = activeView === 'home';
    homeScreen.classList.toggle('is-active', isHome);
    sbScreen.classList.toggle('is-active', !isHome);

    if (isHome) renderHome();
    else renderScoreboard();

    renderDrawer();
    renderModalsVisibility();
    renderDemoBar();
  }

  // ---- Event Delegation ----

  document.addEventListener('click', function (e) {
    var el = e.target.closest('[data-action]');
    if (!el) {
      if (e.target === drawerBackdrop) closeDrawer();
      if (e.target === qrModal) closeQrModal();
      if (e.target === proModal) closeProModal();
      return;
    }

    var act = el.getAttribute('data-action');
    if (AudioEng) AudioEng.unlock();

    if (act === 'open-drawer') openDrawer();
    else if (act === 'close-drawer') closeDrawer();
    else if (act === 'drawer-tab') {
      drawerTab = el.getAttribute('data-tab') || 'special';
      renderDrawer();
      setTimeout(function () { Nav.focusFirst(); }, 40);
    }
    else if (act === 'open-qr') openQrModal();
    else if (act === 'close-qr') closeQrModal();
    else if (act === 'qr-mode') {
      qrMode = el.getAttribute('data-qr-mode') === 'spectator' ? 'spectator' : 'referee';
      renderQrModal();
      setTimeout(function () { Nav.focusFirst(); }, 30);
    }
    else if (act === 'open-pro') openProModal();
    else if (act === 'close-pro') closeProModal();
    else if (act === 'restore-pro') {
      var bridge = getNativeBillingBridge();
      if (bridge && typeof bridge.restore === 'function') {
        try { bridge.restore(); } catch (e) { /* ignore */ }
      }
    }
    else if (act === 'go-home') openHome();
    else if (act === 'toggle-theme') {
      var nextTheme = isDarkTheme(state.meta.theme) ? 'alabaster' : 'graphite';
      dispatch({ type: 'SET_THEME', theme: nextTheme });
    }
    else if (act === 'set-theme') {
      dispatch({ type: 'SET_THEME', theme: el.getAttribute('data-theme') || 'alabaster' });
    }
    else if (act === 'set-lang') {
      dispatch({ type: 'SET_LANG', lang: el.getAttribute('data-lang') || 'ru' });
    }
    else if (act === 'toggle-oled') {
      dispatch({ type: 'SET_OLED_GUARD', enabled: !state.meta.oledGuard });
    }
    else if (act === 'test-gong') {
      if (AudioEng) AudioEng.playGong();
    }
    else if (act === 'toggle-pin') {
      serverInfo.pinEnabled = !serverInfo.pinEnabled;
      renderDrawer();
    }
    else if (act === 'regen-pin') {
      serverInfo.pin = String(Math.floor(1000 + Math.random() * 9000));
      try { localStorage.setItem(PIN_STORAGE_KEY, serverInfo.pin); } catch (err) {}
      renderDrawer();
    }
    else if (act === 'quick-preset') {
      var qp = findPreset(el.getAttribute('data-preset'));
      if (qp) launchModeOrPreset({ mode: qp.mode, presetId: qp.id, isPro: qp.isPro });
    }
    else if (act === 'launch') {
      launchModeOrPreset({
        mode: el.getAttribute('data-mode') || 'padel_tennis',
        presetId: el.getAttribute('data-preset') || null,
        isPro: el.getAttribute('data-pro') === '1'
      });
    }
    else if (act === 'unlock-pro') {
      var plan = el.getAttribute('data-plan') || 'trial';
      proModalOpen = false;
      dispatch({ type: 'UNLOCK_PRO', plan: plan });
      setTimeout(function () { Nav.focusFirst(); }, 60);
    }
    else if (act === 'bracket-win') {
      dispatch({
        type: 'BRACKET_ADVANCE_WINNER',
        roundIndex: Number(el.getAttribute('data-r')),
        matchIndex: Number(el.getAttribute('data-m')),
        winnerSlot: el.getAttribute('data-slot')
      });
    }
    else if (act === 'dispatch') {
      var payload = { type: el.getAttribute('data-type') };
      if (el.hasAttribute('data-team')) payload.team = el.getAttribute('data-team');
      if (el.hasAttribute('data-delta')) payload.delta = Number(el.getAttribute('data-delta'));
      if (el.hasAttribute('data-points')) payload.points = Number(el.getAttribute('data-points'));
      if (el.hasAttribute('data-seconds')) payload.seconds = Number(el.getAttribute('data-seconds'));
      if (el.hasAttribute('data-foul')) payload.foul = el.getAttribute('data-foul') === '1';
      if (el.hasAttribute('data-sound')) payload.sound = el.getAttribute('data-sound');
      if (el.hasAttribute('data-size')) payload.size = Number(el.getAttribute('data-size'));
      dispatch(payload);
    }
  });

  document.addEventListener('input', function (e) {
    if (e.target && e.target.getAttribute('data-action') === 'set-volume') {
      var v = Math.max(0, Math.min(1, Number(e.target.value) / 100));
      state.meta.volume = v;
      if (AudioEng) AudioEng.setVolume(v);
      persistState();
    }
  });

  document.addEventListener('change', function (e) {
    if (e.target && e.target.getAttribute('data-action') === 'set-volume') {
      var v = Math.max(0, Math.min(1, Number(e.target.value) / 100));
      dispatch({ type: 'SET_VOLUME', volume: v });
    }
  });

  // ---- Real-Time Sync (BroadcastChannel + HTTP/WS LAN Server) ----

  function initBroadcast() {
    if (typeof BroadcastChannel !== 'function') return;
    try {
      broadcast = new BroadcastChannel(SYNC_CHANNEL_NAME);
      broadcast.onmessage = function (ev) {
        var msg = ev && ev.data;
        if (msg && msg.type === 'state_update' && msg.state) {
          state = Rules.createInitialState(msg.state);
          applyTheme();
          renderAll();
        }
      };
    } catch (e) {}
  }

  function connectLanServer() {
    if (!isHttpOrigin() || isStaticRemoteHost()) return;

    fetch('./api/info', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (info) {
        if (!info) return;
        serverInfo.online = true;
        if (info.remoteUrl) serverInfo.lanUrl = info.remoteUrl;
        if (typeof info.pin === 'string' && info.pin.length >= 4) serverInfo.pin = info.pin;
        if (typeof info.pinRequired === 'boolean') serverInfo.pinEnabled = info.pinRequired;
        if (activeView === 'home') renderHome();
        if (qrModalOpen) renderQrModal();
      })
      .catch(function () {});

    fetch('./api/state', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (data) {
        if (data && data.meta) {
          state = Rules.createInitialState(data);
          applyTheme();
          if (AudioEng) AudioEng.setVolume(state.meta.volume);
          renderAll();
        }
      })
      .catch(function () {});

    function openWs() {
      try {
        var proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
        ws = new WebSocket(proto + '//' + location.host + '/ws');
        ws.onopen = function () {
          serverInfo.online = true;
          if (activeView === 'home') renderHome();
        };
        ws.onmessage = function (ev) {
          try {
            var msg = JSON.parse(ev.data);
            if (msg && (msg.type === 'state' || msg.type === 'state_update') && msg.state) {
              state = Rules.createInitialState(msg.state);
              applyTheme();
              if (AudioEng) AudioEng.setVolume(state.meta.volume);
              if (Array.isArray(msg.effects)) runEffects(msg.effects);
              renderAll();
            }
          } catch (e) {}
        };
        ws.onclose = function () {
          serverInfo.online = false;
          clearTimeout(wsRetryTimer);
          wsRetryTimer = setTimeout(openWs, 4000);
        };
        ws.onerror = function () {
          try { ws.close(); } catch (e) {}
        };
      } catch (e) {}
    }

    openWs();
  }

  // ---- OLED Guard Subtle Micro-Shift ----

  function startOledGuard() {
    setInterval(function () {
      if (!state.meta.oledGuard || !appEl) {
        if (appEl) appEl.style.transform = '';
        return;
      }
      var dx = Math.round((Math.random() - 0.5) * 4);
      var dy = Math.round((Math.random() - 0.5) * 4);
      appEl.style.transform = 'translate(' + dx + 'px, ' + dy + 'px)';
    }, 30000);
  }

  // ---- 100ms Tick Loop ----

  var lastStructuralKey = '';

  function updateClocksInPlace() {
    var mainEl = sbScreen.querySelector('[data-clock-main]');
    if (!mainEl) return false;
    var kind = mainEl.getAttribute('data-clock-main');
    if (kind === 'basketball') {
      mainEl.textContent = formatClockMs(state.basketball.gameClockMs, true);
      var shotEl = sbScreen.querySelector('[data-clock-shot]');
      if (shotEl) {
        shotEl.textContent = formatShotClock(state.basketball.shotClockMs);
        var wrap = sbScreen.querySelector('[data-clock-shot-wrap]');
        if (wrap) wrap.classList.toggle('is-urgent', state.basketball.shotClockMs <= 5000);
      }
      return true;
    }
    if (kind === 'team') {
      mainEl.textContent = formatClockMs(state.team.clockMs, true);
      var penEls = sbScreen.querySelectorAll('[data-penalty-clock]');
      if (penEls.length) {
        var allPens = (state.team.penaltiesA || []).concat(state.team.penaltiesB || []);
        for (var i = 0; i < penEls.length; i++) {
          var pid = penEls[i].getAttribute('data-penalty-clock');
          for (var j = 0; j < allPens.length; j++) {
            var p = allPens[j];
            if ((p.id || ('idx_' + j)) === pid) {
              penEls[i].textContent = (p.player ? '#' + p.player + ' ' : '') + formatClockMs(p.remainingMs, false);
              break;
            }
          }
        }
      }
      return true;
    }
    if (kind === 'hiit') {
      mainEl.textContent = formatClockMs(state.hiit.phaseRemainingMs, true);
      var fill = sbScreen.querySelector('[data-hiit-progress]');
      if (fill) {
        var h = state.hiit;
        var total = h.phase === 'prep' ? h.prepMs : (h.phase === 'rest' ? h.restMs : h.workMs);
        var pct = total > 0 ? Math.max(0, Math.min(100, ((total - h.phaseRemainingMs) / total) * 100)) : 100;
        fill.style.width = pct.toFixed(1) + '%';
      }
      return true;
    }
    if (kind === 'poker') {
      mainEl.textContent = formatClockMs(state.poker.levelRemainingMs, false);
      return true;
    }
    return false;
  }

  function startTickLoop() {
    lastTickAt = Date.now();
    tickTimer = setInterval(function () {
      var now = Date.now();
      var dt = Math.min(500, Math.max(0, now - lastTickAt));
      lastTickAt = now;

      var needsTick =
        (state.meta.demo && state.meta.demo.active) ||
        state.basketball.running ||
        state.team.running ||
        state.hiit.running ||
        state.poker.running;

      if (!needsTick) return;

      var res = Rules.tick(state, dt);
      state = res.state;
      runEffects(res.effects);

      // Update demo bar smoothly without breaking focus
      renderDemoBar();

      // Patch clocks in place so D-pad focus is never lost; only re-render on structural changes
      if (!drawerOpen && !qrModalOpen && !proModalOpen && activeView !== 'home') {
        var structKey = activeView + '|' +
          state.hiit.phase + '|' + state.hiit.round + '|' +
          state.poker.levelIndex + '|' +
          (state.team.penaltiesA ? state.team.penaltiesA.length : 0) + '|' +
          (state.team.penaltiesB ? state.team.penaltiesB.length : 0) + '|' +
          state.basketball.period + '|' + state.team.period;
        if (structKey !== lastStructuralKey) {
          lastStructuralKey = structKey;
          renderScoreboard();
        } else if (!updateClocksInPlace()) {
          var key = structKey + '|' + Math.floor(state.basketball.gameClockMs / 100) + '|' +
            Math.floor(state.team.clockMs / 100) + '|' +
            Math.floor(state.hiit.phaseRemainingMs / 100) + '|' +
            Math.floor(state.poker.levelRemainingMs / 1000);
          if (key !== lastFullRenderKey) {
            lastFullRenderKey = key;
            renderScoreboard();
          }
        }
      }
    }, 100);
  }

  // ---- Boot ----

  function init() {
    applyTheme();
    if (AudioEng) AudioEng.setVolume(state.meta.volume);
    Nav.init({ onBack: handleBack });
    renderAll();
    setTimeout(function () { Nav.focusFirst(); }, 100);

    initBroadcast();
    readNativeRemoteInfo();
    connectLanServer();
    startOledGuard();
    startTickLoop();

    window.addEventListener('atelier:remoteAction', function (ev) {
      var action = ev && ev.detail;
      if (action && action.type) {
        dispatch(action, { fromRemote: true });
      }
    });
    window.addEventListener('atelier:billing', function (ev) {
      var detail = ev && ev.detail;
      if (detail && detail.unlocked) {
        dispatch({ type: 'UNLOCK_PRO', plan: detail.plan || 'lifetime' });
      }
    });

    // Android TV Kotlin bridge helper
    window.AtelierTV = {
      dispatch: dispatch,
      getState: function () { return state; },
      openHome: openHome,
      openDrawer: openDrawer,
      openQr: openQrModal
    };
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
