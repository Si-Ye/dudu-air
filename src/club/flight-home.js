import { openLobby, maybeOpenInvite, startPracticeDuel } from './client/index.js';
import { clubActive } from './client/mode.js';
import { openSettings } from './input-settings.js';
import { clearFlares, labelSoloFlare, soloFlare } from './flares.js';
import { startFreeFlight } from '../ui/controls.js';
import { release } from '../ui/input-reset.js';
import { applyQuality } from '../ui/quality.js';
import { inspecting, modelView } from '../ui/gallery.js';
import { startLockPractice } from '../ui/lock-practice.js';
import { exitRunway, startRunway } from '../ui/runway-training.js';
import { activeMelee } from './air-melee-mode.js';

export function bindFlightHome() {
  const by = id => document.getElementById(id);
  by('clubLobby').onclick = () => {
    if (inspecting) modelView(false);
    exitRunway();
    openLobby();
  };
  by('clubOptions').onclick = openSettings;
  by('soloFlare').onclick = () => { if (!clubActive()) soloFlare(); };
  labelSoloFlare();
  document.addEventListener('dudu-bindings-change', labelSoloFlare);
  document.addEventListener('solo-relaunch', clearFlares);
  return {
    release, applyQuality, settings: openSettings, active: () => clubActive() || activeMelee(), autoInvite: maybeOpenInvite,
    beforeHome() {
      if (inspecting) modelView(false);
      by('toolsMenu').open = false;
      release();
    },
    route(name) {
      exitRunway();
      if (name === 'solo') startFreeFlight();
      if (name === 'course') by('challengeMenu').click();
      if (name === 'multi') openLobby();
      if (name === 'closet') by('model').click();
    },
    lesson(kind, id, teamSize) {
      exitRunway();
      if (kind === 'duel') startPracticeDuel(id, teamSize);
      else if (kind === 'runway') startRunway(id);
      else startLockPractice(id);
    },
    async prepareMelee() {
      const { startMelee } = await import('./air-melee.js');
      return () => { exitRunway(); startMelee(); };
    },
  };
}
