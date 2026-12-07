import { actionForKey, nativeFocusKey, nativeKeyChord } from './input-bindings.js';
import * as T from 'three';
import wardrobeCards from '../../assets/wardrobe/catalog.webp';
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js';
import { createStandingMascot, flightArms, pilot, relaxedArms } from '../models/mascot.js';
import { footPair, kit, legs, localFoot, poseArms, poseLeg, standMode } from '../models/parachutist.js';
import { $, renderer } from '../core/renderer.js';
import { viewState } from '../state/session.js';
import { group, mat, mesh, oval } from '../core/geometry.js';
import { bake, block } from '../core/mesh-batching.js';
import { resetStick } from './joystick.js';
import { keys } from '../simulation/flight-context.js';
import { refresh } from './instruments.js';
import { resetTime } from '../simulation/timestep.js';
import { clamp } from '../core/math.js';
import { applyLocalPilotProfile, createPersonalAircraft } from '../models/personal-aircraft.js';
import { setPilotAppearance } from '../models/wardrobe.js';
import { DEFAULT_APPEARANCE, LIVERIES, SLOT_LABELS, THEMES, WARDROBE, liveryItem, randomAppearance, wardrobeItem } from '../club/personal/catalog.js';
import { getPilotProfile, getPilotStorageStatus, resetPilotProfile, subscribePilotProfile, updatePilotProfile } from '../club/personal/profile.js';
import { pilotStorageMessage, requestPilotName } from '../club/personal/naming.js';
import { clubActive } from '../club/client/mode.js';

let inspecting = false;

const studio = new T.Scene();

studio.background = new T.Color();
studio.fog = new T.Fog(studio.background, 13, 40);

const studioCam = new T.PerspectiveCamera(34, 1, 0.05, 60);
const flightViewport = new T.Vector4();

studio.add(new T.HemisphereLight(0xd8edff, 0x65717e, 1.35));

const softbox = new T.DirectionalLight(0xffefd7, 2.45);

softbox.position.set(-3, 5, 3);

const rim = new T.DirectionalLight(0xbbe5ff, 2.25);
rim.position.set(3, 2.5, -5);
const apronBounce = new T.DirectionalLight(0xfee2af, .95);
apronBounce.position.set(1, -5, 3);
studio.add(softbox, rim, apronBounce);

let gallery, liveryPreview, draft, returnFocus;
let wardrobeMode = 'pilot';

function ensureGallery() {
  if (gallery) return;
  // Own bone transforms and clothing materials across all preview poses.
  // The original poses share geometry with the character in flight.
  const saved = [];
  pilot.traverse(node => saved.push({ node, visible: node.visible,
    position: node.position.clone(), quaternion: node.quaternion.clone(), scale: node.scale.clone(),
    geometry: node.geometry }));
  try {
    standMode(false);
    footPair.visible = false;
    kit.visible = false;
    flightArms.visible = false;
    relaxedArms.visible = true;
    const exhibit = cloneSkeleton(pilot);

    exhibit.name = '肥嘟嘟 · 完整坐姿';
    exhibit.scale.setScalar(1);
    exhibit.getObjectByName('坐姿后肢').scale.setScalar(1);
    exhibit.position.set(0, 0.43, 0);
    exhibit.rotation.set(0, 0, 0);
    exhibit.getObjectByName('握杆前爪').visible = false;
    exhibit.getObjectByName('抱腹前爪').visible = true;
    studio.add(exhibit);

    function parachutePreview() {
      standMode(true);
      footPair.visible = true;
      kit.visible = true;
      flightArms.visible = relaxedArms.visible = false;
      for (const l of legs)
        poseLeg(
          l,
          localFoot.set(l.side * 0.37, -0.72, 0.12),
          0.14,
        );
      poseArms('canopy');
      const model = cloneSkeleton(pilot);
      model.scale.setScalar(1);
      model.rotation.set(0, 0, 0);
      model.position.set(0, 0.91, 0);
      model.name = '伞降装备展示';
      model.visible = false;
      studio.add(model);
      return model;
    }

    const standing = createStandingMascot();
    standing.visible = false;
    studio.add(standing);
    gallery = [exhibit, standing, parachutePreview()];
    gallery.forEach((g, i) => { g.visible = i === Number($('poseSelect').value); });
  } finally {
    for (const s of saved) {
      s.node.visible = s.visible;
      s.node.position.copy(s.position);
      s.node.quaternion.copy(s.quaternion);
      s.node.scale.copy(s.scale);
      if (s.geometry) s.node.geometry = s.geometry;
    }
    pilot.updateMatrixWorld(true);
  }
}

const platform = mesh(studio, new T.CylinderGeometry(1.47, 1.53, 0.11, 96), 0xc6b897, 0, -0.045, 0);

const platformShadow = oval(studio, 0, 0.016, -0.12, 0.79, 0.013, 0.95, 0xc1a973);

let apron;
function makeApron() {
  const root = group(studio);
  const floor = mesh(root, new T.CircleGeometry(27, 32), mat(0x384e55, { roughness: .92 }), 0, -1.55);
  floor.rotation.x = -Math.PI / 2;
  mesh(root, new T.CylinderGeometry(5.4, 5.65, .32, 12), mat(0x70878a, { roughness: .82 }), 0, -1.36);
  const shadow = mesh(root, new T.PlaneGeometry(8.5, 8.1), new T.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec2 vUv;
void main(){vec2 p=(vUv-.5)*2.;float hull=length(p*vec2(1.,2.7));float wings=length((p+vec2(.16,0.))*vec2(2.7,1.));
float shade=1.-smoothstep(.12,1.,min(hull,wings));gl_FragColor=vec4(.035,.061,.075,shade*.48);
#include <colorspace_fragment>
}`,
  }), 0, -1.194);
  shadow.rotation.x = -Math.PI / 2;
  const fittings = group(root);
  for (let i = 0; i < 12; i++) {
    const angle = i * Math.PI / 6;
    const marker = block(fittings, 4.94 * Math.cos(angle), -1.18, 4.94 * Math.sin(angle), .60, .016, .092, 0xe5bc70);
    marker.rotation.y = -angle + Math.PI / 2;
    const frame = block(fittings, 22 * Math.cos(angle), .5, 22 * Math.sin(angle), .26, 4.08, .37, 0x698593);
    frame.rotation.y = -angle;
    const sill = block(fittings, 22 * Math.cos(angle), -1.15, 22 * Math.sin(angle), .32, .30, 10.8, 0x55717d);
    sill.rotation.y = -angle;
  }
  bake(fittings);
  return root;
}

const categories = [['theme', '套装'], ...Object.entries(SLOT_LABELS)];
const cardRows = [...categories.map(([key]) => key), 'plane'];
let category = 'theme';
let drawnCategory;
let wardrobeTop = -1;

function selectedTheme(appearance) {
  return THEMES.find(theme => Object.keys(WARDROBE).every(slot => theme.appearance[slot] === appearance[slot]));
}

function itemInCategory(key, profile) {
  if (key === 'plane') return liveryItem(profile.liveryId);
  if (key === 'theme') return selectedTheme(profile.appearance);
  return wardrobeItem(key, profile.appearance[key]);
}

function drawCatalog() {
  const plane = wardrobeMode === 'plane';
  const key = plane ? 'plane' : category;
  const items = plane ? LIVERIES : key === 'theme' ? THEMES : WARDROBE[key];
  const grid = $('closetCards');
  if (drawnCategory !== key) {
    const row = cardRows.indexOf(key);
    grid.replaceChildren(...items.map((item, column) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'closetCard';
      button.dataset.item = item.id;
      const art = document.createElement('i');
      art.className = 'closetThumb';
      art.setAttribute('aria-hidden', 'true');
      art.style.backgroundPosition = (column * 12.5) + '% ' + (row * 12.5) + '%';
      const label = document.createElement('strong');
      label.textContent = item.name;
      const mark = document.createElement('small');
      mark.className = 'closetMark';
      button.append(art, label, mark);
      return button;
    }));
    grid.scrollTop = 0;
    drawnCategory = key;
  }
  const saved = getPilotProfile();
  const active = itemInCategory(key, draft);
  const worn = itemInCategory(key, saved);
  for (const button of grid.children) {
    const selected = button.dataset.item === active?.id;
    const equipped = button.dataset.item === worn?.id;
    button.setAttribute('aria-pressed', String(selected));
    const mark = button.querySelector('.closetMark');
    let status = '';
    if (equipped) status = plane ? '已使用' : '已穿戴';
    else if (selected) status = plane ? '预览中' : '试穿中';
    mark.textContent = status;
    mark.hidden = !mark.textContent;
  }
  $('closetCategories').hidden = plane;
  for (const button of $('closetCategories').children) {
    button.setAttribute('aria-pressed', String(button.dataset.category === category));
  }
  $('closetCollectionTitle').textContent = plane ? '涂装' : categories.find(([id]) => id === key)[1];
  $('closetCount').textContent = items.length + (key === 'theme' ? ' 套' : ' 款');
  const original = Object.keys(WARDROBE).every(slot => draft.appearance[slot] === DEFAULT_APPEARANCE[slot]);
  $('closetLook').textContent = active?.name ?? (original ? '原版造型' : '自由搭配');
  $('liverySelect').value = draft.liveryId;
  const changed = saved.liveryId !== draft.liveryId || Object.keys(WARDROBE).some(slot => saved.appearance[slot] !== draft.appearance[slot]);
  $('saveWardrobe').disabled = !changed;
}

function applyDraft() {
  for (const model of gallery) setPilotAppearance(model, draft.appearance);
  if (liveryPreview) {
    liveryPreview.setLivery(draft.liveryId);
    liveryPreview.setPilotAppearance(draft.appearance);
  }
  drawCatalog();
}

function setWardrobeMode(mode) {
  wardrobeMode = mode;
  const plane = mode === 'plane';
  if (plane && !liveryPreview) {
    apron = makeApron();
    liveryPreview = createPersonalAircraft();
    liveryPreview.rig.position.y = 0.1;
    studio.add(liveryPreview.rig);
  }
  if (liveryPreview) {
    liveryPreview.rig.visible = plane;
    apron.visible = plane;
  }
  gallery.forEach((g, i) => { g.visible = !plane && i === Number($('poseSelect').value); });
  platform.visible = platformShadow.visible = !plane;
  $('modelBar').dataset.mode = mode;
  $('shuffleWardrobe').hidden = $('poseSelect').hidden = plane;
  $('closetLivery').hidden = !plane;
  $('saveWardrobe').textContent = plane ? '保存涂装' : '保存搭配';
  $('closetPilotMode').setAttribute('aria-pressed', String(!plane));
  $('closetPlaneMode').setAttribute('aria-pressed', String(plane));
  viewState.inspectAz = plane ? 0.58 : 0.14;
  viewState.inspectEl = plane ? 0.53 : 0.12;
  viewState.inspectDistance = plane ? 5.7 : Number($('poseSelect').value) ? 6.5 : 5.75;
  applyDraft();
}

function modelView(on) {
  if (on && (inspecting || clubActive())) return;
  resetTime();
  inspecting = on;
  document.body.classList.toggle('inspecting', on);
  $('modelBar').hidden = !on;
  $('model').setAttribute('aria-pressed', String(on));
  resetStick();
  keys.clear();
  viewState.drag = null;
  if (on) {
    returnFocus = document.activeElement === $('clubEntry') ? $('clubEntry') : $('toolsMenu').querySelector('summary');
    $('toolsMenu').open = false;
    ensureGallery();
    draft = getPilotProfile();
    $('closetStatus').textContent = pilotStorageMessage();
    category = 'theme';
    setWardrobeMode('pilot');
    $('closetPilotMode').focus({ preventScroll: true });
  } else {
    ($('flightHeader').inert ? $('foldHeader') : returnFocus)?.focus({ preventScroll: true });
  }
  refresh();
}

function renderStudio() {
  if (!inspecting) return;
  const { height } = viewState;
  const top = document.body.classList.contains('barFolded') ? 0 : $('flightHeader').offsetHeight;
  const bar = $('modelBar');
  if (wardrobeTop !== top) {
    wardrobeTop = top;
    bar.style.setProperty('--wardrobe-top', top + 'px');
  }
  const stage = $('closetStage');
  const fitting = stage.offsetParent;
  const left = bar.offsetLeft + fitting.offsetLeft + stage.offsetLeft;
  const bottom = bar.offsetTop + fitting.offsetTop + stage.offsetTop + stage.offsetHeight;
  const previewWidth = Math.max(1, stage.offsetWidth);
  const previewHeight = Math.max(1, stage.offsetHeight);
  const ar = previewWidth / previewHeight,
    d = wardrobeMode === 'plane'
      ? viewState.inspectDistance * 2.85 * Math.max(1, .98 / ar)
      : viewState.inspectDistance * Math.max(1, .85 / ar);
  const focusY = wardrobeMode === 'plane' ? 0.95 : $('poseSelect').value === '0' ? 1.26 : 1.44;
  studioCam.aspect = ar;
  studioCam.updateProjectionMatrix();
  studioCam.position.set(
    d * Math.sin(viewState.inspectAz) * Math.cos(viewState.inspectEl),
    focusY + d * Math.sin(viewState.inspectEl),
    d * Math.cos(viewState.inspectAz) * Math.cos(viewState.inspectEl),
  );
  studioCam.lookAt(0, focusY, 0);
  renderer.getViewport(flightViewport);
  renderer.setViewport(left, height - bottom, previewWidth, previewHeight);
  try {
    renderer.render(studio, studioCam);
  } finally {
    renderer.setViewport(flightViewport);
  }
}

function bindGallery() {
  const bar = $('modelBar');
  if (bar.dataset.wardrobe) return;
  window.addEventListener('keydown', event => {
    if (!nativeKeyChord(event) && !nativeFocusKey(event) && actionForKey(event.code) === 'Escape' && !event.defaultPrevented &&
      !event.target.closest?.('input,select,textarea,[contenteditable]') && inspecting && !document.querySelector('dialog[open]')) modelView(false);
  });
  bar.dataset.wardrobe = 'true';
  bar.style.setProperty('--closet-catalog-art', `url("${wardrobeCards}")`);
  bar.setAttribute('aria-label', '角色衣柜');
  const pose = $('poseSelect'), back = $('backModel');
  const guide = bar.querySelector(':scope > span');
  bar.innerHTML = `<section class="closetFitting" aria-label="试穿预览">
    <div class="closetIdentity"><div><small>试穿预览</small><b id="closetName">肥嘟嘟</b></div><button type="button" id="renamePilot">更名</button></div>
    <div id="closetStage" aria-hidden="true"></div>
    <div class="closetView" role="group" aria-label="模型视角">
      <button type="button" data-turn="-0.35" aria-label="向左旋转">↶</button><button type="button" data-turn="0.35" aria-label="向右旋转">↷</button>
      <button type="button" data-zoom="-0.55" aria-label="放大模型">＋</button><button type="button" data-zoom="0.55" aria-label="缩小模型">−</button>
    </div>
    <div class="closetCommit"><div><small id="closetPreviewLabel">当前预览</small><strong id="closetLook"></strong></div><button type="button" id="saveWardrobe">保存搭配</button></div>
    <output id="closetStatus" aria-live="polite"></output>
  </section>
  <section class="closetLibrary" aria-label="款式目录">
    <div class="closetHead"><div class="closetModes" role="group" aria-label="试穿对象"><button type="button" id="closetPilotMode" aria-pressed="true">角色衣柜</button><button type="button" id="closetPlaneMode" aria-pressed="false">飞机涂装</button></div></div>
    <div class="closetShelf">
      <div class="closetCollection">
        <div class="closetCollectionHead"><h2 id="closetCollectionTitle">套装</h2><small id="closetCount"></small>
          <label id="closetLivery" hidden><select id="liverySelect" aria-label="选择飞机涂装"></select></label>
        </div>
        <div id="closetCards" role="group" aria-labelledby="closetCollectionTitle"></div>
      </div>
      <nav id="closetCategories" aria-label="时装分类"></nav>
    </div>
    <div class="closetUtility"><button type="button" id="shuffleWardrobe">随机搭配</button><button type="button" id="resetWardrobe">恢复外观</button><button type="button" id="resetPilot">重置档案</button></div>
  </section>`;
  bar.querySelector('.closetIdentity').prepend(back);
  pose.value = '1';
  bar.querySelector('.closetView').prepend(pose);
  bar.querySelector('.closetView').title = guide.textContent;
  $('closetCategories').replaceChildren(...categories.map(([id, label]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.category = id;
    button.textContent = label;
    return button;
  }));
  $('liverySelect').append(...LIVERIES.map(item => new Option(item.name, item.id)));
  function change() {
    $('closetStatus').textContent = '';
    applyDraft();
  }
  $('closetPilotMode').onclick = () => setWardrobeMode('pilot');
  $('closetPlaneMode').onclick = () => setWardrobeMode('plane');
  $('renamePilot').onclick = () => { void requestPilotName({ edit: true }); };
  $('closetCategories').onclick = event => {
    const button = event.target.closest('button[data-category]');
    if (!button) return;
    category = button.dataset.category;
    drawCatalog();
  };
  $('closetCards').onclick = event => {
    const button = event.target.closest('button[data-item]');
    if (!button) return;
    const id = button.dataset.item;
    if (wardrobeMode === 'plane') draft.liveryId = id;
    else if (category === 'theme') draft.appearance = { ...THEMES.find(theme => theme.id === id).appearance };
    else draft.appearance[category] = id;
    change();
  };
  $('shuffleWardrobe').onclick = () => { draft.appearance = randomAppearance(); change(); };
  $('liverySelect').onchange = () => { draft.liveryId = $('liverySelect').value; change(); };
  $('resetWardrobe').onclick = () => {
    if (wardrobeMode === 'plane') draft.liveryId = 'classic';
    else draft.appearance = { ...DEFAULT_APPEARANCE };
    change();
  };
  $('resetPilot').onclick = confirmPilotReset;
  $('saveWardrobe').onclick = () => {
    const { appearance, liveryId } = draft;
    updatePilotProfile({ appearance, liveryId });
    $('closetStatus').textContent = pilotStorageMessage() || '已保存';
    applyDraft();
  };
  for (const button of bar.querySelectorAll('[data-turn]')) button.onclick = () => { viewState.inspectAz += Number(button.dataset.turn); };
  for (const button of bar.querySelectorAll('[data-zoom]')) button.onclick = () => {
    viewState.inspectDistance = clamp(viewState.inspectDistance + Number(button.dataset.zoom), 3.3, 7);
  };
  $('poseSelect').onchange = () => {
    const selected = Number($('poseSelect').value);
    ensureGallery();
    gallery.forEach((g, i) => (g.visible = i === selected));
    viewState.inspectDistance = selected ? 6.5 : 5.75;
    viewState.inspectEl = 0.12;
  };
  function reflectProfile(profile) {
    applyLocalPilotProfile(profile);
    $('closetName').textContent = profile.name || '肥嘟嘟';
    const backdrop = getComputedStyle(bar).getPropertyValue('--theme-stage').trim();
    if (backdrop) {
      studio.background.setStyle(backdrop);
      studio.fog.color.copy(studio.background);
    }
  }
  subscribePilotProfile(reflectProfile);
  reflectProfile(getPilotProfile());
}

function confirmPilotReset() {
  let confirmation = $('resetPilotDialog');
  if (!confirmation) {
    confirmation = document.createElement('dialog');
    confirmation.id = 'resetPilotDialog';
    confirmation.className = 'pilotDialog';
    confirmation.setAttribute('aria-labelledby', 'resetPilotTitle');
    confirmation.innerHTML = `<form method="dialog">
      <h2 id="resetPilotTitle">重置飞行员档案？</h2>
      <p>名称、衣柜、涂装、界面主题、操控和音量将恢复默认。</p>
      <div class="pilotDialogActions"><button value="cancel" autofocus>取消</button><button value="reset">重置</button></div>
    </form>`;
    confirmation.addEventListener('close', () => {
      if (confirmation.returnValue !== 'reset') return;
      draft = resetPilotProfile();
      category = 'theme';
      $('closetStatus').textContent = pilotStorageMessage(getPilotStorageStatus()) || '档案已重置';
      applyDraft();
    });
    document.body.append(confirmation);
  }
  confirmation.returnValue = 'cancel';
  confirmation.showModal();
}

export { bindGallery, inspecting, modelView, renderStudio };
