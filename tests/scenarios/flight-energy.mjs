export async function flightEnergy({ step, ev, tap, key, snap, check }) {
  await step(4);
  await ev('modeBtn.click()');
  const named = (n) => 'scenes[0].getObjectByName(' + JSON.stringify(n) + ')';
  const pilot = named('跳伞飞行员');
  await ev('r().position.set(0,230,94);r().rotation.set(0,0,0)');
  await step(30);
  let start = await step(1);
  await key('KeyS');
  await step(17);
  await key('KeyS', false);
  let climb = await step(45);
  await ev('r().rotation.set(0,0,-.81)');
  let dive = await step(70);
  check(
    climb.spd < start.spd - 50 && dive.spd > start.spd + 50 && dive.alt < climb.alt,
    'same-throttle speed: level ' + start.spd + ' climb ' + climb.spd + ' dive ' + dive.spd,
  );
  await ev('r().position.set(0,160,84);r().rotation.set(0,0,0)');
  await step(130);
  await tap('Digit2');
  const loop = [];
  for (let i = 0; i < 46; i++) {
    const a = await step(4);
    loop.push([a.pos[1], a.spd, a.mode]);
    if (i > 4 && a.mode !== '特技执行中') break;
  }
  const top = loop.reduce((a, b) => (a[0] > b[0] ? a : b)),
    low = loop[0];
  check(top[0] - low[0] > 13 && top[1] < low[1] - 25, 'loop low ' + low[1] + ' top ' + top[1]);
  await ev(
    'r().position.set(0,160,0);r().rotation.set(0,0,0);toolsMenu.open=true;regionShortcut.click();document.querySelectorAll(".chartPin")[1].click();setRoute.click()',
  );
  await step(4);
  const getBearing = () =>
    ev("parseFloat(routeArrow.style.getPropertyValue('--bearing'))*180/Math.PI");
  const east = await getBearing();
  await ev("r().rotation.set(0,Math.PI/2,0,'YZX')");
  await step(6);
  const north = await getBearing();
  check(
    Math.abs(east) < 12 && north > 72 && north < 108,
    'navigation from east/north ' + east.toFixed(1) + ' / ' + north.toFixed(1),
  );
  await snap('nav.jpg');
  await ev(
    'r().position.set(40,160,0);r().rotation.set(0,0,0);toolsMenu.open=true;regionShortcut.click();clearRoute.click()',
  );
  await step(5);
  check(await ev('routeRead.hidden'), 'clear destination');
  await ev('r().position.set(0,385,250);r().rotation.set(0,0,0)');
  await key('ShiftLeft');
  await step(45);
  await key('KeyD');
  await key('KeyS');
  await step(6);
  // Compare two equal 3-step (50 ms) intervals. A 60 ms display frame can
  // legitimately contain either 3 or 4 fixed physics steps in V9.
  await ev('window.frameMs=50;window.prevJet=r().position.clone();window.preQ=r().quaternion.clone()');
  await step(1);
  await ev(
    'window.entry=r().position.clone();window.entryQ=r().quaternion.clone();window.vBefore=entry.clone().sub(prevJet)',
  );
  await tap('KeyE');
  await key('KeyS', false);
  await key('KeyD', false);
  await key('ShiftLeft', false);
  await step(1);
  check(
    await ev(
      'r().quaternion.angleTo(entryQ)<.13&&r().position.clone().sub(entry).distanceTo(vBefore)<.10',
    ),
    'ejection retains velocity vector and attitude',
  );
  await ev('window.frameMs=60');
  await tap('KeyC');
  check(await ev("camLabel.textContent==='追看弃机'"), 'look at abandoned aircraft');
  let far = false,
    impact = false;
  for (let i = 0; i < 45; i++) {
    const a = await step(12);
    if (await ev('r().visible&&r().position.distanceTo(' + pilot + '.position)>96')) far = true;
    if (a.hit) {
      impact = true;
      break;
    }
  }
  check(far && impact, 'jet remains visible beyond 95 units and impacts surface');
  check((await step(1)).mode === '降落伞滑翔', 'impact leaves pilot under chute');
  await snap('abandoned.jpg');
  await tap('KeyC');
  const wind = await ev(
    "(()=>{const flag=scenes[0].getObjectByName('港口风旗');return [Math.cos(flag.rotation.y),-Math.sin(flag.rotation.y)]})()",
  );
  await ev(pilot + '.position.set(-35,48,-47)');
  await step(45);
  const a = await ev(pilot + '.position.toArray()');
  await step(18);
  const b = await ev(pilot + '.position.toArray()');
  check(
    (b[0] - a[0]) * wind[0] + (b[2] - a[2]) * wind[1] > 0.2,
    'chute drifts downwind of harbor flag',
  );
  check(
    await ev(
      "scenes[0].getObjectsByProperty('name','港口风旗').length===4&&scenes[0].getObjectsByProperty('name','迎风船帆').length===4",
    ),
    'four wind flags and four flexible sails, including the observatory fleet',
  );
  await tap('KeyR');
  await step(2);
  check((await step(1)).mode === '手动驾驶', 'relaunch clears wreck');
}
