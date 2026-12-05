import { randomPilotName } from './catalog.js';
import { getPilotProfile, getPilotStorageStatus, setPilotName, updatePilotProfile } from './profile.js';
import './personal.css';

let dialog, pending;

function makeDialog() {
  const panel = document.createElement('dialog');
  panel.id = 'pilotNameDialog';
  panel.className = 'pilotDialog';
  panel.setAttribute('aria-labelledby', 'pilotNameTitle');
  panel.innerHTML = `<form novalidate>
    <h2 id="pilotNameTitle">飞行员叫什么？</h2>
    <label for="pilotName">飞行员名称</label>
    <input id="pilotName" name="pilotName" type="text" maxlength="160" autocomplete="off" spellcheck="false" placeholder="肥嘟嘟" aria-describedby="pilotNameHint" />
    <p id="pilotNameHint">输入 1–20 个可见字符。</p>
    <output id="pilotNameError" aria-live="polite"></output>
    <div class="pilotDialogActions">
      <button type="button" id="pilotNameRandom">随机起名</button>
      <button type="button" id="pilotNameSkip">跳过</button>
      <button type="submit" id="pilotNameConfirm">确认</button>
    </div>
  </form>`;
  document.body.append(panel);
  return panel;
}

const statusMessages = {
  invalid: '飞行员档案读取失败，已使用默认资料。',
  future: '检测到更新版本的飞行员档案。原档案已保留，本页的更改仅在本次会话有效。',
  unavailable: '当前无法写入本地档案，本次飞行仍可使用所选资料。',
};

export function pilotStorageMessage(status = getPilotStorageStatus()) {
  return statusMessages[status] ?? '';
}

function showStorageNotice(message) {
  if (!message) return;
  let notice = document.getElementById('pilotStorageNotice');
  if (!notice) {
    notice = document.createElement('output');
    notice.id = 'pilotStorageNotice';
    notice.setAttribute('role', 'status');
    document.querySelector('.stage').append(notice);
  }
  notice.textContent = message;
  notice.hidden = false;
  clearTimeout(showStorageNotice.timer);
  showStorageNotice.timer = setTimeout(() => { notice.hidden = true; }, 5500);
}

export function requestPilotName({ edit = false, firstRun = false } = {}) {
  const saved = getPilotProfile();
  if (saved.name && !edit) return Promise.resolve(saved.name);
  if (pending) return pending;
  dialog ??= makeDialog();
  const form = dialog.querySelector('form');
  const input = form.elements.pilotName;
  const error = dialog.querySelector('#pilotNameError');
  const skip = dialog.querySelector('#pilotNameSkip');
  dialog.querySelector('h2').textContent = edit ? '修改飞行员名称' : '飞行员叫什么？';
  skip.textContent = firstRun ? '跳过' : '取消';
  input.value = saved.name;
  input.removeAttribute('aria-invalid');
  error.textContent = firstRun || getPilotStorageStatus() === 'future' ? pilotStorageMessage() : '';

  pending = new Promise(resolve => {
    let result = '';
    function leave() {
      dialog.close();
    }
    dialog.oncancel = event => { event.preventDefault(); leave(); };
    dialog.onclose = () => {
      pending = undefined;
      if (firstRun && !result) updatePilotProfile({ onboarded: true });
      showStorageNotice(pilotStorageMessage());
      resolve(result);
    };
    input.oninput = () => { input.removeAttribute('aria-invalid'); error.textContent = ''; };
    skip.onclick = leave;
    dialog.querySelector('#pilotNameRandom').onclick = () => {
      input.value = randomPilotName();
      input.oninput();
    };
    form.onsubmit = event => {
      event.preventDefault();
      if (setPilotName(input.value)) {
        result = getPilotProfile().name;
        dialog.close();
      } else {
        input.setAttribute('aria-invalid', 'true');
        error.textContent = '请填写 1–20 个可见字符，可用中英文、数字和常用符号。';
        input.focus();
      }
    };
    dialog.showModal();
    (edit ? input : dialog.querySelector('#pilotNameRandom')).focus();
  });
  return pending;
}

export function mountFirstRunNaming() {
  if (!getPilotProfile().onboarded) return requestPilotName({ firstRun: true });
  showStorageNotice(pilotStorageMessage());
  return Promise.resolve('');
}
