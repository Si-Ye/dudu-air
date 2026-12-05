import assert from 'node:assert/strict';
import test from 'node:test';
import { imminentImpact, ImpactWarning } from '../src/simulation/gpws.js';
const level={x:12,y:0,z:0},sea=()=>0;
function eta(y,vy,noseY,terrain=sea){return imminentImpact({x:0,y,z:0},{...level,y:vy},noseY,terrain(0,0),terrain);}
test('Low and level over open sea is quiet, even during a bank',()=>{assert.equal(eta(.4,0,0),Infinity);assert.equal(eta(2,-.08,0),Infinity);});
test('A steep nose-down attitude alone is quiet; a steep climb is quiet',()=>{assert.equal(eta(105,-12,-1),Infinity);assert.equal(eta(3,12,1),Infinity);assert.equal(eta(12,0,-1),Infinity);});
test('A shallow sea impact and close vertical dive both warn',()=>{assert.ok(eta(1.8,-.95,-.15)<2);assert.ok(eta(32,-11,-.96)<3.2);});
test('Only terrain on the next seconds of flight path matters',()=>{
  assert.equal(eta(4,0,0,x=>x>50?12:0),Infinity);
  assert.ok(eta(4,0,0,x=>x>12?8:0)<1.3);
  assert.equal(eta(5,-1,0,x=>x<1?4.8:0),Infinity);
  assert.equal(eta(5,0,0,(x,z)=>Math.abs(z)>5?10:0),Infinity);
});
test('A persistent threat speaks once; after escape brief re-entry cannot chatter',()=>{
  const w=new ImpactWarning(), dt=.05;
  const run=(n,t)=>Array.from({length:n},()=>w.step(t,dt));
  assert.equal(run(120,1.5).filter(a=>a.speak).length,1);
  assert.equal(run(6,Infinity).at(-1).lamp,false);
  assert.equal(run(8,.7).filter(a=>a.speak).length,0);
  run(25,Infinity);assert.equal(run(4,.4).filter(a=>a.speak).length,1);
  w.reset();assert.deepEqual(w.step(Infinity,dt),{lamp:false,speak:false});
});
