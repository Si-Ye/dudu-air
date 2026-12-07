import { basis } from './math.js';
import { staticCoverContact } from './cover.js';
import { displacement, groundContact } from './world.js';
import { CLUB_WEAPONS } from './weapons.js';

export const AIR_LOCK_RANGE = 67;
export const AIR_LOCK_DOT = 0.83;
const graceDot = 0.76;
const graceMs = 200;
const captureMs = CLUB_WEAPONS.lockTime;

export function airTargetObstruction(observer, target) {
  if (staticCoverContact(observer, target)) return 'cover';
  return groundContact(observer, target) === null ? null : 'terrain';
}

function aimAt(observer, front, target) {
  const { x, y, z } = displacement(observer, target);
  const range = Math.hypot(x, y, z);
  if (range < 0.01 || range > AIR_LOCK_RANGE) return null;
  return { target, range, dot: (front.dx * x + front.dy * y + front.dz * z) / range };
}

const higherRank = (a, b) => b.dot - a.dot || a.range - b.range || a.target.id.localeCompare(b.target.id);

function choose(observer, front, targets, fromId, next) {
  const ranked = [];
  for (const target of targets) {
    if (!target.alive) continue;
    const aim = aimAt(observer, front, target);
    if (aim?.dot >= AIR_LOCK_DOT) ranked.push(aim);
  }
  ranked.sort(higherRank);
  if (!next) return ranked.find(({ target }) => !airTargetObstruction(observer, target))?.target;
  const visible = ranked.filter(({ target }) => !airTargetObstruction(observer, target));
  const current = visible.findIndex(({ target }) => target.id === fromId);
  return visible[(current + 1) % visible.length]?.target;
}

export class AirTargetLock {
  constructor() { this.clear(); }

  clear(reason = null) {
    this.id = this.lifeId = null;
    this.phase = 'idle';
    this.elapsed = this.outside = 0;
    this.preferred = false;
    this.reason = reason;
  }

  get engaged() { return this.phase === 'acquiring' || this.phase === 'locked' || this.phase === 'lost'; }
  get usable() { return this.phase === 'locked'; }
  get progress() { return this.elapsed / captureMs; }

  view() {
    return { id: this.id, lifeId: this.lifeId, phase: this.phase, progress: this.progress, reason: this.reason };
  }

  update(observer, targets, { active, next = false, ms }) {
    const front = basis(observer.q);
    const current = targets.find(target => target.id === this.id && target.alive && target.lifeId === this.lifeId);
    const held = this.engaged;
    this.reason = null;
    if (this.id !== null && !current && (held || this.preferred) && !next) {
      this.clear('life');
      return;
    }
    if (next) {
      const picked = choose(observer, front, targets, current?.id, true);
      if (picked && picked !== current) {
        this.clear();
        this.preferred = true;
        this.track(picked, active, ms);
        return;
      }
    }
    if (current && ((active && held) || this.preferred)) {
      const aim = aimAt(observer, front, current);
      const obstruction = aim?.dot >= graceDot && airTargetObstruction(observer, current);
      if (obstruction) {
        this.clear(obstruction);
        return;
      }
      if (aim?.dot >= AIR_LOCK_DOT) {
        this.track(current, active, ms);
        return;
      }
      if (active && held && aim?.dot >= graceDot && this.outside + ms <= graceMs + 1e-6) {
        this.outside += ms;
        this.phase = 'lost';
        return;
      }
      this.clear('aim');
      return;
    }
    const picked = choose(observer, front, targets, null, false);
    if (picked) this.track(picked, active, ms);
    else this.clear();
  }

  track(target, active, ms) {
    if (target.id !== this.id || target.lifeId !== this.lifeId || !active) this.elapsed = 0;
    this.id = target.id;
    this.lifeId = target.lifeId;
    this.outside = 0;
    if (active) this.elapsed = Math.min(captureMs, this.elapsed + ms);
    this.phase = active ? this.elapsed >= captureMs ? 'locked' : 'acquiring' : 'candidate';
  }
}
