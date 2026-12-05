import { openLobby, maybeOpenInvite } from './client/index.js';
import { openSettings } from './input-settings.js';
import { soloFlare, resetSoloFlare, showSoloCharge } from './flares.js';
import { clubActive } from './client/mode.js';
import { getPilotProfile, getPilotStorageStatus, subscribePilotProfile, updatePilotProfile } from './personal/profile.js';
import { pilotStorageMessage } from './personal/naming.js';
import { startFreeFlight } from '../ui/controls.js';
import { release } from '../ui/input-reset.js';
import { applyQuality } from '../ui/quality.js';
import { inspecting, modelView } from '../ui/gallery.js';
import './home.css';

export function bindClubHome() {
  const by = id => document.getElementById(id);
  const entry = by('clubEntry');
  const tools = by('toolsMenu');
  const home = by('clubHome');
  const pendingAction = home.dataset.pendingAction;
  home.dispatchEvent(new Event('home-bound'));
  delete home.dataset.pendingAction;
  // The static menu starts non-modal. Adopt that same node into the top layer.
  home.removeAttribute('open');
  const about = document.createElement('dialog');
  about.id = 'clubAbout';
  about.setAttribute('aria-labelledby', 'aboutTitle');
  about.innerHTML = `<article class="aboutContent">
    <form method="dialog"><button aria-label="关闭项目信息" autofocus>×</button></form>
    <h2 id="aboutTitle">关于 Dudu Air</h2>
    <p class="aboutName">肥嘟嘟飞行俱乐部</p>
    <p>一款以肥嘟嘟为飞行员的 3D 网页飞行游戏。单文件版可以离线自由飞行、挑战穿环和试穿涂装。</p>
    <dl class="aboutDetails">
      <div><dt>项目制作</dt><dd>Si-Ye</dd></div>
      <div><dt>图形引擎</dt><dd>Three.js · WebGL</dd></div>
      <div><dt>当前版本</dt><dd>V14</dd></div>
    </dl>
    <div class="aboutLinks">
      <a href="https://github.com/Si-Ye" target="_blank" rel="noopener noreferrer">GitHub · Si-Ye</a>
      <a href="https://github.com/Si-Ye/dudu-air" target="_blank" rel="noopener noreferrer">项目仓库</a>
    </div>
  </article>`;
  document.body.append(about);
  const info = home.querySelector('.homeInfo');
  let aboutReturn = info;
  function showAbout(target) {
    aboutReturn = target;
    tools.open = false;
    release();
    about.showModal();
  }
  info.onclick = () => showAbout(info);
  by('flightAbout').onclick = () => showAbout(tools.querySelector('summary'));
  about.addEventListener('close', () => aboutReturn.focus({preventScroll:true}));
  about.addEventListener('click', event => { if (event.target === about) about.close(); });
  const renderScene = profile => { home.dataset.scene = profile.homeScene; };
  renderScene(getPilotProfile());
  subscribePilotProfile(renderScene);
  const showHome = () => {
    if (clubActive() || home.open || document.querySelector('dialog[open]')) return;
    if (inspecting) modelView(false);
    tools.open = false;
    release();
    const notice = by('departureStorage');
    notice.hidden = getPilotStorageStatus() !== 'future';
    notice.textContent = notice.hidden ? '' : pilotStorageMessage();
    home.showModal();
    applyQuality();
  };
  home.addEventListener('close', () => {
    document.documentElement.removeAttribute('data-home-boot');
    applyQuality();
    if (!getPilotProfile().onboarded) updatePilotProfile({ onboarded: true });
    if (!document.querySelector('dialog[open]') && !document.body.classList.contains('inspecting')) entry.focus();
  });
  home.addEventListener('click', event => {
    const route = event.target.closest('button[data-route]')?.dataset.route;
    if (!route) return;
    if (route === 'settings') {
      openSettings();
      return;
    }
    home.close();
    entry.focus();
    if (route === 'solo') startFreeFlight();
    if (route === 'course') by('challengeMenu').click();
    if (route === 'multi') openLobby();
    if (route === 'closet') by('model').click();
  });
  entry.onclick = showHome;
  by('clubLobby').onclick = () => {
    if (inspecting) modelView(false);
    openLobby();
  };
  by('clubOptions').onclick = openSettings;
  by('soloFlare').onclick = () => { if (!clubActive()) soloFlare(); };
  showSoloCharge();
  document.addEventListener('dudu-bindings-change', showSoloCharge);
  document.addEventListener('solo-relaunch', resetSoloFlare);
  document.addEventListener('club-left', showHome);
  if (location.hash !== '#flight-check') {
    maybeOpenInvite();
    showHome();
    if (home.open && pendingAction) {
      const chosen = pendingAction === 'about' ? info : [...home.querySelectorAll('[data-route]')].find(button => button.dataset.route === pendingAction);
      chosen?.click();
    }
  }
}
