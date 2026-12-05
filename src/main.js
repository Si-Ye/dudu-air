import { getPilotProfile, subscribePilotProfile } from './club/personal/profile.js';

function applyTypography({ typography }) {
  const root = document.documentElement;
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
  const home = document.getElementById('clubHome');
  if (home.open) home.close();
  document.documentElement.removeAttribute('data-home-boot');
  screen.hidden = false;
  error.textContent = message;
  error.hidden = retry.hidden = false;
  retry.focus();
}

async function launch() {
  let context;
  try {
    context = document.getElementById('view').getContext('webgl2', {
      antialias:true, alpha:false, powerPreference:'high-performance',
    });
  } catch { /* The browser can disable graphics contexts. */ }
  if (!context) {
    showFailure('需要 WebGL 2 才能起飞。请在浏览器设置中启用图形加速，再重新检测。');
    return;
  }
  try {
    await import('./flight-runtime.js');
    if (!document.getElementById('clubHome').open) document.documentElement.removeAttribute('data-home-boot');
    screen.remove();
  } catch (cause) {
    showFailure('飞行场景未能载入。请重试，或重新打开游戏文件。');
    throw cause;
  }
}
launch();
