import { getPilotProfile, subscribePilotProfile } from './club/personal/profile.js';
import { bindClubHome } from './club/home.js';
import { savedSeat } from './club/client/connection.js';
import { v15Build } from './club/local-build.js';

function applyTypography({ typography, uiTheme }) {
  const root = document.documentElement;
  root.dataset.theme = uiTheme;
  root.dataset.typeface = typography.face;
  root.toggleAttribute('data-custom-spacing', typography.spacing !== 0);
  root.style.setProperty('--ui-text-scale', typography.scale);
  root.style.setProperty('--ui-tracking', typography.spacing + 'px');
}
applyTypography(getPilotProfile());
subscribePilotProfile(applyTypography);

const screen = document.getElementById('launchScreen');
const error = document.getElementById('error');
const retry = document.getElementById('retryFlight');
retry.onclick = () => location.reload();

function showFailure(message) {
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  document.documentElement.removeAttribute('data-home-boot');
  document.documentElement.removeAttribute('data-home-stage');
  screen.hidden = false;
  error.textContent = message;
  error.hidden = retry.hidden = false;
  retry.focus();
}

function flightError(cause) {
  showFailure('飞行场景未能载入。请重试，或重新打开游戏文件。');
  console.error(cause);
}

const url = new URL(location.href);
const invite = url.hash !== '#flight-check' &&
  (url.searchParams.has('room') || url.searchParams.has('club') || Boolean(savedSeat()));
let graphics, runtime, backdrop;
function ensureGraphics() {
  graphics ??= new Promise(resolve => setTimeout(() => {
    let context;
    try {
      context = document.getElementById('view').getContext('webgl2', {
        antialias: true, alpha: false, powerPreference: 'high-performance',
      });
    } catch { /* Browsers can disable graphics contexts. */ }
    if (!context) showFailure('需要 WebGL 2 才能起飞。请在浏览器设置中启用图形加速，再重新检测。');
    resolve(Boolean(context));
  }));
  return graphics;
}

function loadFlight() {
  runtime ??= ensureGraphics().then(async available => {
    if (!available) return null;
    const { flightHome } = await import('./flight-runtime.js');
    menu.setFlight(flightHome);
    if (invite) flightHome.autoInvite();
    // An expired or invalid local invitation may leave no dialog to open.
    if (invite && !document.querySelector('dialog[open]')) document.getElementById('clubEntry').click();
    if (!document.getElementById('clubHome').open) document.documentElement.removeAttribute('data-home-boot');
    performance.mark('dudu-flight-ready');
    return flightHome;
  }).catch(error => { flightError(error); return null; });
  return runtime;
}

function showBackground(home) {
  // Give the native menu one paint before creating the graphics context.
  backdrop ??= new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    .then(ensureGraphics).then(available => available && import('./club/home-scene.js'));
  backdrop.then(module => {
    if (home.open && module) module.playHomeScene(home, flightError);
  }).catch(flightError);
}

const menu = bindClubHome({ loadFlight, showBackground, onError: flightError, invite });
performance.mark('dudu-home-ready');
if (!v15Build || invite || url.hash === '#flight-check') loadFlight();
