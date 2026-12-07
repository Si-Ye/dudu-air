import { getPilotProfile, subscribePilotProfile, updatePilotProfile } from '../club/personal/profile.js';
import { layoutGeometry, touchKeys } from '../club/touch-preferences.js';
import { stageMotion } from './orientation.js';

const coarse = matchMedia('(pointer: coarse)');
let stage, safe, editor, refreshEditor;
const nodes = new Map();
const orientation = frame => frame.width >= frame.height ? 'landscape' : 'portrait';
function stageFrame() {
  const css = getComputedStyle(safe);
  const inset = side => parseFloat(css['padding'+side]) || 0;
  return { width:stage.clientWidth, height:stage.clientHeight, left:inset('Left'), right:inset('Right'),
    top:inset('Top'), bottom:inset('Bottom'), controls:controlLayout() };
}
function position(node, geometry) {
  const { x, y, diameter, opacity } = geometry;
  node.style.setProperty('--touch-x', (x-diameter/2)+'px');
  node.style.setProperty('--touch-y', (y-diameter/2)+'px');
  node.style.setProperty('--touch-size', diameter+'px');
  node.style.setProperty('--touch-opacity', opacity);
}
export function bindTouchLayout() {
  stage = document.querySelector('.stage');
  safe = document.createElement('i');
  safe.className = 'touchInsets';
  stage.append(safe);
  for (const key of Object.keys(touchKeys)) {
    const selector = key === 'soloFlare' ? '#soloFlare,[data-hud="flare"]'
      : ['lock','nextTarget'].includes(key) ? `[data-hud="${key}"]` : '#' + key;
    const elements = [...stage.querySelectorAll(selector)];
    nodes.set(key,elements);
    for (const node of elements) node.classList.add('positionedTouch');
  }
  function sync() {
    if (!coarse.matches) return;
    const frame = stageFrame();
    if (!frame.width || !frame.height) return;
    const settings = getPilotProfile().touchLayouts[orientation(frame)];
    for (const [key,elements] of nodes) {
      const record = settings[key];
      const geometry = layoutGeometry(key, record, frame);
      for (const node of elements) {
        position(node,geometry);
        node.toggleAttribute('data-touch-custom', Boolean(record));
      }
    }
    refreshEditor?.();
  }
  const resize = new ResizeObserver(sync);
  resize.observe(stage);
  resize.observe(safe, { box:'border-box' });
  document.addEventListener('dudu-orientation-change',sync);
  coarse.addEventListener('change', sync);
  let layout = '';
  const mode = new MutationObserver(() => {
    const next = controlLayout();
    if (layout === next) return;
    layout = next;
    sync();
  });
  mode.observe(document.body, { attributes:true, attributeFilter:['class'] });
  subscribePilotProfile(sync);
  sync();
}

function controlLayout() {
  const classes = document.body.classList;
  return classes.contains('hasLockDrill') ? 'lock' : classes.contains('club-active') ? 'combat' : 'solo';
}

export function openTouchLayout(onSave) {
  if (editor?.open) return;
  const trigger = document.activeElement;
  const draft = getPilotProfile().touchLayouts;
  const edited = new Set();
  let current = orientation(stageFrame()), deviceOrientation = current, selected = 'joystick', frame, zoom, drag;
  const dialog = document.createElement('dialog');
  editor = dialog;
  dialog.id = 'touchEditor';
  dialog.setAttribute('aria-labelledby','touchTitle');
  dialog.innerHTML = `<header><h2 id="touchTitle">触控布局</h2><select aria-label="编辑方向"><option value="portrait">竖屏</option><option value="landscape">横屏</option></select><div><button type="button" data-edit="save">保存</button><button type="button" data-edit="cancel" aria-label="关闭触控布局" title="关闭触控布局">×</button></div></header>
    <div class="layoutViewport"><div class="layoutBoard" aria-label="飞行按键位置"><i class="layoutHorizon" aria-hidden="true"></i></div></div>
    <section class="layoutInspector"><select aria-label="选择按键"></select>
    <label>大小 <input type="range" min="70" max="160" step="5" data-edit="scale"><output></output></label>
    <label>透明度 <input type="range" min="25" max="100" step="5" data-edit="opacity"><output></output></label>
    <div class="layoutNudge" role="group" aria-label="方向微调"></div><button type="button" data-edit="reset">恢复本方向默认</button></section>`;
  document.body.append(dialog);
  const by = selector => dialog.querySelector(selector);
  const board = by('.layoutBoard'), viewport = by('.layoutViewport');
  const device = by('header select'), picker = by('.layoutInspector select');
  const buttons = new Map();
  for (const [key,title] of Object.entries(touchKeys)) {
    picker.add(new Option(title,key));
    const button = document.createElement('button');
    button.className = 'layoutKey';
    button.dataset.key = key;
    button.setAttribute('aria-label',title);
    const glyph = nodes.get(key)[0].querySelector('.glyph')?.cloneNode(true);
    if (glyph) button.append(glyph);
    else button.classList.add('layoutStick');
    board.append(button);
    buttons.set(key,button);
    button.onclick = () => choose(key);
    button.onpointerdown = e => {
      if (drag || e.button !== 0) return;
      choose(key);
      const at = layoutGeometry(key,draft[current][key],frame);
      drag = { id:e.pointerId, sx:e.clientX, sy:e.clientY, x:at.x, y:at.y };
      button.setPointerCapture(e.pointerId);
    };
    button.onpointermove = e => {
      if (drag?.id !== e.pointerId) return;
      const [dx,dy] = stageMotion(e.clientX-drag.sx,e.clientY-drag.sy);
      moveTo(drag.x+dx/zoom,drag.y+dy/zoom);
    };
    button.onlostpointercapture = () => { drag = null; };
    button.onkeydown = e => {
      const delta = {ArrowLeft:[-2,0],ArrowRight:[2,0],ArrowUp:[0,-2],ArrowDown:[0,2]}[e.key];
      if (delta) { e.preventDefault(); choose(key); nudge(...delta); }
    };
  }
  function choose(key) { selected=key; draw(); }
  function patch(values) {
    edited.add(current);
    draft[current][selected] = { ...draft[current][selected], ...values };
    draw();
  }
  function moveTo(x,y) {
    const half = layoutGeometry(selected,draft[current][selected],frame).diameter/2;
    const fraction = (v,edge,length) => Math.max(half,Math.min(length-half,v-edge))/length;
    patch({x:fraction(x,frame.left,frame.width-frame.left-frame.right),y:fraction(y,frame.top,frame.height-frame.top-frame.bottom)});
  }
  function nudge(dx,dy) {
    const at = layoutGeometry(selected,draft[current][selected],frame);
    moveTo(at.x+dx,at.y+dy);
  }
  for (const [title, symbol, dx, dy] of [['左','←',-2,0],['上','↑',0,-2],['下','↓',0,2],['右','→',2,0]]) {
    const b=document.createElement('button'); b.type='button'; b.textContent=symbol;
    b.setAttribute('aria-label','向'+title+'微调'); b.onclick=()=>nudge(dx,dy); by('.layoutNudge').append(b);
  }
  function draw() {
    const actual = stageFrame();
    if (orientation(actual) !== deviceOrientation) { current=deviceOrientation=orientation(actual); drag=null; }
    frame = current === deviceOrientation ? actual : { ...actual, width:actual.height, height:actual.width,
      top:actual.right, right:actual.bottom, bottom:actual.left, left:actual.top };
    zoom = Math.min(viewport.clientWidth/frame.width,viewport.clientHeight/frame.height);
    board.style.width=frame.width+'px';board.style.height=frame.height+'px';
    board.style.transform='translate(-50%,-50%) scale('+zoom+')';
    device.value=current;picker.value=selected;
    for (const [key,button] of buttons) {
      const forLock = key === 'lock' || key === 'nextTarget';
      const inLayout = frame.controls === 'lock' ? forLock : frame.controls === 'combat' || !forLock;
      button.hidden = !inLayout && key !== selected;
      position(button,layoutGeometry(key,draft[current][key],frame));
      button.setAttribute('aria-pressed',String(key===selected));
    }
    for (const name of ['scale','opacity']) {
      const input=by('[data-edit='+name+']');
      if (name === 'scale') {
        const base = layoutGeometry(selected,{},frame).diameter;
        input.min = Math.max(70,Math.ceil(44/base*20)*5);
      }
      input.value=Math.round((draft[current][selected]?.[name] ?? 1)*100);
      input.nextElementSibling.value=input.value+'%';
    }
  }
  device.onchange = () => { drag=null; current=device.value; draw(); };
  picker.onchange = () => choose(picker.value);
  for (const input of dialog.querySelectorAll('input')) input.oninput=()=>patch({[input.dataset.edit]:input.valueAsNumber/100});
  by('[data-edit=reset]').onclick=()=>{ edited.add(current); draft[current]={}; draw(); };
  by('[data-edit=save]').onclick=()=>{
    if (edited.size) {
      const touchLayouts=Object.fromEntries([...edited].map(side=>[side,draft[side]]));
      updatePilotProfile({touchLayouts});
    }
    dialog.close('saved');
  };
  by('[data-edit=cancel]').onclick=()=>dialog.close();
  // A fast tap after a captured drag can end without a synthesized click on mobile Chrome.
  dialog.addEventListener('touchend', event => {
    const button = event.target.closest('header button, .layoutInspector button');
    if (!button || event.touches.length || event.changedTouches.length !== 1) return;
    const touch = event.changedTouches[0];
    if (!button.contains(document.elementFromPoint(touch.clientX, touch.clientY))) return;
    event.preventDefault();
    button.click();
  }, { passive:false });
  const resize = new ResizeObserver(draw);
  dialog.onclose=()=>{ resize.disconnect(); refreshEditor=null; editor=null; dialog.remove(); trigger?.focus(); if(dialog.returnValue==='saved')onSave(); };
  dialog.showModal();
  refreshEditor=draw;
  resize.observe(viewport);
  draw();
}
