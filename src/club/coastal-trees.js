import * as T from 'three';
import { randomStream } from './scenic-kit.js';

const tau=Math.PI*2;
const foliage=new T.MeshStandardMaterial({vertexColors:true,roughness:.95,side:T.DoubleSide});
function treeGeometry(seed,kind,far){
  const random=randomStream(seed), positions=[],colors=[],indices=[],c=new T.Color(),up=new T.Vector3(0,1,0);
  function vertex(x,y,z,tint,shade=1){
    positions.push(x,y,z);c.set(tint).multiplyScalar(shade);colors.push(c.r,c.g,c.b);return positions.length/3-1;
  }
  function wood(a,b,r0,r1){
    const direction=b.clone().sub(a).normalize(),across=new T.Vector3(1,0,0);
    if(Math.abs(direction.x)>.89) across.copy(up);
    across.cross(direction).normalize();const around=new T.Vector3().crossVectors(direction,across);
    const base=positions.length/3;
    for(const [p,r] of [[a,r0],[b,r1]])for(let k=0;k<5;k++){
      const ang=k*tau/5, v=p.clone().addScaledVector(across,r*Math.cos(ang)).addScaledVector(around,r*Math.sin(ang));
      vertex(v.x,v.y,v.z,0x79543c,.56+.41*(.5+.5*Math.cos(ang)));
    }
    for(let i=0;i<5;i++){const a=base+i,b=base+(i+1)%5;indices.push(a,b,a+5,b,b+5,a+5);}
  }
  function crown(x,y,z,r,depth,angle,conifer=false){
    const n=far?9:conifer?13:19, start=positions.length/3, phase=random()*tau;
    const radii=Array.from({length:n},(_,i)=>.88+.16*Math.sin(i*tau/n*3+phase)+random()*.23);
    const levels=conifer?[[.10,-.04,0x253f32],[1,0,0x38563a],[.82,.15,0x50733b],[.43,.53,0x71813f],[.025,1,0x829041]]:
      [[.21,-.15,0x374735],[.86,-.05,0x43583a],[1,.17,0x637c41],[.82,.53,0x86964b],[.39,.85,0x9ba155],[.035,1,0xafaa57]];
    for(const [width,h,tint] of levels)for(let i=0;i<n;i++){
      const a=i*tau/n, rr=r*radii[i]*width;
      const dx=rr*Math.cos(a),dz=rr*Math.sin(a)*(conifer?.87:.65);
      vertex(x+Math.cos(angle)*dx-Math.sin(angle)*dz,y+depth*(h+.12*Math.sin(a*3+phase)*width),
        z+Math.sin(angle)*dx+Math.cos(angle)*dz,tint,.78+.2*Math.cos(a+phase)+random()*.14);
    }
    for(let k=1;k<levels.length;k++)for(let i=0;i<n;i++){
      const lo=start+(k-1)*n+i,b=start+(k-1)*n+(i+1)%n;
      indices.push(lo,lo+n,b,b,lo+n,b+n);
    }
  }
  const V=(x,y,z)=>new T.Vector3(x,y,z),base=V(0,0,0);
  if(kind===0){
    // The beach pines put one flattened crown above a clear trunk.
    const fork=V(-.12,.88,0),top=V(.02,1.32,-.02);
    wood(base,fork,.065,.043);wood(fork,top,.044,.018);
    crown(top.x,top.y,top.z,.63,.28,.20);
    for(const [x,z,y,r] of [[-.49,-.03,1.22,.41],[.46,.02,1.20,.42],[-.02,.35,1.27,.37]]){
      wood(fork,V(x,y,z),.035,.012);crown(x,y,z,r,.24,.2+x);
    }
  }else if(kind===1){
    // Separate forked masses, including the lower bough seen below the canopy.
    const fork=V(.05,.61,-.02);
    wood(base,fork,.081,.055);
    for(const [x,z,y,r,d] of [[-.42,.15,1.27,.46,.43],[.43,-.22,1.12,.52,.37],[.02,-.18,1.52,.39,.40],[-.27,-.42,.96,.31,.28]]){
      const elbow=V(x*.55,y*.81,z*.62),tip=V(x,y,z);
      wood(fork,elbow,.047,.030);wood(elbow,tip,.032,.014);
      crown(x,y,z,r,d,Math.atan2(z,x));
    }
  }else if(kind===2){
    // Wind pushes the low crown off the base and leaves gaps around the side bough.
    const fork=V(.20,.51,-.06), bend=V(.48,.77,-.04),top=V(.72,1.03,-.10);
    wood(base,fork,.092,.063);wood(fork,bend,.063,.047);wood(bend,top,.048,.018);
    wood(fork,V(.02,.79,.30),.049,.014);wood(bend,V(.53,.83,-.39),.043,.012);
    crown(.02,.75,.30,.37,.27,-.38);crown(.53,.80,-.39,.38,.34,.16);
    crown(top.x,top.y,top.z,.61,.37,-.17);
  }else{
    const fork=V(.025,.74,-.014);
    wood(base,fork,.065,.045);wood(fork,V(-.05,1.91,0),.049,.012);
    for(let i=0;i<4;i++)crown(.015-i*.02,.62+i*.36,-.02,.41-i*.079,.64-i*.068,i,true);
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3));geo.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  geo.setIndex(indices);geo.computeVertexNormals();geo.computeBoundingSphere();return geo;
}
export function plantGroves(stage,trees){
  const transform=new T.Object3D(),tint=new T.Color();
  for(const [i,seed] of [35,72,521,943].entries())for(const far of [false,true]){
    const instances=trees.filter(tree=>tree.kind===i && tree.far===far);
    if(!instances.length)continue;
    const mesh=new T.InstancedMesh(treeGeometry(seed,i,far),foliage,instances.length);
    instances.forEach((p,k)=>{
      transform.position.set(p.x,p.y-.035,p.z);transform.rotation.set(.035*Math.sin(k),p.angle,p.lean);
      transform.scale.set(p.width,p.height,p.width);transform.updateMatrix();
      mesh.setMatrixAt(k,transform.matrix);mesh.setColorAt(k,tint.setRGB(p.value,p.value*.98,p.value*.87));
    });
    mesh.name='迎风海岸林';mesh.computeBoundingSphere();stage.add(mesh);
  }
}
