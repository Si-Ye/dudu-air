import assert from 'node:assert/strict';
import { crossRing, gateAim, RingCourse } from '../src/simulation/ring-course.js';
import * as challengeState from '../src/state/challenge.js';
const gate = (x=0,z=0) => ({center:[x,50,z],normal:[1,0,0],radius:7});
assert.equal(crossRing([-20,50,0],[20,50,0],gate()),.5,'high speed swept crossing');
assert.equal(crossRing([-20,57,0],[20,57,0],gate()),null,'edge is not a pass');
assert.equal(crossRing([20,50,0],[-20,50,0],gate()),null,'reverse does not count');
assert.equal(crossRing([-.2,50,-5],[.2,50,5],gate()),null,'a nearly sideways cut does not count');
assert.equal(crossRing([-5,50,-3],[5,50,3],gate()),.5,'a forward pass can be off-axis');
assert.equal(crossRing([0,50,0],[20,50,0],gate()),null,'starting on plane does not count twice');
assert.equal(crossRing([700,50,0],[-700,50,0],gate(720)),.5,'map seam');
assert.equal(crossRing([1420,50,960],[1460,50,960],gate()),.5,'periodic gate image');
const slantedGate = {center:[0,50,480],normal:[0,Math.SQRT1_2,Math.SQRT1_2],radius:7};
assert.equal(crossRing([0,47,477],[0,53,-477],slantedGate),.5,'climbing gate through the north/south seam');
assert.equal(crossRing([0,53,-477],[0,47,477],slantedGate),null,'reverse through a climbing gate');
assert.deepEqual(gateAim([1430,48,-960],gate()),{offset:[10,2,0],returning:false},'guide uses the nearest image');
assert.deepEqual(gateAim([10,50,0],gate()),{offset:[-38,0,0],returning:true},'a missed gate guides back to its approach side');
const run = new RingCourse();
run.start([gate(),gate(10),gate(20)]);
run.update([-5,50,0],[25,50,0],1);
assert.equal(run.index,3,'several ordered gates in one step');
assert.equal(run.status,'complete');
assert.ok(Math.abs(run.elapsed - 25/30) < 1e-8);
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
assert.equal(courses?.length,4,'all four regions have individual authored courses');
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
assert.equal(new Set(initialHeadings).size,4,'the four courses launch into distinct directions');
console.log('PASS swept/rim/reverse/sideways/tilted/ordered/seam scoring, lifecycle and four distinct courses');
