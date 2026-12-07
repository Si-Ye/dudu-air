import { randomInt } from 'node:crypto';
import { Match as MatchEngine } from '../src/club/shared/match.js';

export { rules, MAX_ROUND_ROSTER } from '../src/club/shared/match.js';

export class Match extends MatchEngine {
  constructor(settings, members, now, emit, random = () => randomInt(1_000_000) / 1_000_000) {
    super(settings, members, now, emit, random);
  }
}
