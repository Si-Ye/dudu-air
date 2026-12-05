import { actionForKey, ariaKeyLabel, keyLabel, nativeFocusKey, nativeKeyChord } from './input-bindings.js';
const isImmersive = () => document.body.classList.contains('immersive');

function bindImmersion() {
  const button = document.getElementById('immersionToggle');
  const toast = document.getElementById('immersionToast');
  const tools = document.getElementById('toolsMenu');
  const stage = button.closest('.stage');
  const main = stage.parentElement;
  const desktop = matchMedia('(pointer: fine)');
  const blocked = new Set();
  let toastTimer, menuWasOpen = false;

  function blockOverlay(overlay) {
    if (overlay === stage || overlay === toast || overlay.id === 'view' || overlay.inert) return;
    overlay.inert = true;
    blocked.add(overlay);
  }

  const observer = new MutationObserver(records => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node instanceof HTMLElement) blockOverlay(node);
      }
    }
  });

  function setImmersion(enabled) {
    if (enabled && (!desktop.matches || document.body.matches('.inspecting, .photoMode, .testing') ||
        document.querySelector('dialog[open]'))) return;
    document.body.classList.toggle('immersive', enabled);
    button.setAttribute('aria-pressed', String(enabled));
    button.title = `${enabled ? '退出' : '进入'}沉浸模式（${keyLabel('KeyI')}）`;
    clearTimeout(toastTimer);
    if (!enabled) {
      observer.disconnect();
      for (const overlay of blocked) overlay.inert = false;
      blocked.clear();
      tools.open = menuWasOpen;
      toast.classList.remove('visible');
      return;
    }
    menuWasOpen = tools.open;
    tools.open = false;
    for (const overlay of [...stage.children, ...main.children]) blockOverlay(overlay);
    observer.observe(stage, { childList: true });
    observer.observe(main, { childList: true });
    toast.textContent = `沉浸模式 · 按 ${keyLabel('KeyI')} 恢复界面`;
    toast.classList.add('visible');
    toastTimer = setTimeout(() => toast.classList.remove('visible'), 3000);
  }

  button.onclick = () => setImmersion(!isImmersive());
  desktop.addEventListener('change', () => {
    if (!desktop.matches && isImmersive()) setImmersion(false);
  });
  window.addEventListener('keydown', event => {
    if (nativeKeyChord(event) || nativeFocusKey(event)) return;
    const action = actionForKey(event.code);
    if (action === 'KeyI' && desktop.matches && !document.querySelector('dialog[open]') &&
        !event.target.closest?.('input, textarea, select, [contenteditable]')) {
      event.preventDefault();
      if (!event.repeat) setImmersion(!isImmersive());
    }
    if (isImmersive() && ['KeyH', 'KeyM', 'KeyP'].includes(action)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, { capture: true });
  document.addEventListener('dudu-bindings-change', () => {
    button.title = `${isImmersive() ? '退出' : '进入'}沉浸模式（${keyLabel('KeyI')}）`;
    button.setAttribute('aria-keyshortcuts', ariaKeyLabel('KeyI'));
  });
  button.title = `进入沉浸模式（${keyLabel('KeyI')}）`;
  button.setAttribute('aria-keyshortcuts', ariaKeyLabel('KeyI'));
}

export { bindImmersion, isImmersive };

