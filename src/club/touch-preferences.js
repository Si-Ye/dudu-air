export const touchKeys = {
  joystick: '摇杆', boost: '加速', gunFire: '机枪', missileFire: '导弹',
  stuntToggle: '特技', soloFlare: '干扰弹', bail: '跳伞', lock: '锁定', nextTarget: '下一目标',
  runwayBrake: '减速 / 刹车',
};
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
export function normalizeTouchLayouts(value) {
  const result = { portrait:{}, landscape:{} };
  for (const [orientation, records] of Object.entries(result)) {
    for (const key of Object.keys(touchKeys)) {
      const source = value?.[orientation]?.[key];
      if (!source) continue;
      const record = {};
      for (const [name, min, max] of [['x',0,1],['y',0,1],['scale',.7,1.6],['opacity',.25,1]]) {
        if (Number.isFinite(source[name])) record[name] = clamp(source[name], min, max);
      }
      if (Object.keys(record).length) records[key] = record;
    }
  }
  return result;
}

// Centres are stored as fractions of the safe rectangle. Drawing and hit testing use the same diameter.
export function layoutGeometry(key, record = {}, frame) {
  const { width, height, left, right, top, bottom, controls = 'combat' } = frame;
  const w = width - left - right, h = height - top - bottom;
  const short = Math.min(w, h);
  const landscape = w > h;
  const stick = clamp(short * (landscape ? .27 : .26), 88, 108);
  const fire = clamp(short * .17, 58, 70), small = clamp(short * .114, 44, 49);
  const edge = landscape ? clamp(short * .039, 10, 17) : clamp(w * .033, 9, 15);
  const foot = landscape ? clamp(h * .045, 12, 20) : clamp(h * .026, 14, 24);
  const gap = 7;
  const outer = w - edge - fire / 2, middle = w - edge - fire - gap - small / 2;
  const inner = middle - small - gap;
  const primaryRow = h - foot - fire / 2;
  const upperRow = h - foot - fire - gap - small / 2;
  const lockOnly = controls === 'lock';
  const original = {
    joystick: [stick, edge + stick / 2, h - foot - stick / 2],
    stuntToggle: [small, edge + small / 2, h - foot - stick - gap - small / 2],
    bail: [44, edge + small + gap + 22, h - foot - stick - gap - small / 2],
    gunFire: [fire, outer, primaryRow], boost: [small, middle, primaryRow],
    soloFlare: [small, inner, primaryRow], missileFire: [small, outer, upperRow],
    lock: [small, lockOnly ? outer : middle, lockOnly ? primaryRow : upperRow],
    nextTarget: [small, lockOnly ? middle : inner, lockOnly ? primaryRow : upperRow],
    runwayBrake: controls === 'combat' ? [small, outer, upperRow - small - gap] : [small, middle, upperRow],
  }[key];
  const [size, x, y] = original;
  const diameter = Math.min(w,h,Math.max(44,size*(record.scale ?? 1)));
  const half = diameter/2;
  return {
    x: left+clamp(record.x == null ? x : record.x*w, half,w-half),
    y: top+clamp(record.y == null ? y : record.y*h, half,h-half),
    diameter, opacity:record.opacity ?? 1,
  };
}
