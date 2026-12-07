import { duelLevels } from './shared/practice-presets.js';

export function duelLevelButtons(current) {
  return Object.entries(duelLevels).map(([id, level]) => `
    <button type="button" data-action="duel-level" data-duel-level="${id}"${id === current ? ' aria-current="true"' : ''}>
      <span class="duelLevelMeter" aria-hidden="true"><i></i><i></i><i></i></span>
      <span><strong>${level.label}</strong><small>${level.description}</small></span>
    </button>`).join('');
}
