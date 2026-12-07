import { getPilotProfile, getPilotStorageStatus, subscribePilotProfile, updatePilotProfile } from './personal/profile.js';
import { pilotStorageMessage } from './personal/naming.js';
import { duelLevelButtons } from './practice-options.js';
import { DEFAULT_DUEL_LEVEL, practiceFormats } from './shared/practice-presets.js';
import { runwayLessons } from './shared/airport.js';
import { v15Build } from './local-build.js';
import { pollStartupMenu } from '../ui/menu-gamepad.js';

const practiceModes = { duel: 1, 'team-two': 2, 'team-five': 5 };

export function bindClubHome({ loadFlight, showBackground, onError, invite }) {
  const by = id => document.getElementById(id);
  const home = by('clubHome');
  const entry = by('clubEntry');
  const tutorial = by('tutorialDialog');
  const tutorialEntry = home.querySelector('[data-route="tutorial"]');
  const title = by('tutorialTitleText');
  const training = by('tutorialTrainingTrigger');
  const tutorialPages = tutorial.querySelector('.guidePages');
  const tutorialLessons = by('tutorialLessons');
  const duelDifficulty = by('duelDifficulty');
  const duelLevelBack = by('duelLevelBack');
  const levelOptions = by('duelLevelOptions');
  const runwayChoices = by('runwayChoices');
  const secret = by('meleeEntry');
  const info = home.querySelector('.homeInfo');
  let flight, tutorialSelection, pending, aboutReturn = info, taps = 0;

  const initialRoute = home.dataset.pendingAction;
  home.dispatchEvent(new Event('home-bound'));
  delete home.dataset.pendingAction;
  home.removeAttribute('open');
  levelOptions.innerHTML = duelLevelButtons();
  runwayChoices.innerHTML = Object.entries(runwayLessons).map(([id, lesson]) => `
    <button type="button" data-runway-lesson="${id}">
      <svg viewBox="0 0 22 22" aria-hidden="true" focusable="false"><use href="#icon-runway-practice"></use></svg>
      <span><strong>${lesson.title}</strong><small>${lesson.description}</small></span>
    </button>`).join('');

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
      <div><dt>当前版本</dt><dd>${v15Build ? 'V15 · 群岛竞速' : 'V14'}</dd></div>
    </dl>
    <div class="aboutLinks">
      <a href="https://github.com/Si-Ye" target="_blank" rel="noopener noreferrer">GitHub · Si-Ye</a>
      <a href="https://github.com/Si-Ye/dudu-air" target="_blank" rel="noopener noreferrer">项目仓库</a>
    </div>
  </article>`;
  document.body.append(about);

  function cancelChoice() {
    if (!pending) return;
    pending.status.hidden = true;
    pending = null;
  }

  async function withFlight(status, perform, showStatus = !flight) {
    cancelChoice();
    const choice = { status };
    pending = choice;
    status.hidden = !showStatus;
    try {
      const actions = flight ?? await loadFlight();
      if (actions && pending === choice) await perform(actions, () => pending === choice);
    } catch (error) {
      if (pending === choice) onError(error);
    } finally {
      if (pending === choice) cancelChoice();
    }
  }

  function showAbout(target) {
    cancelChoice();
    aboutReturn = target;
    by('toolsMenu').open = false;
    flight?.release();
    about.showModal();
  }
  info.onclick = () => showAbout(info);
  by('flightAbout').onclick = () => showAbout(by('toolsMenu').querySelector('summary'));
  about.addEventListener('close', () => aboutReturn.focus({ preventScroll: true }));
  about.addEventListener('click', event => { if (event.target === about) about.close(); });

  const renderScene = profile => { home.dataset.scene = profile.homeScene; };
  renderScene(getPilotProfile());
  subscribePilotProfile(renderScene);
  function showHome() {
    if (flight?.active() || home.open || document.querySelector('dialog[open]')) return;
    flight?.beforeHome();
    const notice = by('departureStorage');
    notice.hidden = getPilotStorageStatus() !== 'future';
    notice.textContent = notice.hidden ? '' : pilotStorageMessage();
    home.showModal();
    flight?.applyQuality();
    showBackground(home);
    if (!flight) pollStartupMenu(home, tutorial, about, secret, () => Boolean(flight));
  }
  home.addEventListener('cancel', event => {
    if (flight) return;
    event.preventDefault();
    withFlight(by('departureLoading'), () => home.close());
  });
  home.addEventListener('close', () => {
    cancelChoice();
    document.documentElement.removeAttribute('data-home-boot');
    document.documentElement.removeAttribute('data-home-stage');
    flight?.applyQuality();
    if (!getPilotProfile().onboarded) updatePilotProfile({ onboarded: true });
    if (!document.querySelector('dialog[open]') && !document.body.classList.contains('inspecting')) entry.focus();
  });

  function openTutorial() {
    cancelChoice();
    flight?.release();
    if (!tutorial.open) tutorial.showModal();
  }
  function tutorialPage(selection = null) {
    tutorialSelection = selection;
    tutorialLessons.hidden = Boolean(selection);
    duelDifficulty.hidden = !practiceModes[selection?.dataset.exercise];
    runwayChoices.hidden = selection?.dataset.exercise !== 'runway';
    duelLevelBack.hidden = !selection;
    title.textContent = selection ? selection.querySelector('strong').textContent : v15Build ? '教程&' : '教程&训练';
    training.hidden = !v15Build || Boolean(selection);
    tutorialPages.scrollTop = 0;
    taps = 0;
  }
  function returnToTutorial() {
    const previous = tutorialSelection;
    tutorialPage();
    previous?.focus();
  }
  duelLevelBack.addEventListener('click', returnToTutorial);
  tutorial.addEventListener('cancel', event => {
    if (!tutorialSelection) return;
    event.preventDefault();
    cancelChoice();
    returnToTutorial();
  });
  tutorial.addEventListener('close', () => {
    cancelChoice();
    tutorialPage();
    if (home.open) tutorialEntry?.focus({ preventScroll: true });
  });
  function leaveHome() {
    home.close();
    entry.focus({ preventScroll: true });
  }

  function openRoute(route) {
    if (route === 'tutorial') return openTutorial();
    if (route === 'about') return showAbout(info);
    withFlight(by('departureLoading'), actions => {
      if (route === 'settings') return actions.settings();
      leaveHome();
      actions.route(route);
    });
  }

  home.addEventListener('click', event => {
    const route = event.target.closest('button[data-route]')?.dataset.route;
    if (route) openRoute(route);
  });
  tutorial.addEventListener('click', event => {
    if (event.target === training) return;
    const lesson = event.target.closest('button[data-exercise]');
    const level = event.target.closest('button[data-duel-level]');
    const runway = event.target.closest('button[data-runway-lesson]');
    if (!lesson && !level && !runway) return;
    taps = 0;
    if (practiceModes[lesson?.dataset.exercise]) {
      tutorialPage(lesson);
      const { duration, killTarget } = practiceFormats[practiceModes[lesson.dataset.exercise]];
      by('duelRule').textContent = `外海航区 · 先到 ${killTarget} 分${duration ? ' · ' + duration / 60 + ' 分钟' : ''}`;
      levelOptions.querySelector(`[data-duel-level="${DEFAULT_DUEL_LEVEL}"]`).focus();
      return;
    }
    if (lesson?.dataset.exercise === 'runway') {
      tutorialPage(lesson);
      runwayChoices.querySelector('button').focus();
      return;
    }
    const teamSize = practiceModes[tutorialSelection?.dataset.exercise];
    withFlight(by('tutorialLoading'), actions => {
      tutorial.close();
      leaveHome();
      if (level) actions.lesson('duel', level.dataset.duelLevel, teamSize);
      else if (runway) actions.lesson('runway', runway.dataset.runwayLesson);
      else actions.lesson('lock', lesson.dataset.exercise);
    });
  });
  training.onclick = () => {
    if (!v15Build || tutorialSelection || ++taps !== 10) return;
    taps = 0;
    cancelChoice();
    secret.showModal();
  };
  secret.addEventListener('close', () => {
    if (pending?.status === by('meleeLoading')) cancelChoice();
    if (tutorial.open) training.focus({ preventScroll: true });
  });
  by('meleeEnter').onclick = () => withFlight(by('meleeLoading'), async (actions, stillWanted) => {
    const start = await actions.prepareMelee();
    if (!stillWanted() || !secret.open) return;
    secret.close();
    tutorial.close();
    leaveHome();
    start();
  }, true);

  entry.onclick = showHome;
  document.addEventListener('club-left', showHome);
  function returnFromExercise(selection) {
    showHome();
    if (!home.open) return;
    openTutorial();
    const card = tutorialLessons.querySelector(`[data-exercise="${selection}"]`);
    (card ?? training).focus({ preventScroll: true });
  }
  document.addEventListener('runway-left', () => returnFromExercise('runway'));
  document.addEventListener('melee-left', () => returnFromExercise('melee'));
  document.addEventListener('duel-left', event => {
    const choice = Object.keys(practiceModes).find(mode => practiceModes[mode] === event.detail);
    returnFromExercise(choice ?? 'duel');
  });

  tutorialPage();
  if (location.hash !== '#flight-check' && !invite) {
    showHome();
    const play = v15Build && new URLSearchParams(location.search).get('play');
    const route = initialRoute || { training: 'tutorial', tutorial: 'tutorial', race: 'course' }[play];
    if (route) openRoute(route);
  }
  return { setFlight(actions) { flight = actions; } };
}
