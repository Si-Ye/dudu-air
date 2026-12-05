import * as T from 'three';

export function randomStream(seed) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
}
export const enamel = (color, roughness = .63, metalness = 0) => new T.MeshStandardMaterial({ color, roughness, metalness });
export function place(parent, geometry, material, x, y, z, sx=1, sy=1, sz=1) {
  const mesh = new T.Mesh(geometry, material);
  mesh.position.set(x,y,z); mesh.scale.set(sx,sy,sz);
  parent.add(mesh); return mesh;
}
const cube = new T.BoxGeometry();
export function box(parent, material, x,y,z,w,h,d) { return place(parent,cube,material,x,y,z,w,h,d); }
export function strut(parent, material, start, end, w, d=w) {
  const a = new T.Vector3(...start), b = new T.Vector3(...end);
  const beam = box(parent,material,(a.x+b.x)/2,(a.y+b.y)/2,(a.z+b.z)/2,w,a.distanceTo(b),d);
  beam.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),b.sub(a).normalize());
  return beam;
}
// Fixed repeated fittings share one draw call per material and source geometry.
export function batchProps(parent) {
  const batches = new Map();
  for (const mesh of [...parent.children]) {
    if (!mesh.isMesh || mesh.isInstancedMesh || mesh.material.transparent || Array.isArray(mesh.material)) continue;
    const key = [mesh.geometry.uuid,mesh.material.uuid,mesh.castShadow,mesh.receiveShadow].join('/');
    if (!batches.has(key)) batches.set(key,[]);
    batches.get(key).push(mesh);
  }
  for (const list of batches.values()) {
    if (list.length < 2) continue;
    const first=list[0], batch=new T.InstancedMesh(first.geometry,first.material,list.length);
    batch.castShadow=first.castShadow; batch.receiveShadow=first.receiveShadow;
    list.forEach((m,i)=>{ m.updateMatrix(); batch.setMatrixAt(i,m.matrix); parent.remove(m); });
    batch.computeBoundingSphere(); parent.add(batch);
  }
}
// A procedural HDR illumination probe. The visible coast and hangar have their own meshes.
export function reflectionSky(night=false) {
  const width=128, height=64, data=new Uint16Array(width*height*4);
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const phi=(x+.5)/width*Math.PI*2-Math.PI, lat=(y+.5)/height*Math.PI-Math.PI/2;
    const up=Math.sin(lat), dx=Math.cos(lat)*Math.cos(phi), dz=Math.cos(lat)*Math.sin(phi);
    const horizon=Math.exp(-Math.abs(up)*3);
    const lamp=Math.pow(Math.max(0,dx*(night?-.35:-.83)+up*(night?.86:.21)+dz*(night?.37:-.51)),night?36:63);
    const strip=night && up>.2 ? Math.pow(Math.max(0,Math.cos(phi*3)),24)*.36 : 0;
    const base=night ? [.044,.057,.088] : up>0 ? [.22,.34,.56] : [.075,.115,.14];
    const rgb=base.map((v,i)=>v+(night?.10:.28)*horizon+[4.4,2.0,.65][i]*lamp+strip);
    const ix=4*(y*width+x);
    for(let c=0;c<4;c++) data[ix+c]=T.DataUtils.toHalfFloat(c===3?1:rgb[c]);
  }
  const map=new T.DataTexture(data,width,height,T.RGBAFormat,T.HalfFloatType);
  map.mapping=T.EquirectangularReflectionMapping; map.needsUpdate=true; return map;
}
