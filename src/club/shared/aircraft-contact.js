import { basis } from './math.js';
import { closestContact } from './world.js';

// Overlapping sections follow the rendered fuselage, swept wings and vertical fin.
const sections = [
  [-3.55,.10,0,.55],[-2.55,.12,0,.65],[-1.45,.12,0,.76],[-.2,.12,0,.82],
  [1.1,.1,0,.76],[2.2,.1,0,.66],[3.2,.1,0,.52],[3.85,.1,0,.33],
  [-3.48,.87,0,.52],[-3.65,1.55,0,.39],
];
for (const side of [-1,1]) {
  for(let i=1;i<=6;i++) sections.push([-.45-i*.29,.03,side*i*.75,i===6?.37:.56]);
  for(let i=1;i<=3;i++) sections.push([-2.85-i*.38,.28,side*i*.77,i===3?.31:.47]);
}

function sectionsAt(flight) {
  const {dx,dy,dz,ux,uy,uz,rx,ry,rz} = basis(flight.q);
  return sections.map(([x,y,z])=>({
    x:flight.x+dx*x+ux*y+rx*z, y:flight.y+dy*x+uy*y+ry*z, z:flight.z+dz*x+uz*y+rz*z,
  }));
}

export function aircraftContact(a0,a1,b0,b1) {
  if (closestContact(a0,a1,b0,b1,11)===null) return false;
  const a=sectionsAt(a0),b=sectionsAt(b0),nextA=sectionsAt(a1),nextB=sectionsAt(b1);
  for(let i=0;i<a.length;i++) for(let j=0;j<b.length;j++) {
    if(closestContact(a[i],nextA[i],b[j],nextB[j],sections[i][3]+sections[j][3])!==null) return true;
  }
  return false;
}
