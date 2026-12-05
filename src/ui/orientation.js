import { $ } from '../core/renderer.js';
import { feedback } from './feedback.js';

const portrait = matchMedia('(orientation: portrait)');
const touch = matchMedia('(pointer: coarse)');
let rotated = false;

// Convert physical screen input to the axes of the rotated game stage.
export function stageMotion(x, y) {
  if (!rotated) return [x, y];
  return portrait.matches ? [y, -x] : [-y, x];
}

export function bindOrientation(onChange) {
  const button = $('wide');
  function sync() {
    document.body.classList.toggle('simLandscape', rotated && portrait.matches);
    document.body.classList.toggle('simPortrait', rotated && !portrait.matches);
    const landscape = rotated === portrait.matches;
    const label = touch.matches
      ? (landscape ? '切换到竖屏' : '切换到横屏')
      : (document.fullscreenElement ? '退出全屏' : '进入全屏');
    button.setAttribute('aria-label', label);
    button.title = label;
    button.dataset.icon = touch.matches ? (landscape ? 'portrait' : 'landscape') : 'fullscreen';
  }
  function changeDirection() {
    $('toolsMenu').open = false;
    sync();
    onChange();
    document.dispatchEvent(new Event('dudu-orientation-change'));
  }
  for (const query of [portrait, touch]) query.addEventListener('change', () => {
    rotated = false;
    changeDirection();
  });
  button.onclick = async () => {
    if (touch.matches) {
      rotated = !rotated;
      changeDirection();
    } else {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch { feedback('此浏览器无法进入全屏'); }
    }
  };
  document.addEventListener('fullscreenchange', sync);
  sync();
}
