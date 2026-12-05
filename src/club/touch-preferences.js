export const touchKeys = {
  joystick: '摇杆', boost: '加速', gunFire: '机枪', missileFire: '导弹',
  stuntToggle: '特技', soloFlare: '干扰弹', bail: '跳伞', lock: '联机锁定',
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
  const { width, height, left, right, top, bottom } = frame;
  const w = width - left - right, h = height - top - bottom;
  const short = Math.min(w, h);
  const stick = clamp(short * .28, 96, 124), fire = clamp(short * .195, 68, 84);
  const small = clamp(short * .13, 46, 56);
  const edge = clamp(w * .035, 9, 32), foot = clamp(short * .045, 12, 22);
  const gap = clamp(w * .022, 6, 14);
  const gunX = w - edge - fire, innerX = gunX - gap - small;
  const utilityRow = foot + stick + gap;
  const original = {
    joystick:[stick, edge, foot], stuntToggle:[small, edge, utilityRow],
    soloFlare:[small, edge+small+gap, utilityRow],
    bail: w < 310 ? [44,edge+2*(small+gap),utilityRow] : [44,edge+stick+gap,foot],
    gunFire:[fire,gunX,foot+4], boost:[small,innerX,foot],
    missileFire:[small,w-edge-small,foot+fire+gap+4], lock:[small,innerX,foot+small+gap+4],
  }[key];
  const [size, x, up] = original;
  const diameter = Math.min(w,h,Math.max(44,size*(record.scale ?? 1)));
  const half = diameter/2;
  return {
    x: left+clamp(record.x == null ? x+size/2 : record.x*w, half,w-half),
    y: top+clamp(record.y == null ? h-up-size/2 : record.y*h, half,h-half),
    diameter, opacity:record.opacity ?? 1,
  };
}
