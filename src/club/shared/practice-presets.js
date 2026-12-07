export const DEFAULT_DUEL_LEVEL = 'standard';
export const PRACTICE_LIVERIES = Object.freeze({ red: 'classic', blue: 'seabreeze' });
export const duelLevels = Object.freeze({
  beginner: Object.freeze({
    label: '入门',
    description: '回转较慢，交叉后有更多时间瞄准。教练机只用机枪进攻。',
    breakawayMs: 3600, bankLimit: .64, rudderLimit: .42, leadWeight: .55, boostRange: Infinity,
    gunRange: 43, gunAngle: .13, gunBurstMs: 380, gunPhaseMs: 750, missileRange: 0, flareRange: 12,
  }),
  standard: Object.freeze({
    label: '标准',
    description: '交叉后回转追击，在合适时机用机枪或跟踪导弹。',
    breakawayMs: 2450, bankLimit: .82, rudderLimit: .58, leadWeight: 1, boostRange: 70,
    gunRange: 45, gunAngle: .075, gunBurstMs: 880, gunPhaseMs: 0, missileRange: 57, flareRange: 17,
  }),
  ace: Object.freeze({
    label: '王牌',
    description: '回转更快，主动加速追近，也会从更远处开火。',
    breakawayMs: 1350, bankLimit: .98, rudderLimit: .74, leadWeight: 1.32, boostRange: 52,
    gunRange: 56, gunAngle: .095, gunBurstMs: 1080, gunPhaseMs: 0, missileRange: 72, flareRange: 25,
  }),
});

export const practiceFormats = Object.freeze({
  1: { title: '单人 1 对 1 练习赛', killTarget: 3, duration: 0 },
  2: { title: '人机 2 对 2 练习赛', killTarget: 5, duration: 180 },
  5: { title: '人机 5 对 5 练习赛', killTarget: 10, duration: 300 },
});
