const qualityNames = ['流畅', '均衡', '精细'];
const qualityRatios = [0.8, 1.15, 1.65];

class QualityPolicy {
  constructor(mobile = false) {
    this.level = mobile ? 1 : 2;
    this.mode = 'auto';
    this.target = null;
    this.reset();
  }

  reset() { this.samples = []; this.duration = 0; this.good = 0; this.bad = 0; this.cooldown = 0; }
  select(mode, target = this.target) {
    if (!['auto', '0', '1', '2'].includes(mode)) mode = 'auto';
    this.mode = mode;
    if (mode !== 'auto') this.level = Number(mode);
    this.setTarget(target);
  }
  setTarget(fps) {
    this.target = [30, 60, 120].includes(fps) ? fps : null;
    this.reset();
  }
  sample(ms) {
    if (this.mode !== 'auto') return false;
    if (!Number.isFinite(ms) || ms <= 0 || ms > 250) { this.reset(); return false; }
    this.cooldown = Math.max(0, this.cooldown - ms);
    this.samples.push(ms); this.duration += ms;
    if (this.duration < 2000) return false;
    const sorted = this.samples.sort((a,b) => a-b);
    const p95 = sorted[Math.ceil(sorted.length * .95) - 1];
    const budget = this.target ? 1000 / this.target : null;
    this.samples = []; this.duration = 0;
    this.bad = p95 > (budget ? budget * 1.35 : 26) ? this.bad + 1 : 0;
    this.good = p95 < (budget ? budget * 1.10 : 18) ? this.good + 1 : 0;
    let next = this.level;
    if (!this.cooldown && this.bad >= 2 && this.level > 0) next--;
    else if (!this.cooldown && this.good >= 10 && this.level < 2) next++;
    if (next === this.level) return false;
    this.level = next;
    this.bad = this.good = 0;
    this.cooldown = 8000;
    return true;
  }
}
export { QualityPolicy, qualityNames, qualityRatios };
