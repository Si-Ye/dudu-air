import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createServer } from 'vite';
import { launchBrowser } from './browser.mjs';
import { MAP_DEPTH, MAP_WIDTH } from '../src/club/shared/world.js';

let server, browser, page;

before(async () => {
  server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
  await server.listen();
  browser = await launchBrowser();
  page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
  await page.addInitScript(() => { window.requestAnimationFrame = () => 0; });
  await page.goto(server.resolvedUrls.local[0]);
});

after(async () => {
  await browser?.close();
  await server?.close();
});

const fjord = [648, 35, -106];
const repeatedFjord = [fjord[0] + MAP_WIDTH, fjord[1], fjord[2] - MAP_DEPTH];
for (const [name, position, heading, boost = false] of [
  ['harbor', [30, 23, -25], 0],
  ['atoll', [352, 24, 130], Math.PI / 2],
  ['fjord', fjord, Math.PI / 2],
  ['mesa', [-324, 26, 58], Math.PI / 2],
  ['repeated fjord', repeatedFjord, Math.PI / 2],
  ['boosted fjord', fjord, Math.PI / 2, true],
]) {
  test(`the automatic show clears terrain and keeps moving smoothly at ${name}`, async () => {
    const run = await page.evaluate(async ({ position, heading, boost }) => {
      const { beginAct, updateFlight } = await import('/src/simulation/flight.js');
      const { keys } = await import('/src/simulation/flight-context.js');
      const { contact, groundAt } = await import('/src/world/collision.js');
      const { placeMap } = await import('/src/world/harbors.js');
      const { rig } = await import('/src/models/aircraft.js');
      const { flightState: state } = await import('/src/state/session.js');
      const { CRUISE: cruise } = await import('/src/club/shared/flight.js');
      Object.assign(state, { mode: 'manual', clock: 0, mult: 1, airspeed: cruise });
      rig.position.set(...position);
      rig.rotation.set(0, heading, 0, 'YZX');
      keys.clear();
      if (boost) keys.add('ShiftLeft');
      beginAct(0, true);
      const old = rig.position.clone(), q = rig.quaternion.clone(),
        beforeVelocity = old.clone(), velocity = old.clone();
      const acts = new Set();
      const dt = 1 / 60;
      let collision, peak = position[1], minimumClearance = Infinity;
      let rotationStep = 0, speedStep = 0, earlyRise;
      for (let frame = 0; frame < 75 / dt; frame++) {
        if (frame === 16 / dt) keys.delete('ShiftLeft');
        state.clock += dt;
        old.copy(rig.position);
        q.copy(rig.quaternion);
        updateFlight(dt);
        placeMap(rig.position, state.clock);
        const hit = contact(old, q);
        velocity.subVectors(rig.position, old).multiplyScalar(1 / dt);
        if (frame) speedStep = Math.max(speedStep, velocity.distanceTo(beforeVelocity));
        beforeVelocity.copy(velocity);
        if (frame === 90) earlyRise = rig.position.y - position[1];
        if (hit) {
          collision = { at: +state.clock.toFixed(2), pos: rig.position.toArray(), act: state.act, label: hit.label };
          break;
        }
        acts.add(state.act);
        peak = Math.max(peak, rig.position.y);
        minimumClearance = Math.min(minimumClearance, rig.position.y - groundAt(rig.position.x, rig.position.z));
        rotationStep = Math.max(rotationStep, q.angleTo(rig.quaternion));
      }
      return { collision, acts: [...acts], peak, minimumClearance, rotationStep, speedStep, earlyRise };
    }, { position, heading, boost });
    assert.equal(run.collision, undefined, JSON.stringify(run));
    assert.equal(run.acts.length, 6, JSON.stringify(run));
    assert.ok(run.minimumClearance > 5, JSON.stringify(run));
    assert.ok(run.rotationStep < .15, JSON.stringify(run));
    assert.ok(run.speedStep < (boost ? 1.5 : .9), JSON.stringify(run));
    assert.ok(run.peak > position[1] + 12, JSON.stringify(run));
    assert.ok(run.earlyRise > 3, JSON.stringify(run));
    console.log(name, JSON.stringify(run));
  });
}

test('wingtip, belly and nose can skim water while the majority of the fuselage stays above it', async () => {
  const { skim, submerged, solid } = await page.evaluate(async () => {
    const { contact } = await import('/src/world/collision.js');
    const { placeMap } = await import('/src/world/harbors.js');
    const { rig } = await import('/src/models/aircraft.js');
    const probe = (from, to, roll = 0, pitch = 0) => {
      const old = rig.position.clone().set(...from);
      rig.position.set(...to);
      rig.rotation.set(roll, 0, pitch, 'YZX');
      placeMap(rig.position, 0);
      const hit = contact(old, rig.quaternion);
      return hit && { t: hit.t, water: hit.water, height: hit.point.y, label: hit.label };
    };
    return {
      skim: [
        probe([0, 2.5, 110], [1, 2.5, 110], Math.PI / 3),
        probe([0, .42, 110], [1, .31, 110]),
        probe([0, .9, 110], [1, .7, 110], 0, -.35),
        probe([0, 1.1, 110], [1, .75, 110], Math.PI),
      ],
      submerged: [0, Math.PI / 2, Math.PI].map(roll => probe([0, .42, 110], [1, -.8, 110], roll)),
      solid: [
        probe([54, 4.5, -25], [90, 4.5, -25]),
        probe([-44, 1, -34], [-31, 1, -34]),
        probe([-36, 27, -60], [-36, 12, -60]),
      ],
    };
  });
  assert.deepEqual(skim, [null, null, null, null]);
  for (const hit of submerged) {
    assert.ok(hit?.water && hit.t > .38 && hit.t < .85 && hit.height === 0, JSON.stringify(hit));
  }
  for (const hit of solid) assert.equal(hit?.water, false, JSON.stringify(solid));
  assert.equal(solid[1].label, '撞船失事');
  assert.equal(solid[2].label, '撞击灯塔');
});

test('autopilot holds a heading, crosses a ridge, follows a wrapped waypoint and accepts takeover', async () => {
  const result = await page.evaluate(async () => {
    const { updateFlight, engageAutopilot } = await import('/src/simulation/flight.js');
    const { actionKey } = await import('/src/ui/controls.js');
    const { flightState: state, navigationState: nav } = await import('/src/state/session.js');
    const { rig } = await import('/src/models/aircraft.js');
    const { contact, groundAt } = await import('/src/world/collision.js');
    const { placeMap } = await import('/src/world/harbors.js');
    const { CRUISE: cruise } = await import('/src/club/shared/flight.js');
    const { keys } = await import('/src/simulation/flight-context.js');
    const { mapDepth, mapWidth, regions, worldDelta } = await import('/src/world/regions.js');
    const { ISLAND_SPECS } = await import('/src/club/shared/terrain.js');
    document.getElementById('clubHome').close();
    function enter(pos,heading) {
      Object.assign(state,{ mode:'manual', playing:true, clock:0, mult:1, airspeed:cruise });
      keys.clear(); nav.destination=null; rig.position.set(...pos);rig.rotation.set(0,heading,0,'YZX');
      placeMap(rig.position,0); engageAutopilot();
    }
    function step(n) {
      const pos=rig.position.clone(),quat=rig.quaternion.clone();
      let peak=rig.position.y, clearance=Infinity, highestGround=0, collision=null;
      for(let i=0;i<n;i++) {
        state.clock+=1/60;pos.copy(rig.position);quat.copy(rig.quaternion);
        updateFlight(1/60);placeMap(rig.position,state.clock);
        const ground=groundAt(rig.position.x,rig.position.z);
        highestGround=Math.max(highestGround,ground);
        peak=Math.max(peak,rig.position.y);clearance=Math.min(clearance,rig.position.y-ground);
        const hit=contact(pos,quat);if(hit){collision=hit.label ?? (hit.water ? 'water' : 'terrain');break;}
      }
      return {end:rig.position.toArray(),peak,clearance,highestGround,collision,mode:state.mode};
    }
    enter([0,135,350],0);
    const straight=step(600);
    const [ridgeX,ridgeZ,,ridgeDepth] = ISLAND_SPECS.find(([, , , , height, biome]) => height === 144 && biome === 2);
    const ridgeStartAltitude = 37;
    enter([ridgeX,ridgeStartAltitude,ridgeZ+ridgeDepth+50],Math.PI/2);
    const ridge=step(1080);
    const targetIndex = 2, target = regions[targetIndex];
    const westEdge = -mapWidth / 2;
    const start = [westEdge + 20, 42, target.z];
    enter(start, Math.PI);
    document.getElementById('regionShortcut').click();
    const choices=document.getElementById('regionChoices');choices.selectedIndex=targetIndex;choices.dispatchEvent(new Event('change'));
    document.getElementById('setRoute').click();
    const distance = Math.hypot(worldDelta(target.x - start[0], mapWidth), worldDelta(target.z - start[2], mapDepth));
    const travel=step(Math.ceil(distance / cruise * 60 * 1.35));
    const crossedMapSeam = travel.end[0] < westEdge;
    const arrived=nav.arrived?.index;
    actionKey('Digit2'); const stuntBlocked=state.mode==='autopilot';
    actionKey('KeyW');const takeover=state.mode;
    document.getElementById('restartFlight').click();
    return {straight,ridge,ridgeStartAltitude,travel,crossedMapSeam,arrived,stuntBlocked,takeover,relaunched:state.mode};
  });
  console.log('Automatic cruise',JSON.stringify(result));
  for(const run of [result.straight,result.ridge,result.travel]) {
    assert.equal(run.collision,null);assert.equal(run.mode,'autopilot');assert.ok(run.clearance>0);
  }
  assert.ok(result.straight.end[0]>95 && Math.abs(result.straight.end[2]-350)<3);
  assert.ok(result.ridge.highestGround>result.ridgeStartAltitude+10, JSON.stringify(result.ridge));
  assert.ok(result.ridge.peak>result.ridge.highestGround+5, JSON.stringify(result.ridge));
  assert.equal(result.crossedMapSeam,true);
  assert.equal(result.arrived,2);
  assert.ok(result.stuntBlocked);assert.equal(result.takeover,'manual');assert.equal(result.relaunched,'manual');
});
