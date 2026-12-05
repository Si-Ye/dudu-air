export async function coastAndMovement({ step, ev, tap, key, snap, check, send }) {
  await step(4);
  const obj = (n) => 'scenes[0].getObjectByName(' + JSON.stringify(n) + ')';
  const see = async (name, expr) => {
    check(await ev(expr), name);
  };
  const rig = 'r()',
    person = obj('跳伞飞行员'),
    kit = obj('可解脱降落伞包'),
    lift = obj('直立四肢');
  await see(
    'original piers, cargo ships, rocky stacks and ice remain with the observatory fleet',
    "scenes[0].getObjectsByProperty('name','木栈码头').length===4 && scenes[0].getObjectsByProperty('name','集装箱轮船').length===3 && scenes[0].getObjectsByProperty('name','浮冰带').length===2",
  );
  await snap('harbor.jpg');
  await ev('modeBtn.click();toolsMenu.open=true;regionShortcut.click()');
  check(await ev('navDialog.open'), 'route menu');
  await ev('document.querySelectorAll(".chartPin")[1].click();setRoute.click()');
  await step(6);
  await see('route to tropics', "routeRead.textContent.includes('椰影环礁')&&!routeRead.hidden");
  await ev('r().rotation.set(0,0,0);r().position.set(0,53,0)');
  await key('ShiftLeft');
  await step(225);
  await key('ShiftLeft', false);
  check(
    await ev("regionNow.textContent==='椰影环礁' && r().position.x>269"),
    'continuous flight from harbor to tropics',
  );
  await snap('tropics.jpg');
  for (const [x, y, z, zone, file] of [
    [575, 47, -160, '霜杉峡湾', 'fjord'],
    [-331, 32, 44, '赭岩海峡', 'mesa'],
    [-662, 65, -287, '星岬天文港', 'observatory'],
  ]) {
    await ev('r().position.set(' + [x, y, z].join(',') + ');r().rotation.set(0,0,0)');
    await step(7);
    check((await ev('regionNow.textContent')) === zone, 'climate ' + zone);
    await snap(file + '.jpg');
  }
  await ev('r().position.set(0,30,12)');
  await step(3);
  await tap('KeyE');
  await step(28);
  await tap('KeyC');
  await step(14);
  await see(
    'standing chute, stowed seated legs and visible harness',
    lift + '.visible && ' + kit + '.visible && !' + obj('坐姿后肢') + '.visible',
  );
  await snap('new-chute.jpg');
  const pierPoint = (x, y, z) => ev(
    "(()=>{const p=scenes[0].getObjectByName('木栈码头');return p.localToWorld(r().position.clone().set(" +
    [x, y, z].join(',') + ')).toArray()})()',
  );
  const touchdown = await pierPoint(-1.5, 2.05, 13.1);
  await ev(person + '.position.set(' + touchdown.join(',') + ')');
  await step(12);
  const landing = await step(1);
  check(landing.mode === '陆地行走',
    'land after chute (' + landing.mode + ', ' + await ev(person + '.position.toArray().join(",")') + ')');
  await see('discard pack on land', '!' + kit + '.visible && ' + lift + '.visible');
  await ev(
    "window.soles=()=>{const vec=r().position.clone();return ['左脚掌','右脚掌'].map(n=>scenes[0].getObjectByName(n).getWorldPosition(vec).toArray())}",
  );
  const pier = await pierPoint(-3.3, 1.85, 13.1);
  await ev(person + '.position.set(' + pier.join(',') + ')');
  await step(16);
  await send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: 520,
    y: 320,
    button: 'left',
    buttons: 1,
    clickCount: 1,
  });
  await send('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: 587.5,
    y: 320,
    button: 'left',
    buttons: 1,
  });
  await send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: 587.5,
    y: 320,
    button: 'left',
  });
  await key('KeyD');
  let positions = [];
  for (let i = 0; i < 24; i++) {
    await step(1);
    positions.push(await ev('soles()'));
  }
  await key('KeyD', false);
  let leftHeld = 0,
    rightHeld = 0,
    swings = 0;
  for (let i = 1; i < positions.length; i++) {
    const motion = [0, 1].map((j) =>
      Math.hypot(
        positions[i][j][0] - positions[i - 1][j][0],
        positions[i][j][2] - positions[i - 1][j][2],
      ),
    );
    if (motion[0] < 0.002 && motion[1] > 0.03) leftHeld++;
    if (motion[1] < 0.002 && motion[0] > 0.03) rightHeld++;
    if (Math.max(...motion) > 0.07) swings++;
  }
  check(
    leftHeld > 1 && rightHeld > 1 && swings > 4,
    'alternating planted feet with actual swing ' + [leftHeld, rightHeld, swings],
  );
  await step(12);
  await snap('new-walk.jpg');
  await ev(person + '.position.set(14,.2,80)');
  await step(12);
  check((await step(1)).mode === '水面划行', 'shore transition to water');
  await tap('KeyR');
  await step(4);
  await see(
    'cockpit seated restored',
    '!' + lift + '.visible && !' + kit + '.visible && ' + obj('坐姿后肢') + '.visible',
  );
  await tap('KeyM');
  await step(2);
  check((await step(1)).model, 'display model survives');
  await tap('KeyM');
}
