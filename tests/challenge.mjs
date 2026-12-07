import assert from 'node:assert/strict';
import { crossRing, gateAim, RingCourse } from '../src/simulation/ring-course.js';
import * as challengeState from '../src/state/challenge.js';
import { MAP_DEPTH, MAP_WIDTH, terrainHeight } from '../src/club/shared/world.js';
const seamX = MAP_WIDTH / 2, seamZ = MAP_DEPTH / 2;
const gate = (x=0,z=0) => ({center:[x,50,z],normal:[1,0,0],radius:7});
assert.equal(crossRing([-20,50,0],[20,50,0],gate()),.5,'high speed swept crossing');
assert.equal(crossRing([-20,57,0],[20,57,0],gate()),null,'edge is not a pass');
assert.equal(crossRing([20,50,0],[-20,50,0],gate()),null,'reverse does not count');
assert.equal(crossRing([-.2,50,-5],[.2,50,5],gate()),null,'a nearly sideways cut does not count');
assert.equal(crossRing([-5,50,-3],[5,50,3],gate()),.5,'a forward pass can be off-axis');
assert.equal(crossRing([0,50,0],[20,50,0],gate()),null,'starting on plane does not count twice');
assert.equal(crossRing([seamX-20,50,0],[20-seamX,50,0],gate(seamX)),.5,'map seam');
assert.equal(crossRing([MAP_WIDTH-20,50,MAP_DEPTH],[MAP_WIDTH+20,50,MAP_DEPTH],gate()),.5,'periodic gate image');
const slantedGate = {center:[0,50,seamZ],normal:[0,Math.SQRT1_2,Math.SQRT1_2],radius:7};
assert.equal(crossRing([0,47,seamZ-3],[0,53,3-seamZ],slantedGate),.5,'climbing gate through the north/south seam');
assert.equal(crossRing([0,53,3-seamZ],[0,47,seamZ-3],slantedGate),null,'reverse through a climbing gate');
assert.deepEqual(gateAim([MAP_WIDTH-10,48,-MAP_DEPTH],gate()),{offset:[10,2,0],returning:false},'guide uses the nearest image');
assert.deepEqual(gateAim([10,50,0],gate()),{offset:[-38,0,0],returning:true},'a missed gate guides back to its approach side');
const run = new RingCourse();
run.start([gate(),gate(10),gate(20)]);
run.update([-5,50,0],[25,50,0],1);
assert.equal(run.index,3,'several ordered gates in one step');
assert.equal(run.status,'complete');
assert.ok(Math.abs(run.elapsed - 25/30) < 1e-8);
assert.deepEqual(run.splits, [5/30, 15/30, 25/30], 'split timestamps use the swept intersections');
run.update([-5,50,0],[25,50,0],1);
assert.equal(run.index,3,'completed course cannot count twice');
run.start([gate(),gate(10)]);
run.update([5,50,0],[15,50,0],1);
assert.equal(run.index,0,'future gate cannot skip current gate');
run.end('跳伞'); run.update([-5,50,0],[5,50,0],1);
assert.equal(run.index,0); assert.equal(run.elapsed,1);
run.start([gate()]); assert.equal(run.elapsed,0);
run.start([]); run.update([0,50,0],[5,50,0],1);
assert.equal(run.status,'complete'); assert.equal(run.elapsed,0);

const { courses } = challengeState;
assert.equal(courses?.length,5,'all five regions have individual authored courses');
const initialHeadings = [];
for (const {name, start, gates} of courses) {
  assert.equal(gates.length,6,`${name} has six gates`);
  const altitudes = gates.map(({center}) => center[1]);
  assert.ok(Math.max(...altitudes) - Math.min(...altitudes) >= 12,`${name} changes altitude`);
  const headings = gates.map(({normal:[x,,z]}) => Math.atan2(z,x));
  const turn = headings.map((heading) => Math.atan2(Math.sin(heading-headings[0]),Math.cos(heading-headings[0])));
  assert.ok(Math.max(...turn) - Math.min(...turn) >= Math.PI/6,`${name} makes a visible turn`);
  initialHeadings.push(Math.round(Math.atan2(start.normal[2],start.normal[0])/(Math.PI/2)));
  for (const gate of gates) {
    const before = gate.center.map((center,i) => center - gate.normal[i]*3);
    const after = gate.center.map((center,i) => center + gate.normal[i]*3);
    assert.ok(Math.abs(Math.hypot(...gate.normal)-1)<1e-8,`${name} has a unit gate normal`);
    assert.ok(Math.abs(crossRing(before,after,gate)-.5)<1e-8,`${name} counts along the gate normal`);
  }
}
assert.equal(new Set(initialHeadings.slice(0,4)).size,4,'the original four courses launch into distinct directions');
const observatory = courses.at(-1);
assert.equal(observatory.name, '掠过观测穹顶');
for (const { center: [x,y,z], radius = 0 } of [observatory.start, ...observatory.gates]) {
  assert.ok(y - radius - terrainHeight(x, z) > 8, 'the observatory route clears the terrain');
}
console.log('PASS swept/rim/reverse/sideways/tilted/ordered/seam scoring, lifecycle and five distinct courses');

const { lighthouseCourses } = challengeState;
assert.deepEqual(lighthouseCourses?.map(course => course.level), ['novice', 'club', 'ace']);
assert.ok(lighthouseCourses[0].gates[0].radius > lighthouseCourses[1].gates[0].radius);
assert.ok(lighthouseCourses[1].gates[0].radius > lighthouseCourses[2].gates[0].radius);
assert.equal(lighthouseCourses[0].previewCount, 2);
assert.equal(lighthouseCourses[0].checkpoints, true);
assert.ok(lighthouseCourses.slice(1).every(course => !course.checkpoints));
run.start([gate(), gate(10)]);
assert.equal(run.resumeCheckpoint(), false, 'no checkpoint before the first pass');
run.update([-5,50,0],[5,50,0],2);
run.end('碰撞');
assert.equal(run.resumeCheckpoint(), true);
assert.equal(run.status, 'active');
assert.equal(run.index, 1);
assert.equal(run.elapsed, 1, 'discard the incomplete segment');
assert.equal(run.practice, true);
run.update([5,50,0],[15,50,0],2);
assert.equal(run.status, 'complete');
assert.deepEqual(run.splits, [1, 2]);
