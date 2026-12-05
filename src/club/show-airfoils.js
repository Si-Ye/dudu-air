import * as T from 'three';

const lacquer=new T.MeshPhysicalMaterial({color:0xffffff,roughness:.46,metalness:.055,specularIntensity:.24,clearcoat:.25,clearcoatRoughness:.31,side:T.DoubleSide});
lacquer.name="展翼烤漆";
lacquer.onBeforeCompile=shader=>{
  shader.vertexShader='varying vec2 paintPoint; varying float paintX;\n'+shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\npaintPoint=uv;paintX=position.x;');
  shader.fragmentShader='varying vec2 paintPoint; varying float paintX;\n'+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
    float u=paintPoint.x;float stripe=smoothstep(.715,.718,u)*(1.-smoothstep(.825,.828,u));
    vec3 enamel=mix(vec3(.58,.045,.019),vec3(.92,.75,.51),stripe);
    enamel=mix(enamel,vec3(.021,.040,.052),smoothstep(.962,.966,u));
    float d=length(vec2((u-.47)*4.55,(paintPoint.y-.51)*1.70));
    if(paintX> -2.1){enamel=mix(enamel,vec3(.018,.028,.039),1.-smoothstep(.408,.422,d));
      enamel=mix(enamel,vec3(.94,.77,.54),1.-smoothstep(.306,.318,d));
      enamel=mix(enamel,vec3(.61,.041,.02),1.-smoothstep(.157,.170,d));}
    float hinge=(1.-smoothstep(.003,.008,abs(paintPoint.y-.77)))*smoothstep(.28,.31,u)*(1.-smoothstep(.88,.91,u));
    diffuseColor.rgb*=enamel*(1.-hinge*.48);`);
};
const shapes=new Map();
function airfoil(side,tail) {
  const key=side+'/'+tail;if(shapes.has(key))return shapes.get(key);
  const pos=[],uv=[],index=[],span=tail?2.30:4.95,n=58,m=36;
  for(let i=0;i<=n;i++){
    const s=i/n, pinch=s<=.94?1:Math.sqrt(Math.max(.004,1-((s-.94)/.06001)**2));
    const chord=(tail?1.35:2.55)*(1-.70*s)*pinch;
    for(let j=0;j<=m;j++){
      const theta=j/m*Math.PI*2, t=(1-Math.cos(theta))*.5;
      const thickness=(.058+.048*(1-t))*Math.sin(theta)*chord;
      pos.push((tail?-2.72:.16)-(tail?1.42:.64)*s+(.53-t)*chord,
        (tail?.24:-.12)+s*.12+thickness*.70+.024*(1-t)*Math.sin(Math.PI*t),
        side*(.23+s*span));
      uv.push(s,t);
      if(i&&j){const d=i*(m+1)+j,c=d-1,b=d-m-1,a=b-1; if(side>0)index.push(a,b,c,b,d,c);else index.push(a,c,b,b,c,d);}
    }
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(index);g.computeVertexNormals();
  shapes.set(key,g);return g;
}
export function installShowWings(rig) {
  const wings=[];rig.traverse(m=>{if(m.name==='可分离翼面')wings.push(m);
    if(/副翼$|升降舵$|活动翼面铰链/.test(m.name) || m.userData.wingBadge)m.visible=false;
    if(Math.abs(m.position.x+2.20)<.05 && Math.abs(Math.abs(m.position.z)-4.75)<.025)m.visible=false;});
  for(const wing of wings){
    wing.geometry.computeBoundingBox();const b=wing.geometry.boundingBox;
    const tail=b.max.x<-.9,side=b.max.z>.3?1:-1;
    wing.geometry=airfoil(side,tail);wing.material=lacquer;
  }
}
