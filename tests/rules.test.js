'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const Presets = require('../js/presets.js');
const Rules = require('../js/rules-engine.js');

describe('Presets & Palette Tokens', () => {
  it('ATELIER_PRESETS contains EXACTLY 21 valid regulations with unique IDs and bilingual titles', () => {
    const list = Presets.ATELIER_PRESETS;
    assert.ok(Array.isArray(list), 'ATELIER_PRESETS must be an array');
    assert.equal(list.length, 21, 'Expected 21 regulations');

    const validModes = new Set([
      'padel_tennis',
      'team_match',
      'basketball',
      'billiards',
      'rounds_hiit',
      'poker'
    ]);

    const ids = new Set();
    for (const p of list) {
      assert.equal(typeof p.id, 'string');
      assert.ok(p.id.length > 0, 'Preset id must be non-empty');
      assert.ok(!ids.has(p.id), `Duplicate preset id: ${p.id}`);
      ids.add(p.id);

      assert.ok(validModes.has(p.mode), `Invalid mode "${p.mode}" on preset ${p.id}`);
      assert.equal(typeof p.isPro, 'boolean', `isPro must be boolean on ${p.id}`);
      assert.equal(p.badge, p.isPro ? 'PRO' : 'FREE', `Badge mismatch on ${p.id}`);

      assert.equal(typeof p.titleRu, 'string');
      assert.ok(p.titleRu.trim().length > 0, `Missing titleRu on ${p.id}`);
      assert.equal(typeof p.titleEn, 'string');
      assert.ok(p.titleEn.trim().length > 0, `Missing titleEn on ${p.id}`);
      assert.equal(typeof p.subtitleRu, 'string');
      assert.equal(typeof p.subtitleEn, 'string');
      assert.ok(p.config && typeof p.config === 'object', `Missing config object on ${p.id}`);
    }
  });

  it('TEAM_COLORS includes all 6 Atelier pastel tokens', () => {
    const required = ['terracotta', 'slate', 'sage', 'sand', 'lavender', 'matcha'];
    const keys = Object.keys(Presets.TEAM_COLORS);
    assert.equal(keys.length, 6, 'Expected exactly 6 team color tokens');

    for (const key of required) {
      const token = Presets.TEAM_COLORS[key];
      assert.ok(token, `Missing TEAM_COLORS.${key}`);
      assert.equal(token.key, key);
      assert.match(token.hex, /^#[0-9A-Fa-f]{6}$/);
      assert.ok(token.nameRu && token.nameEn);
      assert.ok(token.soft && token.soft.startsWith('rgba('));
    }
  });
});

describe('Padel Golden Point vs Tennis Advantage', () => {
  it('Padel Golden Point awards game immediately on 40:40', () => {
    let state = Rules.applyPreset(Rules.createInitialState(), 'padel_golden_1set');
    assert.equal(state.padel.goldenPoint, true);

    // Reach 40:40 (pointIndex 3:3)
    for (let i = 0; i < 3; i++) {
      state = Rules.applyAction(state, { type: 'SCORE_POINT', team: 'A' }).state;
      state = Rules.applyAction(state, { type: 'SCORE_POINT', team: 'B' }).state;
    }
    assert.equal(state.padel.pointIndexA, 3);
    assert.equal(state.padel.pointIndexB, 3);
    assert.equal(state.padel.advTeam, null);

    // Next point for A wins the game immediately
    state = Rules.applyAction(state, { type: 'SCORE_POINT', team: 'A' }).state;
    assert.equal(state.padel.gamesA, 1);
    assert.equal(state.padel.gamesB, 0);
    assert.equal(state.padel.pointIndexA, 0);
    assert.equal(state.padel.pointIndexB, 0);
    assert.equal(state.padel.advTeam, null);
  });

  it('Tennis Advantage uses AD and requires winning point from AD', () => {
    let state = Rules.applyPreset(Rules.createInitialState(), 'tennis_classic_1set');
    assert.equal(state.padel.goldenPoint, false);

    // Reach 40:40
    for (let i = 0; i < 3; i++) {
      state = Rules.applyAction(state, { type: 'SCORE_POINT', team: 'A' }).state;
      state = Rules.applyAction(state, { type: 'SCORE_POINT', team: 'B' }).state;
    }
    assert.equal(state.padel.advTeam, null);

    // A wins point -> AD A
    state = Rules.applyAction(state, { type: 'SCORE_POINT', team: 'A' }).state;
    assert.equal(state.padel.advTeam, 'A');
    assert.equal(state.padel.gamesA, 0);

    // B wins point -> back to deuce
    state = Rules.applyAction(state, { type: 'SCORE_POINT', team: 'B' }).state;
    assert.equal(state.padel.advTeam, null);
    assert.equal(state.padel.gamesA, 0);
    assert.equal(state.padel.gamesB, 0);

    // B wins 2 consecutive points -> wins game
    state = Rules.applyAction(state, { type: 'SCORE_POINT', team: 'B' }).state;
    assert.equal(state.padel.advTeam, 'B');
    state = Rules.applyAction(state, { type: 'SCORE_POINT', team: 'B' }).state;
    assert.equal(state.padel.gamesB, 1);
    assert.equal(state.padel.advTeam, null);
  });
});

describe('Tie-break & Super Tie-break', () => {
  it('6:6 enters tie-break to 7 (win by 2) with odd-point server rotation', () => {
    let state = Rules.applyPreset(Rules.createInitialState(), 'padel_golden_1set');
    state.padel.gamesA = 6;
    state.padel.gamesB = 5;
    state.padel.pointIndexA = 0;
    state.padel.pointIndexB = 3;
    state.padel.server = 'A';

    // B wins game to make it 6:6 -> triggers tie-break
    state = Rules.applyAction(state, { type: 'SCORE_POINT', team: 'B' }).state;
    assert.equal(state.padel.gamesA, 6);
    assert.equal(state.padel.gamesB, 6);
    assert.equal(state.padel.isTiebreak, true);
    const initialTbServer = state.padel.server;

    // 1st point played (total = 1, odd) -> server rotates
    state = Rules.applyAction(state, { type: 'SCORE_POINT', team: 'A' }).state;
    assert.equal(state.padel.pointIndexA, 1);
    assert.notEqual(state.padel.server, initialTbServer);
    const afterFirstServer = state.padel.server;

    // 2nd point played (total = 2, even) -> server stays
    state = Rules.applyAction(state, { type: 'SCORE_POINT', team: 'B' }).state;
    assert.equal(state.padel.server, afterFirstServer);

    // 3rd point played (total = 3, odd) -> server rotates back
    state = Rules.applyAction(state, { type: 'SCORE_POINT', team: 'A' }).state;
    assert.equal(state.padel.server, initialTbServer);

    // Push to 6:6 in tie-break (must win by 2)
    state.padel.pointIndexA = 6;
    state.padel.pointIndexB = 6;
    state = Rules.applyAction(state, { type: 'SCORE_POINT', team: 'A' }).state;
    assert.equal(state.padel.setsWonA, 0, '7:6 must not end tie-break');
    assert.equal(state.padel.isTiebreak, true);

    // 8:6 wins the tie-break & set & match (1-set preset)
    state = Rules.applyAction(state, { type: 'SCORE_POINT', team: 'A' }).state;
    assert.equal(state.padel.setsWonA, 1);
    assert.equal(state.padel.matchWinner, 'A');
  });

  it('Super Tie-break plays to 10 (win by 2)', () => {
    let state = Rules.applyPreset(Rules.createInitialState(), 'padel_super_tb');
    assert.equal(state.padel.isTiebreak, true);
    assert.equal(state.padel.tiebreakTarget, 10);

    state.padel.pointIndexA = 9;
    state.padel.pointIndexB = 9;

    // 10:9 does not win
    state = Rules.applyAction(state, { type: 'SCORE_POINT', team: 'A' }).state;
    assert.equal(state.padel.matchWinner, null);

    // 11:9 wins
    state = Rules.applyAction(state, { type: 'SCORE_POINT', team: 'A' }).state;
    assert.equal(state.padel.matchWinner, 'A');
    assert.equal(state.padel.setsWonA, 1);
  });
});

describe('Undo Stack (immutable & capped at 40)', () => {
  it('restores prior state immutably and caps undoStack at 40 entries', () => {
    const initial = Rules.applyPreset(Rules.createInitialState(), 'padel_golden_1set');
    let state = initial;

    // Apply 45 scoring actions
    for (let i = 0; i < 45; i++) {
      const next = Rules.applyAction(state, { type: 'BBALL_ADD_POINTS', team: 'A', points: 1 }).state;
      assert.notEqual(next, state, 'State updates must be immutable');
      state = next;
    }

    assert.equal(initial.basketball.scoreA, 0, 'Original initial state must remain unmutated');
    assert.equal(state.basketball.scoreA, 45);
    assert.equal(state.undoStack.length, 40, 'undoStack must be capped at 40');

    // Undo one step -> 44
    state = Rules.applyAction(state, { type: 'UNDO' }).state;
    assert.equal(state.basketball.scoreA, 44);
    assert.equal(state.undoStack.length, 39);
  });
});

describe('Basketball Mode', () => {
  it('handles +1/+2/+3, 24s/14s resets, shot clock clamp, siren at 0, fouls & bonus threshold', () => {
    let state = Rules.applyPreset(Rules.createInitialState(), 'basketball_fiba_10m');
    assert.equal(state.basketball.shotClockMax, 24);
    assert.equal(state.basketball.bonusThreshold, 5);

    state = Rules.applyAction(state, { type: 'BBALL_ADD_POINTS', team: 'A', points: 1 }).state;
    state = Rules.applyAction(state, { type: 'BBALL_ADD_POINTS', team: 'A', points: 2 }).state;
    state = Rules.applyAction(state, { type: 'BBALL_ADD_POINTS', team: 'B', points: 3 }).state;
    assert.equal(state.basketball.scoreA, 3);
    assert.equal(state.basketball.scoreB, 3);

    // 24s and 14s shot clock resets
    state = Rules.applyAction(state, { type: 'BBALL_RESET_SHOT_CLOCK', seconds: 14 }).state;
    assert.equal(state.basketball.shotClockMs, 14000);
    state = Rules.applyAction(state, { type: 'BBALL_RESET_SHOT_CLOCK', seconds: 24 }).state;
    assert.equal(state.basketball.shotClockMs, 24000);

    // Clamp shot clock to remaining game clock when game clock < 14s
    state.basketball.gameClockMs = 9500;
    state = Rules.applyAction(state, { type: 'BBALL_RESET_SHOT_CLOCK', seconds: 14 }).state;
    assert.equal(state.basketball.shotClockMs, 9500);

    // Running clock hits 0 -> siren effect and stop
    state.basketball.running = true;
    const tickRes = Rules.tick(state, 10000);
    state = tickRes.state;
    assert.equal(state.basketball.gameClockMs, 0);
    assert.equal(state.basketball.shotClockMs, 0);
    assert.equal(state.basketball.running, false);
    assert.ok(
      tickRes.effects.some((e) => e.type === 'sound' && e.sound === 'siren'),
      'Expected siren effect at 0'
    );

    // Team fouls & bonus threshold
    for (let i = 0; i < 5; i++) {
      state = Rules.applyAction(state, { type: 'BBALL_ADD_FOUL', team: 'A', delta: 1 }).state;
    }
    assert.equal(state.basketball.foulsA, 5);
    assert.ok(state.basketball.foulsA >= state.basketball.bonusThreshold);
  });
});

describe('Team Match Mode (Volleyball & Table Tennis)', () => {
  it('Volleyball completes sets to 25 (win by 2) and deciding 5th set to 15', () => {
    let state = Rules.applyPreset(Rules.createInitialState(), 'volleyball_rally_25');
    state.team.scoreA = 24;
    state.team.scoreB = 24;

    // 25:24 does not finish set
    state = Rules.applyAction(state, { type: 'TEAM_ADD_SCORE', team: 'A', delta: 1 }).state;
    assert.equal(state.team.setsA, 0);
    assert.equal(state.team.scoreA, 25);

    // 26:24 wins set 1
    state = Rules.applyAction(state, { type: 'TEAM_ADD_SCORE', team: 'A', delta: 1 }).state;
    assert.equal(state.team.setsA, 1);
    assert.equal(state.team.scoreA, 0);
    assert.equal(state.team.scoreB, 0);
    assert.deepEqual(state.team.setHistory[0], { a: 26, b: 24 });

    // Simulate deciding 5th set (2:2 sets) -> target 15
    state.team.setsA = 2;
    state.team.setsB = 2;
    state.team.scoreA = 14;
    state.team.scoreB = 12;
    const res = Rules.applyAction(state, { type: 'TEAM_ADD_SCORE', team: 'A', delta: 1 });
    state = res.state;
    assert.equal(state.team.setsA, 3);
    assert.equal(state.team.matchWinner, 'A');
    assert.ok(res.effects.some((e) => e.type === 'match_finished' && e.winner === 'A'));
  });

  it('Table Tennis rotates serve every 2 points and every 1 point at deuce (10:10)', () => {
    let state = Rules.applyPreset(Rules.createInitialState(), 'table_tennis_11');
    assert.equal(state.team.server, 'A');

    state = Rules.applyAction(state, { type: 'TEAM_ADD_SCORE', team: 'A', delta: 1 }).state;
    assert.equal(state.team.server, 'A', 'Serve stays A after 1 point');

    state = Rules.applyAction(state, { type: 'TEAM_ADD_SCORE', team: 'B', delta: 1 }).state;
    assert.equal(state.team.server, 'B', 'Serve rotates to B after 2 points');

    // At 10:10 deuce -> every 1 point rotates serve
    state.team.scoreA = 10;
    state.team.scoreB = 10;
    state.team.server = 'A';
    state.team.serveCount = 0;

    state = Rules.applyAction(state, { type: 'TEAM_ADD_SCORE', team: 'A', delta: 1 }).state;
    assert.equal(state.team.server, 'B', 'Serve must rotate after 1 point at deuce');
    assert.equal(state.team.setsA, 0, '11:10 must not finish set');

    state = Rules.applyAction(state, { type: 'TEAM_ADD_SCORE', team: 'A', delta: 1 }).state;
    assert.equal(state.team.setsA, 1, '12:10 wins set');
  });
});

describe('Billiards / Snooker', () => {
  it('tracks current break, highest break, reds remaining, and foul awards min 4 pts + switches turn', () => {
    let state = Rules.applyPreset(Rules.createInitialState(), 'snooker_classic_15');
    assert.equal(state.billiards.activePlayer, 'A');
    assert.equal(state.billiards.redsRemaining, 15);

    // Pot red (+1) then black (+7)
    state = Rules.applyAction(state, { type: 'BILLIARDS_SNOOKER_BALL', points: 1, foul: false }).state;
    assert.equal(state.billiards.scoreA, 1);
    assert.equal(state.billiards.currentBreak, 1);
    assert.equal(state.billiards.redsRemaining, 14);

    state = Rules.applyAction(state, { type: 'BILLIARDS_SNOOKER_BALL', points: 7, foul: false }).state;
    assert.equal(state.billiards.scoreA, 8);
    assert.equal(state.billiards.currentBreak, 8);
    assert.equal(state.billiards.highestBreakA, 8);

    // Foul with value 2 -> opponent B gets minimum 4 points, break resets, turn switches to B
    state = Rules.applyAction(state, { type: 'BILLIARDS_SNOOKER_BALL', points: 2, foul: true }).state;
    assert.equal(state.billiards.scoreB, 4);
    assert.equal(state.billiards.currentBreak, 0);
    assert.equal(state.billiards.highestBreakA, 8);
    assert.equal(state.billiards.activePlayer, 'B');
  });
});

describe('Rounds / HIIT Timer Transitions', () => {
  it('transitions prep -> work -> rest emitting pip, whistle (work >= 30s), gong, final_pip', () => {
    let state = Rules.applyPreset(Rules.createInitialState(), 'hiit_tabata_8x20');
    state = Rules.applyAction(state, {
      type: 'HIIT_CONFIGURE',
      totalRounds: 1,
      prepMs: 5000,
      workMs: 30000,
      restMs: 0
    }).state;

    // Start -> prep
    state = Rules.applyAction(state, { type: 'HIIT_TOGGLE' }).state;
    assert.equal(state.hiit.phase, 'prep');
    assert.equal(state.hiit.running, true);

    // Prep crosses 3s, 2s, 1s -> pip
    let res = Rules.tick(state, 2100); // 2900ms left
    state = res.state;
    assert.ok(res.effects.some((e) => e.type === 'sound' && e.sound === 'pip'));

    res = Rules.tick(state, 1000); // 1900ms left
    state = res.state;
    assert.ok(res.effects.some((e) => e.type === 'sound' && e.sound === 'pip'));

    res = Rules.tick(state, 1000); // 900ms left
    state = res.state;
    assert.ok(res.effects.some((e) => e.type === 'sound' && e.sound === 'pip'));

    // Prep ends -> work + gong
    res = Rules.tick(state, 900);
    state = res.state;
    assert.equal(state.hiit.phase, 'work');
    assert.ok(res.effects.some((e) => e.type === 'sound' && e.sound === 'gong'));

    // Work >= 30s crosses 10s -> whistle
    res = Rules.tick(state, 20500); // 9500ms left
    state = res.state;
    assert.ok(res.effects.some((e) => e.type === 'sound' && e.sound === 'whistle'));

    // Work finishes on last round (restMs = 0) -> completed + final_pip
    res = Rules.tick(state, 9500);
    state = res.state;
    assert.equal(state.hiit.phase, 'completed');
    assert.equal(state.hiit.completed, true);
    assert.equal(state.hiit.running, false);
    assert.ok(res.effects.some((e) => e.type === 'sound' && e.sound === 'final_pip'));
  });
});

describe('Poker Director PRO', () => {
  it('progresses blind levels with bell and enforces Free 3-level gate (pro_gate at idx >= 3)', () => {
    let state = Rules.applyPreset(Rules.createInitialState(), 'poker_home_deepstack');
    assert.equal(state.meta.isProUnlocked, false);
    assert.equal(state.poker.levelIndex, 0);

    // Level 0 -> 1 -> 2 allowed in Free
    let res = Rules.applyAction(state, { type: 'POKER_NEXT_LEVEL' });
    state = res.state;
    assert.equal(state.poker.levelIndex, 1);
    assert.ok(res.effects.some((e) => e.type === 'sound' && e.sound === 'bell'));

    res = Rules.applyAction(state, { type: 'POKER_NEXT_LEVEL' });
    state = res.state;
    assert.equal(state.poker.levelIndex, 2);

    // Level 2 -> 3 blocked with pro_gate in Free
    res = Rules.applyAction(state, { type: 'POKER_NEXT_LEVEL' });
    state = res.state;
    assert.equal(state.poker.levelIndex, 2);
    assert.ok(res.effects.some((e) => e.type === 'pro_gate' && e.feature === 'poker_full_schedule'));

    // Unlock PRO -> level 3 allowed
    state = Rules.applyAction(state, { type: 'UNLOCK_PRO', plan: 'lifetime' }).state;
    res = Rules.applyAction(state, { type: 'POKER_NEXT_LEVEL' });
    state = res.state;
    assert.equal(state.poker.levelIndex, 3);
    assert.ok(res.effects.some((e) => e.type === 'sound' && e.sound === 'bell'));
  });

  it('computes exact payout sums for top2, top3, top4 including odd prize pool $101', () => {
    const base = {
      totalEntries: 1,
      activePlayers: 1,
      buyInAmount: 101,
      rebuys: 0,
      addons: 0,
      startingStack: 10000
    };

    const top2 = Rules.computePokerStats({ ...base, payoutMode: 'top2' });
    assert.equal(top2.prizePool, 101);
    assert.equal(top2.payouts.length, 2);
    assert.equal(top2.payouts.reduce((s, p) => s + p.amount, 0), 101);
    assert.deepEqual(top2.payouts.map((p) => p.percent), [65, 35]);

    const top3 = Rules.computePokerStats({ ...base, payoutMode: 'top3' });
    assert.equal(top3.prizePool, 101);
    assert.equal(top3.payouts.length, 3);
    assert.equal(top3.payouts.reduce((s, p) => s + p.amount, 0), 101);
    assert.deepEqual(top3.payouts.map((p) => p.percent), [50, 30, 20]);

    const top4 = Rules.computePokerStats({ ...base, payoutMode: 'top4' });
    assert.equal(top4.prizePool, 101);
    assert.equal(top4.payouts.length, 4);
    assert.equal(top4.payouts.reduce((s, p) => s + p.amount, 0), 101);
    assert.deepEqual(top4.payouts.map((p) => p.percent), [45, 27, 18, 10]);
  });
});

describe('Play-off Bracket (4, 8, 16)', () => {
  it('builds brackets of size 4, 8, 16, advances winners, and tracks champion', () => {
    const b4 = Rules.buildBracket(4, ['A', 'B', 'C', 'D']);
    assert.equal(b4.size, 4);
    assert.equal(b4.rounds.length, 2);
    assert.equal(b4.rounds[0].length, 2);
    assert.equal(b4.rounds[1].length, 1);

    const b8 = Rules.buildBracket(8, []);
    assert.equal(b8.size, 8);
    assert.equal(b8.rounds.length, 3);
    assert.equal(b8.rounds[0].length, 4);

    const b16 = Rules.buildBracket(16, []);
    assert.equal(b16.size, 16);
    assert.equal(b16.rounds.length, 4);
    assert.equal(b16.rounds[0].length, 8);

    // Advance winners in a 4-player bracket through the engine
    let state = Rules.createInitialState();
    state = Rules.applyAction(state, {
      type: 'BRACKET_INIT',
      size: 4,
      participants: ['Alice', 'Bob', 'Carol', 'Dave']
    }).state;

    state = Rules.applyAction(state, {
      type: 'BRACKET_REPORT_SCORE',
      roundIndex: 0,
      matchIndex: 0,
      score1: 6,
      score2: 2
    }).state;
    assert.equal(state.bracket.rounds[1][0].p1, 'Alice');

    state = Rules.applyAction(state, {
      type: 'BRACKET_ADVANCE_WINNER',
      roundIndex: 0,
      matchIndex: 1,
      winnerSlot: 'p2'
    }).state;
    assert.equal(state.bracket.rounds[1][0].p2, 'Dave');

    state = Rules.applyAction(state, {
      type: 'BRACKET_REPORT_SCORE',
      roundIndex: 1,
      matchIndex: 0,
      score1: 3,
      score2: 6
    }).state;
    assert.equal(state.bracket.champion, 'Dave');
  });
});

describe('15-Second Live PRO Demo & Input Sanitization', () => {
  it('counts down 15s PRO demo in tick() and emits demo_expired', () => {
    let state = Rules.createInitialState();
    state = Rules.applyAction(state, {
      type: 'START_PRO_DEMO',
      seconds: 15,
      targetMode: 'poker',
      presetId: 'poker_home_deepstack'
    }).state;

    assert.equal(state.meta.demo.active, true);
    assert.equal(state.meta.demo.secondsLeft, 15);

    let res = Rules.tick(state, 10000);
    state = res.state;
    assert.equal(state.meta.demo.active, true);
    assert.equal(state.meta.demo.secondsLeft, 5);
    assert.equal(res.effects.some((e) => e.type === 'demo_expired'), false);

    res = Rules.tick(state, 5000);
    state = res.state;
    assert.equal(state.meta.demo.active, false);
    assert.equal(state.meta.demo.secondsLeft, 0);
    assert.ok(res.effects.some((e) => e.type === 'demo_expired'));
  });

  it('rejects javascript: and non-image data URLs for logoDataUrl while allowing valid PNG data URL', () => {
    let state = Rules.createInitialState();

    state = Rules.applyAction(state, {
      type: 'SET_TEAM_META',
      side: 'A',
      logoDataUrl: 'javascript:alert(1)'
    }).state;
    assert.equal(state.teams.A.logoDataUrl, null);

    state = Rules.applyAction(state, {
      type: 'SET_TEAM_META',
      side: 'A',
      logoDataUrl: 'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg=='
    }).state;
    assert.equal(state.teams.A.logoDataUrl, null);

    const validPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    state = Rules.applyAction(state, {
      type: 'SET_TEAM_META',
      side: 'A',
      logoDataUrl: validPng
    }).state;
    assert.equal(state.teams.A.logoDataUrl, validPng);
  });
});

describe('Wave 4 Extended Rules: Penalties, Tie-break Rollback, Set History, Overtime & CSV', () => {
  it('TEAM_ADD_PENALTY ticks down in tick() and clears on opponent goal', () => {
    let state = Rules.applyPreset(Rules.createInitialState(), 'team_football_90m');
    state = Rules.applyAction(state, { type: 'TEAM_ADD_PENALTY', team: 'A', player: '#7', durationMs: 120000 }).state;
    assert.equal(state.team.penaltiesA.length, 1);
    assert.equal(state.team.penaltiesA[0].remainingMs, 120000);

    // Start clock and tick 10s
    state.team.running = true;
    state = Rules.tick(state, 10000).state;
    assert.equal(state.team.penaltiesA.length, 1);
    assert.equal(state.team.penaltiesA[0].remainingMs, 110000);

    // Opponent goal clears oldest penalty on team A
    state = Rules.applyAction(state, { type: 'TEAM_ADD_SCORE', team: 'B', delta: 1 }).state;
    assert.equal(state.team.penaltiesA.length, 0);
  });

  it('DECREMENT_POINT rolls back totalPointsPlayed and server on tie-break', () => {
    let state = Rules.applyPreset(Rules.createInitialState(), 'padel_super_tb');
    assert.equal(state.padel.isTiebreak, true);
    const initialServer = state.padel.server;

    state = Rules.applyAction(state, { type: 'SCORE_POINT', team: 'A' }).state;
    assert.equal(state.padel.pointIndexA, 1);
    assert.equal(state.padel.totalPointsPlayed, 1);
    assert.notEqual(state.padel.server, initialServer);

    state = Rules.applyAction(state, { type: 'DECREMENT_POINT', team: 'A' }).state;
    assert.equal(state.padel.pointIndexA, 0);
    assert.equal(state.padel.totalPointsPlayed, 0);
    assert.equal(state.padel.server, initialServer);
  });

  it('TEAM_WIN_SET records setHistory in scoreSummary', () => {
    let state = Rules.applyPreset(Rules.createInitialState(), 'volleyball_rally_25');
    state.team.scoreA = 25;
    state.team.scoreB = 22;
    state = Rules.applyAction(state, { type: 'TEAM_WIN_SET', team: 'A' }).state;
    assert.ok(Array.isArray(state.team.setHistory) && state.team.setHistory.length === 1);
    assert.deepEqual(state.team.setHistory[0], { a: 25, b: 22 });

    // Finish match to populate history entry with scoreSummary
    state.team.setsA = 2;
    state.team.setsB = 0;
    state.team.scoreA = 25;
    state.team.scoreB = 18;
    state = Rules.applyAction(state, { type: 'TEAM_WIN_SET', team: 'A' }).state;
    assert.ok(Array.isArray(state.meta.history) && state.meta.history.length > 0, 'Expected finished match in state.meta.history');
    const summary = state.meta.history[0].scoreSummary;
    assert.ok(typeof summary === 'string' && summary.includes('25-22'), `Expected setHistory in scoreSummary, got: ${summary}`);
  });

  it('BBALL_NEXT_PERIOD preserves team fouls in overtime (period > 4)', () => {
    let state = Rules.applyPreset(Rules.createInitialState(), 'basketball_fiba_10m');
    state.basketball.period = 4;
    state.basketball.foulsA = 4;
    state.basketball.foulsB = 3;
    state = Rules.applyAction(state, { type: 'BBALL_NEXT_PERIOD' }).state;
    assert.equal(state.basketball.period, 5);
    assert.equal(state.basketball.foulsA, 4, 'OT must preserve foulsA from Q4');
    assert.equal(state.basketball.foulsB, 3, 'OT must preserve foulsB from Q4');
  });

  it('exportMatchCsv(state) returns valid CSV string with headers and match row', () => {
    let state = Rules.applyPreset(Rules.createInitialState(), 'padel_golden_1set');
    state = Rules.applyAction(state, { type: 'SCORE_POINT', team: 'A' }).state;
    const csv = Rules.exportMatchCsv(state);
    assert.equal(typeof csv, 'string');
    assert.ok(csv.length > 20, 'CSV output must be non-empty');
    assert.ok(csv.includes(','), 'CSV output must contain comma separators');
  });

  it('hockey_3x20 preset configures 3x20 min periods and accepts 2-minute minor penalty', () => {
    let state = Rules.applyPreset(Rules.createInitialState(), 'hockey_3x20');
    assert.equal(state.meta.mode, 'team_match');
    assert.equal(state.team.sport, 'hockey');
    assert.equal(state.team.periodDurationMs, 20 * 60 * 1000);
    assert.equal(state.team.maxPeriods, 3);
    state = Rules.applyAction(state, {
      type: 'TEAM_ADD_PENALTY',
      team: 'A',
      durationMs: 2 * 60 * 1000,
      player: '97',
      kind: 'minor'
    }).state;
    assert.equal(state.team.penaltiesA.length, 1);
    assert.equal(state.team.penaltiesA[0].remainingMs, 120000);
  });

  it('SAVE_CUSTOM_PRESET, APPLY_PRESET, and DELETE_CUSTOM_PRESET manage custom presets', () => {
    let state = Rules.createInitialState();
    state = Rules.applyAction(state, {
      type: 'SAVE_CUSTOM_PRESET',
      id: 'qa_custom_1',
      titleRu: 'QA План',
      titleEn: 'QA Custom',
      mode: 'padel_tennis',
      config: { goldenPoint: true, setsToWin: 2 }
    }).state;
    assert.ok(Array.isArray(state.meta.customPresets) && state.meta.customPresets.length === 1);
    assert.equal(state.meta.customPresets[0].id, 'qa_custom_1');

    state = Rules.applyAction(state, {
      type: 'APPLY_PRESET',
      presetId: 'qa_custom_1'
    }).state;
    assert.equal(state.meta.activePresetId, 'qa_custom_1');
    assert.equal(state.meta.mode, 'padel_tennis');

    state = Rules.applyAction(state, {
      type: 'DELETE_CUSTOM_PRESET',
      id: 'qa_custom_1'
    }).state;
    assert.equal(state.meta.customPresets.length, 0);
  });

  it('SET_SPONSOR_BANNER and TOGGLE_SPONSOR_BANNER update sponsor banner state', () => {
    let state = Rules.createInitialState();
    state = Rules.applyAction(state, {
      type: 'SET_SPONSOR_BANNER',
      active: false,
      title: 'Atelier Partner',
      subtitle: 'Autumn Open',
      badge: 'SPONSOR'
    }).state;
    assert.equal(state.meta.sponsorBanner.active, false);
    assert.equal(state.meta.sponsorBanner.title, 'Atelier Partner');
    assert.equal(state.meta.sponsorBanner.subtitle, 'Autumn Open');
    assert.equal(state.meta.sponsorBanner.badge, 'SPONSOR');

    state = Rules.applyAction(state, { type: 'TOGGLE_SPONSOR_BANNER' }).state;
    assert.equal(state.meta.sponsorBanner.active, true);
    state = Rules.applyAction(state, { type: 'TOGGLE_SPONSOR_BANNER' }).state;
    assert.equal(state.meta.sponsorBanner.active, false);
  });

  it('exportMatchHtml(state) escapes <script>alert(1)</script> in team name (XSS safety)', () => {
    const state = Rules.createInitialState();
    state.teams.A.name = '<script>alert(1)</script>';
    const html = Rules.exportMatchHtml(state);
    assert.equal(typeof html, 'string');
    assert.equal(html.includes('<script>alert(1)</script>'), false, 'Raw script tag must be escaped in exportMatchHtml');
    assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), 'Expected escaped script payload in exportMatchHtml');
  });
});
