import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { launchBrowser } from './browser.mjs';

const output = process.env.DUDU_TEST_OUTPUT || 'test-results/v13/mobile-input';
const vite = await createServer({ server: { host: '127.0.0.1', port: 5294, hmr: false }, logLevel: 'error' });
await vite.listen();
const browser = await launchBrowser();
try {
  await mkdir(output, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce' });
  await context.addInitScript(() => {
    localStorage.setItem('dudu-air-pilot', JSON.stringify({ schemaVersion: 1, name: '测试飞行员' }));
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail }) => {
      if (detail.isWebGLRenderer) detail.render = () => {};
    });
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(vite.resolvedUrls.local[0]);
  await page.locator('#clubHud').waitFor({ state: 'attached' });
  await page.locator('#clubHome:modal').waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#clubHome').waitFor({state:'hidden'});
  await page.evaluate(() => {
    document.body.classList.add('club-active');
    document.getElementById('clubHud').hidden = false;
    for (const button of document.querySelectorAll('#clubCombatControls [data-hud]')) button.hidden = false;
  });
  const targets = ['#gunFire','#boost','#missileFire','#stuntToggle','[data-hud="flare"]','[data-hud="lock"]'];
  const layouts = [];
  for (const [width,height] of [[844,390],[667,375],[390,844],[360,640]]) {
    await page.setViewportSize({ width, height });
    // ResizeObserver applies logical safe-area coordinates before the next paint.
    await page.evaluate(() => new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    const hit = await page.evaluate(selectors => selectors.map(selector => {
      const button = document.querySelector(selector), rect = button.getBoundingClientRect();
      const corners = [[.5,.5],[.22,.22],[.78,.22],[.22,.78],[.78,.78]];
      return {
        selector, centerX: rect.left + rect.width / 2, size: [rect.width,rect.height],
        hit: corners.map(([x,y]) => document.elementFromPoint(rect.left+rect.width*x,rect.top+rect.height*y)?.closest('button') === button),
        covering: document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2)?.outerHTML.slice(0,160),
      };
    }), targets);
    for (const item of hit) {
      assert.ok(item.hit.every(Boolean), `${width}×${height} ${item.selector}: ${item.hit}, ${item.covering}`);
      assert.ok(item.size.every(side => side >= 44), `${width}×${height} ${item.selector} stays at least 44px`);
      const leftHand = ['#stuntToggle','[data-hud="flare"]'].includes(item.selector);
      assert.equal(item.centerX < width / 2, leftHand, item.selector + ' thumb zone');
      if (item.selector !== '#gunFire') assert.ok(hit[0].size[0] >= item.size[0] + 12, 'primary fire is largest');
    }
    assert.equal(await page.locator('#clubInputHints').isVisible(), false);
    layouts.push({ width,height,hit });
  }
  const safeLayouts = [];
  for (const [width,height,manual] of [[320,568,false],[568,320,false],[390,844,true],[844,390,true]]) {
    await page.setViewportSize({width,height});
    if (manual) await page.locator('#wide').tap();
    const controls = await page.evaluate(async selectors => {
      document.body.style.setProperty('--stage-safe-left','28px');
      document.body.style.setProperty('--stage-safe-right','16px');
      document.body.style.setProperty('--stage-safe-bottom','20px');
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
      return [...document.querySelectorAll([...selectors,'#joystick','.viewTools button','#toolsMenu summary','#clubCombatRead','#clubScore'].join(','))]
        .filter(node => node.offsetWidth).map(node => {
          const rect = node.getBoundingClientRect();
          const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
          const readout = node.id === 'clubCombatRead';
          return { id: node.id || node.dataset.hud, readout, hit: node.contains(hit), above:hit?.id || hit?.closest('button')?.dataset.hud, rect: rect.toJSON() };
        });
    }, targets);
    for (const a of controls) {
      if (!a.readout) assert.ok(a.hit, `${width}×${height} manual=${manual} ${a.id} covered by ${a.above}`);
      assert.ok(a.rect.left >= 0 && a.rect.top >= 0 && a.rect.right <= width && a.rect.bottom <= height);
      for (const b of controls.filter(b => b !== a))
        assert.ok(a.rect.right <= b.rect.left || a.rect.left >= b.rect.right ||
          a.rect.bottom <= b.rect.top || a.rect.top >= b.rect.bottom, a.id + ' overlaps ' + b.id);
    }
    safeLayouts.push({width,height,manual,controls});
    await page.evaluate(() => {
      for (const side of ['left','right','bottom']) document.body.style.removeProperty('--stage-safe-' + side);
    });
    if (manual) await page.locator('#wide').tap();
  }
  await page.evaluate(async () => {
    document.body.classList.remove('club-active');
    document.getElementById('clubHud').hidden = true;
    for (const button of document.querySelectorAll('#clubCombatControls [data-hud]')) button.hidden = true;
    const { keys } = await import('/src/simulation/flight-context.js');
    const { horizontalInput } = await import('/src/ui/joystick.js');
    window.flightInput = () => ({ roll: horizontalInput(), gun: keys.has('TouchGun'), boost: keys.has('ShiftLeft') });
  });
  await page.setViewportSize({ width: 844,height: 390 });
  assert.equal(await page.locator('#controlHints').isVisible(),false);
  const cruise = page.locator('#modeBtn');
  assert.ok((await cruise.boundingBox()).y < 390 / 3);
  await cruise.tap();
  assert.equal(await cruise.getAttribute('data-mode'),'manual');
  await cruise.tap();
  assert.equal(await cruise.getAttribute('data-mode'),'autopilot');
  const point = async (id, offset = 0) => {
    const rect = await page.locator(id).boundingBox();
    return { x: Math.floor(rect.x + rect.width / 2 + offset), y: Math.floor(rect.y + rect.height / 2), radiusX: 2, radiusY: 2 };
  };
  const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  const stick = { ...await point('#joystick'), id: 1 };
  const gun = { ...await point('#gunFire'), id: 2 };
  await touch('touchStart', [stick]);
  stick.x += 32;
  await touch('touchMove', [stick]);
  await touch('touchStart', [stick, gun]);
  await page.waitForFunction(() => flightInput().roll > .2 && flightInput().gun);
  await page.setViewportSize({ width: 390,height: 844 });
  await page.waitForFunction(() => !flightInput().roll && !flightInput().gun && !flightInput().boost);
  await touch('touchEnd', []);
  const boost = { ...await point('#boost'), id: 3 };
  await touch('touchStart', [boost]);
  await page.waitForFunction(() => flightInput().boost);
  await touch('touchEnd', []);
  await page.waitForFunction(() => !flightInput().boost);

  await page.evaluate(async () => {
    const { ClubPanel } = await import('/src/club/client/panels.js');
    const { ClubHud } = await import('/src/club/client/hud.js');
    const { camera } = await import('/src/core/renderer.js');
    const { openSettings } = await import('/src/club/input-settings.js');
    const { requestPilotName } = await import('/src/club/personal/naming.js');
    const { modelView } = await import('/src/ui/gallery.js');
    const { openPhoto } = await import('/src/ui/photo.js');
    document.getElementById('clubPanel').remove();
    document.getElementById('clubHud').remove();
    const panel = new ClubPanel({});
    const hud = new ClubHud(() => {});
    const member = { id:'a', name:'测试飞行员', team:'red', ready:true, connected:true, kills:0, deaths:0, assists:0 };
    const room = { id:'ABCDEF', hostId:'a', name:'测试房间', phase:'waiting', members:[member], settings:{ mode:'team', showWeapons:true, zone:'coast', capacity:4, duration:600, killTarget:20 }, result:{ winner:'draw', score:{ red:0,blue:0 }, duration:120, reason:'time', players:[member] } };
    window.fillPanel = view => {
      switch (view) {
        case 'home': document.getElementById('clubEntry').click(); break;
        case 'settings': openSettings(); break;
        case 'naming': void requestPilotName({ edit:true }); break;
        case 'reset': modelView(true); document.getElementById('resetPilot').click(); break;
        case 'wardrobe': modelView(true); break;
        case 'photo': openPhoto(); break;
        case 'lobby': panel.lobby({ endpoint:'ws://127.0.0.1:5555/ws', mode:'lan', name:'测试飞行员' }); break;
        case 'briefing': panel.waiting(room, 'a', () => null); break;
        case 'match': panel.match(room,[{ ...member, alive:true }],'a'); break;
        case 'results': panel.results(room,'a',room.result); break;
        case 'reconnect': panel.reconnect(); break;
        case 'navDialog': document.getElementById('regionShortcut').click(); break;
        default: document.getElementById(view).showModal();
      }
    };
    window.closeFixture = () => {
      for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
      modelView(false);
      if (!document.getElementById('photoUI').hidden) document.getElementById('photoBack').click();
    };
    window.showFixtureHud = () => hud.update({ snapshot:{ players:[member] },room,self:{...member,alive:true,flare:1,hp:100}, now:0, rtt:1, canFly:true });
    window.showFullScoreboard = async () => {
      const {updatePilotProfile} = await import('/src/club/personal/profile.js');
      updatePilotProfile({ typography:{scale:1.3,spacing:2,face:'mono'} });
      const players = Array.from({length:8},(_,i)=>({...member,id:String(i),name:'航区试飞飞行员'+i,team:i%2?'blue':'red',alive:true,kills:12-i,deaths:i}));
      hud.holdScore('fixture',true);
      hud.update({snapshot:{players,score:{red:42,blue:37}},room,self:players[2],now:0,canFly:true});
    };
    window.setFixtureFlightState = (alive, alternatives) => {
      const self = { ...member, alive, flare:1,hp:100 };
      const teammates = Array.from({length:alternatives}, (_,i) => ({ ...member, id:`wing-${i}`, name:`僚机${i}`, alive:true }));
      const players = [self, ...teammates];
      hud.update({ snapshot:{players},room,self,now:0,rtt:1,canFly:alive,watched:teammates[0],alternatives });
      panel.matchStats(players,room,'a',{alive,alternatives});
    };
    window.showFixtureRadar = () => {
      document.body.classList.add('club-active');
      const testCamera = camera.clone();
      testCamera.position.set(0,0,0);
      testCamera.lookAt(0,0,-1);
      testCamera.aspect = innerWidth / innerHeight;
      testCamera.updateProjectionMatrix();
      testCamera.updateMatrixWorld();
      const Vector3 = testCamera.position.constructor;
      const enemies = [-1,1].flatMap(x => [-1,1].map(y => ({ id:`${x}/${y}`, name:'敌队边缘位置', position:new Vector3(36*x,100*y,-115), alive:true, team:'blue' })));
      hud.radar(enemies,{ id:'a', team:'red', position:new Vector3() },testCamera,'team',null,true);
    };
    window.testPad = { index:0, connected:false, mapping:'standard', axes:[0,0,0,0], buttons:Array.from({length:17},()=>({pressed:false,value:0})) };
    Object.defineProperty(navigator,'getGamepads',{ value:() => [testPad.connected ? testPad : null] });
  });
  await page.evaluate(() => { showFixtureHud(); fillPanel('match'); testPad.connected = true; testPad.axes[0] = .16; });
  await page.waitForTimeout(180);
  const device = async choice => {
    await page.locator(`#clubInputHints[data-device="${choice}"]`).waitFor({ state:'attached' });
    await page.locator(`#clubMatchInput[data-device="${choice}"]`).waitFor({ state:'attached' });
    assert.equal(await page.locator('#clubMatchInput p:not([hidden])').count(),1);
    assert.equal(await page.locator('#clubMatchInput').isVisible(), false);
    assert.equal(await page.locator('#clubInputHints').isVisible(), false);
  };
  await device('touch');
  await page.keyboard.press('q');
  await device('keyboard');
  await page.evaluate(() => { testPad.axes[0] = .64; });
  await device('gamepad');
  await page.mouse.move(97,145);
  await device('keyboard');
  await page.waitForTimeout(150);
  await device('keyboard');
  await page.evaluate(() => { testPad.axes[0] = 0; testPad.buttons[7] = { pressed:true,value:1 }; });
  await device('gamepad');
  await page.evaluate(() => { testPad.connected = false; });
  await device('keyboard');
  const name = await point('#clubPanelTitle');
  await touch('touchStart',[{...name,id:4}]);
  await touch('touchEnd',[]);
  await device('touch');
  const spectator = [];
  async function spectatorHints(device, keys) {
    for (const alternatives of [0,1,2]) {
      await page.evaluate(count => setFixtureFlightState(false,count), alternatives);
      const hints = await Promise.all([page.locator('#clubInputHints').textContent(),page.locator('#clubMatchInput p:not([hidden])').textContent()]);
      for (const text of hints) {
        assert.match(text, alternatives ? /观战队友.*等待自动复飞/ : /航区观察镜头.*等待自动复飞/);
        assert.doesNotMatch(text,/驾驶|加速|机枪|导弹|飞行杆/);
        if (alternatives > 1) assert.match(text,keys);
        else assert.doesNotMatch(text,/切换队友/);
      }
      spectator.push({device,alternatives,hints});
    }
    await page.evaluate(() => setFixtureFlightState(true,0));
    for (const locator of ['#clubInputHints','#clubMatchInput p:not([hidden])']) assert.match(await page.locator(locator).textContent(),/加速/);
  }
  await spectatorHints('touch',/观战箭头.*切换队友/);
  await page.keyboard.press('q');
  await device('keyboard');
  await spectatorHints('keyboard',/\[.*\].*切换队友/);
  await page.evaluate(() => { testPad.connected = true; testPad.axes[0] = 0; testPad.buttons[7] = {pressed:false,value:0}; });
  await page.waitForTimeout(100);
  await page.evaluate(() => { testPad.axes[0] = .64; });
  await device('gamepad');
  await spectatorHints('gamepad',/LB\/L1.*RB\/R1.*切换队友/);
  await page.evaluate(() => { testPad.connected = false; });
  await page.evaluate(() => closeFixture());

  const views = Object.entries({ home:'clubHome', settings:'clubSettings', naming:'pilotNameDialog', reset:'resetPilotDialog', wardrobe:'modelBar', photo:'photoUI', lobby:'clubPanel', briefing:'clubPanel', match:'clubPanel', results:'clubPanel', reconnect:'clubPanel', navDialog:'navDialog', guide:'guide', stuntWheel:'stuntWheel' });
  const panels = [];
  for (const [width,height,turn] of [[360,640,0],[667,375,0],[390,844,1],[844,390,-1]]) {
    await page.setViewportSize({ width,height });
    await page.waitForFunction(() => !document.body.classList.contains('simLandscape') && !document.body.classList.contains('simPortrait'));
    if (turn) await page.locator('#wide').tap();
    for (const [view,id] of views) {
      await page.evaluate(view => fillPanel(view),view);
      const panel = page.locator(`#${id}`);
      const measured = await panel.evaluate(element => {
        const rect = element.getBoundingClientRect();
        const actual = element.tagName === 'DIALOG' ? element : element.closest('main');
        const rotation = new DOMMatrixReadOnly(getComputedStyle(actual).transform);
        return { rect:[rect.left,rect.top,rect.right,rect.bottom], rotation: Math.round(rotation.b), width:element.clientWidth, scrollWidth:element.scrollWidth };
      });
      const [x1,y1,x2,y2] = measured.rect;
      assert.ok(x2 > x1 && y2 > y1 && x1 >= -.5 && y1 >= -.5 && x2 <= width+.5 && y2 <= height+.5,`${view} ${width}×${height}, turn ${turn}: ${measured.rect}`);
      assert.equal(measured.rotation,turn,`${view} follows effective stage direction`);
      if (['lobby','results','match'].includes(view)) await page.screenshot({ path:`${output}/${view}-${width}x${height}-${turn}.png` });
      panels.push({view,width,height,turn,...measured});
      await page.evaluate(() => closeFixture());
    }
    if (turn) await page.locator('#wide').tap();
  }
  await page.setViewportSize({ width:390,height:844 });
  await page.locator('#wide').tap();
  await page.evaluate(() => { fillPanel('match'); document.querySelector('#clubPanel').dataset.rotationProbe = 'kept'; });
  await page.setViewportSize({ width:844,height:390 });
  await page.waitForFunction(() => !document.body.classList.contains('simLandscape'));
  const openMenu = page.locator('#clubPanel[open][data-rotation-probe="kept"]');
  assert.equal(await openMenu.locator('#clubPanelTitle').textContent(), '对局菜单');
  assert.equal(await openMenu.evaluate(node => getComputedStyle(node).transform), 'none');
  await page.evaluate(() => closeFixture());
  const radar = [];
  for (const [width,height] of [[667,375],[390,844]]) {
    await page.setViewportSize({ width,height });
    const readings = await page.evaluate(() => {
      showFixtureRadar();
      const top = document.querySelector('.club-hud-ribbon').getBoundingClientRect().bottom;
      const bottom = Math.min(...[...document.querySelectorAll('#joystick,#clubCombatControls>button,#clubCombatRead,#clubInputHints')].filter(node => node.offsetHeight).map(node => node.getBoundingClientRect().top));
      const markers = [...document.querySelectorAll('#clubMarkers .club-aircraft-marker')].map(node => {
        const rect = node.getBoundingClientRect();
        return { text:node.textContent, bounds:[rect.left,rect.top,rect.right,rect.bottom] };
      });
      return { top,bottom,markers };
    });
    assert.equal(readings.markers.length,4);
    assert.ok(readings.markers.some(marker => marker.text.endsWith('↓')) && readings.markers.some(marker => marker.text.endsWith('↑')));
    for (const {bounds:[left,top,right,bottom]} of readings.markers) {
      assert.ok(left >= 0 && right <= width && top >= readings.top && bottom <= readings.bottom, `${width}×${height} clear radar range: ${[left,top,right,bottom]}, ${readings.top}–${readings.bottom}`);
    }
    radar.push({width,height,...readings});
    await page.screenshot({ path:`${output}/radar-${width}x${height}.png` });
  }
  const fullRosters=[];
  for (const [width,height] of [[320,568],[568,320]]) {
    await page.setViewportSize({width,height});
    await page.evaluate(()=>showFullScoreboard());
    const data=await page.locator('#clubScoreboard').evaluate(node=>{
      const rect=node.getBoundingClientRect();
      const rows=node.querySelectorAll('tbody tr');
      node.scrollTop=node.scrollHeight;
      return {rows:rows.length, width:node.clientWidth,contentWidth:node.scrollWidth,bounds:[rect.left,rect.top,rect.right,rect.bottom],
        lastVisible:rows[rows.length-1].getBoundingClientRect().bottom<=rect.bottom+1};
    });
    assert.ok(data.rows===8 && data.width>=data.contentWidth-1 && data.lastVisible,JSON.stringify(data));
    assert.ok(data.bounds[0]>=0 && data.bounds[1]>=0 && data.bounds[2]<=width && data.bounds[3]<=height);
    fullRosters.push(data);
  }
  await writeFile(`${output}/layouts.json`, JSON.stringify({ layouts, safeLayouts, panels, radar, spectator, fullRosters, dualTouch:true, rotationReleased:true, deviceTransitions:true, openMenuSurvivedRotation:true }, null, 2));
  assert.deepEqual(errors, []);
  console.log(`Passed ${layouts.length * targets.length * 5} control hit points, ${panels.length} panel / orientation combinations, coordinated touch, rotation release, and live input hints.`);
} finally {
  await browser.close();
  await vite.close();
}
