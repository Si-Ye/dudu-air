export async function controlsAndEffects({ step, ev, tap, key, snap, check, send }) {
  await step(4);
  const find = (n) => 'scenes[0].getObjectByName(' + JSON.stringify(n) + ')';
  await ev(
    'window.att=()=>{let m=r().matrix.elements;return {roll:Math.atan2(-m[9],m[5])*180/Math.PI,pitch:Math.asin(m[1])*180/Math.PI,hdg:Math.atan2(m[2],m[0])*180/Math.PI}}',
  );
  await snap('desktop.jpg');
  await ev('modeBtn.click()');
  await step(4);
  const level = async (x = 0, y = 150, z = 80) => {
    await ev('r().rotation.set(0,0,0);r().position.set(' + [x, y, z].join(',') + ')');
    await step(1);
  };
  await level();
  await key('KeyW');
  await step(10);
  await key('KeyW', false);
  let a = await ev('att()');
  check(a.pitch < -17, 'W pushes nose down ' + a.pitch);
  await step(14);
  await level();
  await key('KeyS');
  await step(10);
  await key('KeyS', false);
  a = await ev('att()');
  check(a.pitch > 17, 'S pulls nose up');
  await step(14);
  await level();
  await key('KeyD');
  await step(9);
  await key('KeyD', false);
  await step(15);
  a = await ev('att()');
  check(a.roll > 43 && a.hdg > 3, 'right stick produces right bank and gradual turn');
  await step(12);
  let b = await ev('att()');
  check(
    Math.abs(b.roll - a.roll) < 9 && b.hdg > a.hdg + 2,
    'bank and heading continue after centering',
  );
  await key('KeyA');
  await step(9);
  await key('KeyA', false);
  await step(12);
  check(Math.abs((await ev('att()')).roll) < 18, 'opposite stick rolls wings toward level');
  await level();
  await key('KeyA');
  await step(10);
  await key('KeyA', false);
  await step(12);
  a = await ev('att()');
  check(a.roll < -44 && a.hdg < -2, 'left bank and turn');
  await level();
  await ev("r().rotation.set(Math.PI,0,0,'YZX')");
  await key('KeyS');
  await step(8);
  await key('KeyS', false);
  check((await ev('att()')).pitch < -9, 'inverted pull is body relative');
  await step(20);
  const dims = (width, height) =>
    send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: true,
    });
  const rect = (sel) =>
    ev(
      '(()=>{const b=document.querySelector(' +
        JSON.stringify(sel) +
        ').getBoundingClientRect();return {x:b.x+b.width/2,y:b.y+b.height/2,w:b.width,h:b.height}})()',
    );
  const touch = (type, touchPoints) => send('Input.dispatchTouchEvent', { type, touchPoints });
  const p = (r, id, x = 0, y = 0) => ({ x: r.x + x, y: r.y + y, id });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  for (const [width, height, rot] of [
    [390, 844, false],
    [844, 390, false],
    [390, 844, true],
  ]) {
    await dims(width, height);
    await step(3);
    if (rot) {
      await ev("document.querySelector('#toolsMenu').open=true;wide.click()");
      await step(3);
    }
    await level();
    const j = await rect('#joystick'),
      b = await rect('#boost');
    const mid = p(j, 1),
      tgt = p(j, 1, rot ? -j.w*.30 : j.w*.1, rot ? j.w*.1 : j.w*.30);
    await touch('touchStart', [mid]);
    await touch('touchMove', [tgt]);
    await touch('touchStart', [tgt, p(b, 2)]);
    let state = await step(13);
    a = await ev('att()');
    check(
      a.pitch > 14 && a.roll > 5 && state.spd > 420,
      'touch aft-right + boost ' + width + ' ' + rot,
    );
    await touch('touchEnd', []);
    await step(19);
    await level();
    await touch('touchStart', [mid]);
    await touch('touchMove', [p(j, 1, rot ? j.w*.31 : 0, rot ? 0 : -j.w*.31)]);
    await step(12);
    check((await ev('att()')).pitch < -15, 'touch forward pitch ' + width + ' ' + rot);
    await touch('touchCancel', []);
    await step(15);
    await tap('KeyF');
    await level();
    await step(5);
    await snap(rot ? 'rotated.jpg' : width > height ? 'landscape.jpg' : 'portrait.jpg');
    check(
      await ev(
        `(() => {
          const stick = document.querySelector('#joystick');
          const box = stick.getBoundingClientRect();
          const center = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
          const controls = [...document.querySelectorAll('.commands button')].filter(button => button.offsetWidth);
          return document.body.classList.contains('cockpit') && stick.contains(center) && controls.length > 0 &&
            controls.every(button => {
              const r = button.getBoundingClientRect();
              return r.left >= box.right || r.right <= box.left || r.top >= box.bottom || r.bottom <= box.top;
            });
        })()`,
      ),
      'cockpit touch regions clear',
    );
    await tap('KeyF');
    if (rot) {
      await ev('toolsMenu.open=true;wide.click()');
      await step(2);
    }
  }
  await send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await dims(1180, 790);
  await step(3);
  await level(0, 3, 110);
  await key('KeyW');
  let state;
  for (let i = 0; i < 60; i++) {
    state = await step(1);
    if (state.mode === '飞机失事') break;
  }
  await key('KeyW', false);
  check(state.phase === '飞机入海', 'first impact water');
  await step(6);
  const drops = find('弹道水滴'),
    rings = find('水滴落点'),
    sheet = find('撕裂浪冠');
  check(
    await ev(drops + '.count>100 && ' + sheet + '.visible'),
    'water sheet and distinct droplets',
  );
  await snap('splash.jpg');
  await step(19);
  check(
    (await ev(rings + '.count>0')) && !(await ev(sheet + '.visible')),
    'droplet re-entry with expanding ripples',
  );
  await snap('rings.jpg');
  await step(65);
  check(!(await step(1)).hit, 'water effects finish');
  await tap('KeyR');
  await step(4);
  await ev(
    "{const cloud=scenes[0].getObjectByName('积云与尾流'),m=r().matrix.clone();cloud.getMatrixAt(3,m);r().position.set(m.elements[12]-7,m.elements[13],m.elements[14]);r().rotation.set(0,0,0)}",
  );
  await step(20);
  const wisps = find('被翼尖卷走的云絮'),
    cloud = find('积云与尾流');
  check(await ev(wisps + '.geometry.instanceCount>6'), 'cloud fragments strip off along path');
  await snap('cloud.jpg');
  await ev('r().position.y=66');
  await step(24);
  check(
    await ev(
      wisps +
        '.geometry.instanceCount>0 && ' +
        cloud +
        ".geometry.getAttribute('wakeMask').array.some(x=>x>0)",
    ),
    'displaced cloud persists after exit',
  );
  await step(216);
  check(await ev(wisps + '.geometry.instanceCount===0'), 'detached wisps dissipate');
  await level(75, 4.5, -25);
  for (let i = 0; i < 75; i++) {
    state = await step(1);
    if (state.mode === '飞机失事') break;
  }
  check(
    state.phase === '撞山坠毁' && (await ev(drops + '.visible===false')),
    'land impact without water geometry',
  );
  await tap('KeyR');
  await step(3);
  await tap('KeyE');
  await step(36);
  check((await step(1)).mode === '降落伞滑翔', 'parachute');
  const actor = find('跳伞飞行员');
  await ev(actor + '.position.set(0,.65,90)');
  await step(12);
  check((await step(1)).mode === '水面划行', 'water landing');
  const before = await ev(actor + '.position.z');
  await key('KeyW');
  await step(25);
  await key('KeyW', false);
  check((await ev(actor + '.position.z')) < before - 1, 'W moves forward on water');
  await tap('KeyR');
  await step(3);
  await tap('Digit2');
  check((await step(1)).mode === '特技执行中', 'stunts available');
  await ev("toolsMenu.open=true;document.getElementById('help').click()");
  check(await ev("guide.open && [...guide.querySelectorAll('dt')].some(term => term.textContent === '低头 / 抬头')"),
    'menu opens flight controls help');
  await ev('guide.close();toolsMenu.open=true;model.click()');
  await step(2);
  check((await step(1)).model, 'model viewer accessible');
  await ev('backModel.click()');
}
