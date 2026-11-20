// PLACEHOLDER weights, written by hand in plan 22 T1, not trained. The real app refuses them (usableModel). Replaced by `npm run coach:train` in T14.
// Typed unknown so that only loadWinModel reads it.
export const WIN_WEIGHTS: unknown = {
  v: 1,
  placeholder: true,
  meta: { patch: null, platform: null, tier: null, games: 0, trainedAt: null },
  knots: [0, 600, 1200, 1800, 2400],
  features: ["side", "gold", "kills", "levels", "turrets", "inhibs", "dragons", "soul", "barons",
    "baronBuff", "elderBuff", "heralds", "grubs", "atakhan", "front", "carry", "mixed"],
  // Every row: placeholder, replaced by T14. Columns are the knots: 0:00, 10:00, 20:00, 30:00, 40:00.
  weights: {
    side: [0.04, 0.04, 0.04, 0.04, 0.04],
    gold: [0.40, 0.35, 0.25, 0.18, 0.14],
    kills: [0.05, 0.04, 0.03, 0.02, 0.02],
    levels: [0.05, 0.05, 0.04, 0.03, 0.03],
    turrets: [0.15, 0.15, 0.12, 0.10, 0.10],
    inhibs: [0, 0.30, 0.40, 0.50, 0.60],
    dragons: [0.10, 0.10, 0.12, 0.12, 0.12],
    soul: [0, 0, 0.50, 0.60, 0.70],
    barons: [0, 0, 0.10, 0.10, 0.10],
    baronBuff: [0, 0, 0.60, 0.70, 0.80],
    elderBuff: [0, 0, 0, 0.90, 1.00],
    heralds: [0.10, 0.10, 0.05, 0, 0],
    grubs: [0.05, 0.05, 0.03, 0, 0],
    atakhan: [0, 0, 0.20, 0.20, 0.20],
    front: [0, 0, 0, 0, 0],
    carry: [0, 0, 0, 0, 0],
    mixed: [0, 0, 0, 0, 0],
  },
  calibration: null,
};
