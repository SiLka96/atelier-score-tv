(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    var api = factory();
    root.AtelierPresets = api;
    root.TEAM_COLORS = api.TEAM_COLORS;
    root.ATELIER_PRESETS = api.ATELIER_PRESETS;
    root.POKER_DEFAULT_BLINDS = api.POKER_DEFAULT_BLINDS;
  }
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this), function () {
  'use strict';

  var TEAM_COLORS = {
    terracotta: {
      key: 'terracotta',
      nameRu: 'Терракота',
      nameEn: 'Terracotta Clay',
      hex: '#C86D51',
      soft: 'rgba(200, 109, 81, 0.16)'
    },
    slate: {
      key: 'slate',
      nameRu: 'Сланец',
      nameEn: 'Slate Mist Blue',
      hex: '#5B7C99',
      soft: 'rgba(91, 124, 153, 0.16)'
    },
    sage: {
      key: 'sage',
      nameRu: 'Шалфей',
      nameEn: 'Sage Olive',
      hex: '#6E8B74',
      soft: 'rgba(110, 139, 116, 0.16)'
    },
    sand: {
      key: 'sand',
      nameRu: 'Песок',
      nameEn: 'Warm Sand',
      hex: '#C5A880',
      soft: 'rgba(197, 168, 128, 0.20)'
    },
    lavender: {
      key: 'lavender',
      nameRu: 'Лаванда',
      nameEn: 'Lavender',
      hex: '#8A7CA8',
      soft: 'rgba(138, 124, 168, 0.16)'
    },
    matcha: {
      key: 'matcha',
      nameRu: 'Матча',
      nameEn: 'Matcha',
      hex: '#7E9C6B',
      soft: 'rgba(126, 156, 107, 0.16)'
    }
  };

  // 12 realistic tournament blind levels including antes and breaks.
  // First 3 entries are playable levels available in Free tier.
  var POKER_DEFAULT_BLINDS = [
    {
      level: 1,
      smallBlind: 25,
      bigBlind: 50,
      ante: 0,
      durationSec: 900,
      isBreak: false,
      labelRu: 'Уровень 1',
      labelEn: 'Level 1'
    },
    {
      level: 2,
      smallBlind: 50,
      bigBlind: 100,
      ante: 0,
      durationSec: 900,
      isBreak: false,
      labelRu: 'Уровень 2',
      labelEn: 'Level 2'
    },
    {
      level: 3,
      smallBlind: 100,
      bigBlind: 200,
      ante: 0,
      durationSec: 900,
      isBreak: false,
      labelRu: 'Уровень 3',
      labelEn: 'Level 3'
    },
    {
      level: 0,
      smallBlind: 0,
      bigBlind: 0,
      ante: 0,
      durationSec: 600,
      isBreak: true,
      labelRu: 'Перерыв',
      labelEn: 'Break'
    },
    {
      level: 4,
      smallBlind: 100,
      bigBlind: 200,
      ante: 200,
      durationSec: 900,
      isBreak: false,
      labelRu: 'Уровень 4',
      labelEn: 'Level 4'
    },
    {
      level: 5,
      smallBlind: 200,
      bigBlind: 400,
      ante: 400,
      durationSec: 900,
      isBreak: false,
      labelRu: 'Уровень 5',
      labelEn: 'Level 5'
    },
    {
      level: 6,
      smallBlind: 300,
      bigBlind: 600,
      ante: 600,
      durationSec: 900,
      isBreak: false,
      labelRu: 'Уровень 6',
      labelEn: 'Level 6'
    },
    {
      level: 7,
      smallBlind: 400,
      bigBlind: 800,
      ante: 800,
      durationSec: 900,
      isBreak: false,
      labelRu: 'Уровень 7',
      labelEn: 'Level 7'
    },
    {
      level: 0,
      smallBlind: 0,
      bigBlind: 0,
      ante: 0,
      durationSec: 600,
      isBreak: true,
      labelRu: 'Чип-рейс 25',
      labelEn: 'Color-Up Break'
    },
    {
      level: 8,
      smallBlind: 500,
      bigBlind: 1000,
      ante: 1000,
      durationSec: 900,
      isBreak: false,
      labelRu: 'Уровень 8',
      labelEn: 'Level 8'
    },
    {
      level: 9,
      smallBlind: 1000,
      bigBlind: 2000,
      ante: 2000,
      durationSec: 900,
      isBreak: false,
      labelRu: 'Уровень 9',
      labelEn: 'Level 9'
    },
    {
      level: 10,
      smallBlind: 1500,
      bigBlind: 3000,
      ante: 3000,
      durationSec: 900,
      isBreak: false,
      labelRu: 'Уровень 10',
      labelEn: 'Level 10'
    }
  ];

  // Exactly 20 curated regulations
  var ATELIER_PRESETS = [
    // --- PADEL (3) ---
    {
      id: 'padel_golden_1set',
      mode: 'padel_tennis',
      category: 'padel',
      isPro: false,
      titleRu: 'Падел · Золотое очко',
      titleEn: 'Padel · Golden Point',
      subtitleRu: '1 сет до 6 геймов, решающее очко при 40:40, тай-брейк до 7',
      subtitleEn: '1 set to 6 games, golden point at deuce, tie-break to 7',
      badge: 'FREE',
      config: {
        sport: 'padel',
        setsToWin: 1,
        gamesToWinSet: 6,
        goldenPoint: true,
        tiebreakTarget: 7,
        superTiebreak: false,
        superTiebreakTarget: 10,
        finalSetSuperTb: false
      }
    },
    {
      id: 'padel_fip_bo3',
      mode: 'padel_tennis',
      category: 'padel',
      isPro: true,
      titleRu: 'Падел · FIP Best of 3',
      titleEn: 'Padel · FIP Best of 3',
      subtitleRu: 'До 2 побед в сетах, золотое очко, тай-брейк до 7 при 6:6',
      subtitleEn: 'Best of 3 sets, golden point, tie-break to 7 at 6–6',
      badge: 'PRO',
      config: {
        sport: 'padel',
        setsToWin: 2,
        gamesToWinSet: 6,
        goldenPoint: true,
        tiebreakTarget: 7,
        superTiebreak: false,
        superTiebreakTarget: 10,
        finalSetSuperTb: false
      }
    },
    {
      id: 'padel_super_tb',
      mode: 'padel_tennis',
      category: 'padel',
      isPro: true,
      titleRu: 'Падел · Супер тай-брейк',
      titleEn: 'Padel · Super Tie-Break',
      subtitleRu: 'Быстрый матч: супер тай-брейк до 10 очков (разница 2)',
      subtitleEn: 'Quick match: super tie-break to 10 points (win by 2)',
      badge: 'PRO',
      config: {
        sport: 'padel',
        setsToWin: 1,
        gamesToWinSet: 6,
        goldenPoint: true,
        tiebreakTarget: 10,
        superTiebreak: true,
        superTiebreakTarget: 10,
        finalSetSuperTb: false
      }
    },

    // --- TENNIS (3) ---
    {
      id: 'tennis_classic_1set',
      mode: 'padel_tennis',
      category: 'tennis',
      isPro: false,
      titleRu: 'Теннис · Классика 1 сет',
      titleEn: 'Tennis · Classic 1 Set',
      subtitleRu: '1 сет до 6 геймов, Больше/Меньше, тай-брейк до 7',
      subtitleEn: '1 set to 6 games, advantage scoring, tie-break to 7',
      badge: 'FREE',
      config: {
        sport: 'tennis',
        setsToWin: 1,
        gamesToWinSet: 6,
        goldenPoint: false,
        tiebreakTarget: 7,
        superTiebreak: false,
        superTiebreakTarget: 10,
        finalSetSuperTb: false
      }
    },
    {
      id: 'tennis_grand_slam_bo3',
      mode: 'padel_tennis',
      category: 'tennis',
      isPro: true,
      titleRu: 'Теннис · Турнирный Bo3',
      titleEn: 'Tennis · Tournament Bo3',
      subtitleRu: 'До 2 побед в сетах, преимущество AD, тай-брейк до 7',
      subtitleEn: 'Best of 3 sets, advantage scoring, tie-break to 7',
      badge: 'PRO',
      config: {
        sport: 'tennis',
        setsToWin: 2,
        gamesToWinSet: 6,
        goldenPoint: false,
        tiebreakTarget: 7,
        superTiebreak: false,
        superTiebreakTarget: 10,
        finalSetSuperTb: false
      }
    },
    {
      id: 'tennis_fast4',
      mode: 'padel_tennis',
      category: 'tennis',
      isPro: true,
      titleRu: 'Теннис · Fast4',
      titleEn: 'Tennis · Fast4',
      subtitleRu: 'До 2 сетов до 4 геймов, решающее очко, тай-брейк при 3:3',
      subtitleEn: 'Best of 3 sets to 4 games, sudden death deuce, TB at 3–3',
      badge: 'PRO',
      config: {
        sport: 'tennis',
        setsToWin: 2,
        gamesToWinSet: 4,
        goldenPoint: true,
        tiebreakTarget: 5,
        superTiebreak: false,
        superTiebreakTarget: 10,
        finalSetSuperTb: false
      }
    },

    // --- TEAM MATCH (4) ---
    {
      id: 'futsal_2x20',
      mode: 'team_match',
      category: 'team_match',
      isPro: false,
      titleRu: 'Футзал · 2×20 мин',
      titleEn: 'Futsal · 2×20 min',
      subtitleRu: 'Два тайма по 20 минут, учёт фолов команды',
      subtitleEn: 'Two 20-minute halves with team foul counter',
      badge: 'FREE',
      config: {
        sport: 'futsal',
        periodDurationMs: 20 * 60 * 1000,
        maxPeriods: 2,
        rallyMode: false,
        targetSetPoints: 0,
        decidingSetPoints: 0,
        setsToWin: 0
      }
    },
    {
      id: 'volleyball_rally_25',
      mode: 'team_match',
      category: 'team_match',
      isPro: false,
      titleRu: 'Волейбол · До 25 (Bo5)',
      titleEn: 'Volleyball · Rally 25 (Bo5)',
      subtitleRu: 'Партии до 25 (тай-брейк до 15), разница 2 очка',
      subtitleEn: 'Sets to 25 (deciding set to 15), win by 2 points',
      badge: 'FREE',
      config: {
        sport: 'volleyball',
        periodDurationMs: 0,
        maxPeriods: 5,
        rallyMode: true,
        targetSetPoints: 25,
        decidingSetPoints: 15,
        setsToWin: 3
      }
    },
    {
      id: 'table_tennis_11',
      mode: 'team_match',
      category: 'team_match',
      isPro: false,
      titleRu: 'Настольный теннис · До 11',
      titleEn: 'Table Tennis · To 11',
      subtitleRu: 'До 3 побед в партиях, смена подачи каждые 2 очка',
      subtitleEn: 'Best of 5 games to 11, serve rotates every 2 points',
      badge: 'FREE',
      config: {
        sport: 'table_tennis',
        periodDurationMs: 0,
        maxPeriods: 5,
        rallyMode: true,
        targetSetPoints: 11,
        decidingSetPoints: 11,
        setsToWin: 3
      }
    },
    {
      id: 'handball_2x30',
      mode: 'team_match',
      category: 'team_match',
      isPro: true,
      titleRu: 'Гандбол · 2×30 мин',
      titleEn: 'Handball · 2×30 min',
      subtitleRu: 'Два тайма по 30 минут, учёт голов и нарушений',
      subtitleEn: 'Two 30-minute halves with goals and fouls',
      badge: 'PRO',
      config: {
        sport: 'handball',
        periodDurationMs: 30 * 60 * 1000,
        maxPeriods: 2,
        rallyMode: false,
        targetSetPoints: 0,
        decidingSetPoints: 0,
        setsToWin: 0
      }
    },
    {
      id: 'hockey_3x20',
      mode: 'team_match',
      category: 'team_match',
      isPro: true,
      titleRu: 'Хоккей · 3×20 мин',
      titleEn: 'Ice Hockey · 3×20 min',
      subtitleRu: 'Три периода по 20 минут, удаления по 2 минуты',
      subtitleEn: 'Three 20-minute periods with 2-minute minor penalties',
      badge: 'PRO',
      config: {
        sport: 'hockey',
        periodDurationMs: 20 * 60 * 1000,
        maxPeriods: 3,
        rallyMode: false,
        targetSetPoints: 0,
        decidingSetPoints: 0,
        setsToWin: 0,
        minorPenaltyMs: 2 * 60 * 1000
      }
    },

    // --- BASKETBALL (3) ---
    {
      id: 'basketball_fiba_10m',
      mode: 'basketball',
      category: 'basketball',
      isPro: true,
      titleRu: 'Баскетбол · FIBA 4×10',
      titleEn: 'Basketball · FIBA 4×10',
      subtitleRu: '4 четверти по 10 мин, атака 24 / 14 с, бонус 5 фолов',
      subtitleEn: '4×10 min quarters, 24/14s shot clock, 5-foul bonus',
      badge: 'PRO',
      config: {
        maxPeriods: 4,
        periodDurationMs: 10 * 60 * 1000,
        shotClockMax: 24,
        offensiveReboundShotClock: 14,
        bonusThreshold: 5,
        maxTimeouts: 2
      }
    },
    {
      id: 'basketball_nba_12m',
      mode: 'basketball',
      category: 'basketball',
      isPro: true,
      titleRu: 'Баскетбол · NBA 4×12',
      titleEn: 'Basketball · NBA 4×12',
      subtitleRu: '4 четверти по 12 мин, атака 24 / 14 с, бонус 5 фолов',
      subtitleEn: '4×12 min quarters, 24/14s shot clock, 5-foul bonus',
      badge: 'PRO',
      config: {
        maxPeriods: 4,
        periodDurationMs: 12 * 60 * 1000,
        shotClockMax: 24,
        offensiveReboundShotClock: 14,
        bonusThreshold: 5,
        maxTimeouts: 4
      }
    },
    {
      id: 'basketball_3x3_12s',
      mode: 'basketball',
      category: 'basketball',
      isPro: true,
      titleRu: 'Стритбол 3×3 · 10 мин',
      titleEn: 'Basketball 3×3 · 10 min',
      subtitleRu: '1 период 10 минут, атака 12 секунд, бонус 7 фолов',
      subtitleEn: 'Single 10-minute period, 12s shot clock, 7-foul bonus',
      badge: 'PRO',
      config: {
        maxPeriods: 1,
        periodDurationMs: 10 * 60 * 1000,
        shotClockMax: 12,
        offensiveReboundShotClock: 12,
        bonusThreshold: 7,
        maxTimeouts: 1
      }
    },

    // --- BILLIARDS (2) ---
    {
      id: 'billiards_pool_race5',
      mode: 'billiards',
      category: 'billiards',
      isPro: false,
      titleRu: 'Пул · До 5 побед',
      titleEn: 'Pool · Race to 5',
      subtitleRu: 'Свободный счёт фреймов до 5 побед с переходом хода',
      subtitleEn: 'Classic race to 5 racks with active turn indicator',
      badge: 'FREE',
      config: {
        variant: 'pool',
        framesToWin: 5,
        redsRemaining: 0
      }
    },
    {
      id: 'snooker_classic_15',
      mode: 'billiards',
      category: 'billiards',
      isPro: true,
      titleRu: 'Снукер · 15 красных',
      titleEn: 'Snooker · 15 Reds',
      subtitleRu: 'Учёт серии, высшего брейка, фолов (мин. 4) и остатка шаров',
      subtitleEn: 'Break counter, high break, fouls (min 4), reds remaining',
      badge: 'PRO',
      config: {
        variant: 'snooker',
        framesToWin: 3,
        redsRemaining: 15
      }
    },

    // --- ROUNDS & HIIT (4) ---
    {
      id: 'hiit_tabata_8x20',
      mode: 'rounds_hiit',
      category: 'rounds_hiit',
      isPro: false,
      titleRu: 'Табата · 8×20 / 10 с',
      titleEn: 'Tabata · 8×20 / 10 s',
      subtitleRu: '8 раундов: 20 с работа, 10 с отдых, подготовка 10 с',
      subtitleEn: '8 rounds: 20s work, 10s rest, 10s countdown prep',
      badge: 'FREE',
      config: {
        variant: 'tabata',
        totalRounds: 8,
        prepMs: 10000,
        workMs: 20000,
        restMs: 10000
      }
    },
    {
      id: 'boxing_12x3m',
      mode: 'rounds_hiit',
      category: 'rounds_hiit',
      isPro: false,
      titleRu: 'Бокс · 12×3 мин',
      titleEn: 'Boxing · 12×3 min',
      subtitleRu: '12 раундов по 3 минуты, 1 минута отдых, гонг и предупреждение',
      subtitleEn: '12×3 min rounds, 1 min rest, gong & 10s warning',
      badge: 'FREE',
      config: {
        variant: 'boxing',
        totalRounds: 12,
        prepMs: 10000,
        workMs: 180000,
        restMs: 60000
      }
    },
    {
      id: 'mma_5x5m',
      mode: 'rounds_hiit',
      category: 'rounds_hiit',
      isPro: true,
      titleRu: 'MMA · 5×5 мин',
      titleEn: 'MMA · 5×5 min',
      subtitleRu: 'Чемпионский формат: 5 раундов по 5 минут, 1 мин отдых',
      subtitleEn: 'Championship format: 5×5 min rounds, 1 min rest',
      badge: 'PRO',
      config: {
        variant: 'mma',
        totalRounds: 5,
        prepMs: 10000,
        workMs: 300000,
        restMs: 60000
      }
    },
    {
      id: 'emom_10x1m',
      mode: 'rounds_hiit',
      category: 'rounds_hiit',
      isPro: false,
      titleRu: 'EMOM · 10×1 мин',
      titleEn: 'EMOM · 10×1 min',
      subtitleRu: 'Каждую минуту старт нового раунда, 10 минут подряд',
      subtitleEn: 'Every minute on the minute, 10 consecutive rounds',
      badge: 'FREE',
      config: {
        variant: 'emom',
        totalRounds: 10,
        prepMs: 10000,
        workMs: 60000,
        restMs: 0
      }
    },

    // --- POKER (1) ---
    {
      id: 'poker_home_deepstack',
      mode: 'poker',
      category: 'poker',
      isPro: true,
      titleRu: 'Покер · Home Deepstack',
      titleEn: 'Poker · Home Deepstack',
      subtitleRu: '12 уровней блайндов (первые 3 бесплатно), анте и призовой фонд',
      subtitleEn: '12 blind levels (first 3 free), antes & prize pool payouts',
      badge: 'PRO',
      config: {
        tournamentName: 'Atelier Home Deepstack',
        startingStack: 10000,
        buyInAmount: 50,
        rebuyAmount: 50,
        addonAmount: 50,
        totalEntries: 9,
        activePlayers: 9,
        payoutMode: 'top3'
      }
    }
  ];

  return {
    TEAM_COLORS: TEAM_COLORS,
    POKER_DEFAULT_BLINDS: POKER_DEFAULT_BLINDS,
    ATELIER_PRESETS: ATELIER_PRESETS
  };
});
