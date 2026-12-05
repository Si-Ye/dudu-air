import * as T from 'three';
import { addGrain, polishAirframe } from './home-lighting.js';
import { batchProps, box, enamel, place, randomStream, reflectionSky, strut } from './scenic-kit.js';
import { createPersonalAircraft } from '../models/personal-aircraft.js';
import { createStandingMascot } from '../models/mascot.js';

const tau=2*Math.PI;
const rib=enamel(0x454447,.51,.52), steel=enamel(0x39424a,.63,.4), brass=enamel(0xc49350,.32,.58);
const iron=enamel(0x212830,.49,.6), red=enamel(0x904333,.48,.32), wood=enamel(0x6d6052,.76);
for(const [surface,amount,scale] of [[wood,.62,.051],[steel,.3,.21],[rib,.28,.14],[iron,.24,.11]])addGrain(surface,amount,scale);
const lit=new T.MeshBasicMaterial({color:0xffd99b}), blue=new T.MeshBasicMaterial({color:0xadddf1});
const cylinder=new T.CylinderGeometry(1,1,1,28), globe=new T.SphereGeometry(1,36,22);
const ring=new T.TorusGeometry(1,.066,8,48);
function floorFinish() {
  const m=enamel(0x454743,.39,.27);
  m.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 slab;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nslab=(modelMatrix*vec4(position,1.)).xyz;');
    shader.fragmentShader=`varying vec3 slab;
      float nh(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float dirt(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(nh(i),nh(i+vec2(1.,0.)),f.x),mix(nh(i+vec2(0.,1.)),nh(i+1.),f.x),f.y);}
      `+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
      float blot=dirt(slab.xz*.65)*.63+dirt(slab.xz*2.7)*.26+dirt(slab.xz*19.)*.11;
      diffuseColor.rgb*=.66+.65*blot;
      float scuff=pow(max(0.,sin(slab.z*168.+12.*dirt(slab.xz*3.))),28.)*dirt(slab.xz*9.);
      diffuseColor.rgb+=vec3(.012,.009,.006)*scuff;
      `).replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor=clamp(roughnessFactor+(blot-.5)*.54,.15,.78);').replace('#include <opaque_fragment>',`vec2 pool=(slab.xz-vec2(-1.,1.5))/vec2(4.5,2.1);float bounced=exp(-dot(pool,pool))*(.36+.58*blot);outgoingLight+=vec3(.26,.095,.012)*bounced;\n#include <opaque_fragment>`);
  };return m;
}
function lamp(parent,x,y,z,s) {
  const g=new T.Group();g.position.set(x,y,z);g.scale.setScalar(s);parent.add(g);
  place(g,cylinder,iron,0,.72,0,.042,1.42,.042);
  const shade=new T.LatheGeometry([[.04,.49],[.17,.48],[.20,.40],[.26,.37],[.43,.28],[.63,.12],[.72,.02],[.74,-.05],[.69,-.07]].map(([x,y])=>new T.Vector2(x,y)),44);
  place(g,shade,brass,0,0,0);
  const aureole=new T.Sprite(new T.SpriteMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending}));
  aureole.material.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec2 glowUV;\n'+shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nglowUV=uv;');
    shader.fragmentShader='varying vec2 glowUV;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
      vec2 q=(glowUV-.5)*2.;float r=dot(q,q);
      outgoingLight=vec3(1.,.42,.09);diffuseColor.a=.25*exp(-r*7.)*(1.-smoothstep(.52,1.,r));
      #include <opaque_fragment>`);
  };
  aureole.position.y=-.15;aureole.scale.set(2.4,1.6,1);g.add(aureole);place(g,globe,lit,0,-.055,0,.57,.22,.57);
  for(const h of [-.13,-.22]){const rail=place(g,ring,brass,0,h,0,h===-.13?.54:.43,h===-.13?.54:.43,.35);rail.rotation.x=Math.PI/2;}
  for(let i=0;i<8;i++){const a=tau*i/8;strut(g,brass,[.61*Math.cos(a),-.04,.61*Math.sin(a)],[.40*Math.cos(a),-.23,.40*Math.sin(a)],.026);}
}
function outside(parent) {
  const rng=randomStream(121);
  const nightSky = new T.Mesh(new T.SphereGeometry(125,32,24),new T.ShaderMaterial({side:T.BackSide,depthWrite:false,
    vertexShader:'varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:`varying vec3 d;
    float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5);}
    float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
    void main(){vec3 v=normalize(d);float h=v.y;
      vec2 p=vec2(atan(v.x,-v.z)*7.,h*27.);
      float n=.56*noise(p)+.28*noise(p*2.05)+.16*noise(p*4.1);
      float bands=smoothstep(.44,.63,n-.29*abs(h-.105))*smoothstep(-.02,.05,h)*(1.-smoothstep(.26,.43,h));
      vec3 c=mix(vec3(.020,.054,.111),vec3(.002,.007,.027),smoothstep(-.04,.41,h));
      c=mix(c,vec3(.032,.052,.088)+.010*n,bands*.85);gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
    }`}));
  nightSky.renderOrder=-5;parent.add(nightSky);
  const coast=new T.Shape();
  coast.moveTo(-80,-1);for(let i=-80;i<=38;i+=1)coast.lineTo(i,1.4+3*Math.exp(-((i+16)**2)/82)+.48*Math.sin(i*.57)+.4*Math.cos(i*.93));coast.lineTo(38,-1);
  place(parent,new T.ShapeGeometry(coast),new T.MeshBasicMaterial({color:0x192e49,side:T.DoubleSide}),0,-.7,-52);
  const water=place(parent,new T.PlaneGeometry(175,90),new T.ShaderMaterial({uniforms:{t:{value:0}},vertexShader:'varying vec2 p;void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:`varying vec2 p;uniform float t;void main(){float w=sin(p.y*13.+2.7*sin(p.x*1.23+p.y*.36+t*.53))*sin(p.y*17.-t*.54+p.x*.4);
    float waves=.5+.5*sin(p.x*.57+4.*sin(p.y*1.6-p.x*.1));
    float k=smoothstep(.36,.85,w)*exp(-abs(p.x+15.+.065*p.y)*.42)*(.35+.65*waves);
    gl_FragColor=vec4(vec3(.006,.026,.054)+vec3(.15,.205,.26)*k,1.);
    #include <colorspace_fragment>
    }`}),0,-.39,-46);water.rotation.x=-Math.PI/2;
  const moon=place(parent,globe,new T.ShaderMaterial({vertexShader:'varying vec3 p;void main(){p=normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:`varying vec3 p;void main(){float m=sin(8.*p.x+2.*cos(p.y*13.))*cos(p.y*8.+2.*sin(p.z*17.));
    float c=.8+.09*m+.09*max(0.,dot(normalize(p),vec3(-.3,.55,.75)));gl_FragColor=vec4(vec3(1.,.80,.55)*c,1.);
    #include <colorspace_fragment>
    }`}),-25.1,8.9,-73,1.24,1.24,1.24);
  const stars=[];for(let i=0;i<360;i++)stars.push((rng()-.52)*142,3+rng()*30,-79-rng()*12);
  const sg=new T.BufferGeometry();sg.setAttribute('position',new T.Float32BufferAttribute(stars,3));
  parent.add(new T.Points(sg,new T.PointsMaterial({size:.068,color:0x97aac9,transparent:true,opacity:.6})));
  for(let i=0;i<38;i++){const x=-45+i*1.22;place(parent,globe,lit,x,.25+.1*Math.sin(x),-37,.085,.038,.055);}
  place(parent,cylinder,enamel(0xe4c9a5),-13,3.25,-51,.13,.9,.13);
  place(parent,globe,lit,-13,3.8,-51,.13,.10,.13);
  return water.material.uniforms.t;
}
function contactShade(parent,x,z,w,d,opacity) {
  const material=new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{opacity:{value:opacity}},
    vertexShader:'varying vec2 p;void main(){p=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'varying vec2 p;uniform float opacity;void main(){gl_FragColor=vec4(.012,.009,.006,opacity*pow(max(0.,1.-dot(p,p)),2.));}'});
  const m=place(parent,new T.PlaneGeometry(w,d),material,x,.024,z);m.rotation.x=-Math.PI/2;
}
function wheels(plane) {
  const tire=new T.TorusGeometry(.196,.078,16,40),hub=new T.CylinderGeometry(.153,.153,.112,32),rubber=enamel(0x1a1e22,.83);
  for(const [x,z] of [[2.2,-.03],[-1.02,-1.22],[-1.02,1.22]]){
    const y=-.77;place(plane,tire,rubber,x,y,z);
    const rim=place(plane,hub,rib,x,y,z);rim.rotation.x=Math.PI/2;
    strut(plane,brass,[x-.18,-.22,z*.84],[x,y,z],.10);
    strut(plane,steel,[x+.16,-.28,z*.86],[x-.055,y+.11,z],.057);
  }
}
export function makeHangar() {
  const scene=new T.Scene();scene.background=new T.Color(0x142944);scene.fog=new T.FogExp2(0x1a2b42,.010);
  scene.environment=reflectionSky(true);scene.environmentIntensity=.55;
  const set=new T.Group();set.rotation.y=.53;scene.add(set);
  const floor=box(set,floorFinish(),0,-.1,1,27,.2,25);floor.receiveShadow=true;
  const inside=new T.Group();set.add(inside);
  const stripe=enamel(0xa7834b,.60,.2);
  for(const x of [-6.1,4.25])box(inside,stripe,x,.005,.6,.16,.009,15);
  for(const z of [-5.2,4.0])box(inside,stripe,-.9,.009,z,10.5,.009,.12);
  for(let i=-8;i<12;i+=3)box(inside,iron,i,.003,1,.012,.006,21);
  for(let i=-8;i<14;i+=3.6)box(inside,iron,0,.003,i,25,.006,.017);
  const sheet=enamel(0x41454a,.62,.42);addGrain(sheet,.41,.079);
  box(inside,sheet,4.6,3.6,-6.15,10.6,7.2,.22);
  box(inside,sheet,-9.9,3.6,-6.15,2.6,7.2,.22);
  box(inside,steel,-.8,6.95,-6.15,22,.85,.28);
  box(inside,iron,.1,7.22,0,24,.22,17);
  for(let x=-.64;x<10;x+=.19)box(inside,steel,x,3.32,-5.98,.029,6.64,.043);
  for(const x of [-8.55,-.68,3.7,7.8]){box(inside,rib,x,3.43,-5.85,.23,6.86,.26);box(inside,iron,x,.13,-5.75,.42,.26,.48);}
  for(const z of [-5.5,-2.2,1.4,5]){
    box(inside,rib,0,5.76,z,21,.16,.17);box(inside,rib,0,6.85,z,21,.15,.17);
    for(let i=-10;i<11;i+=1.4)strut(inside,rib,[i,5.83,z],[i+.72,6.81,z],.085);
    for(let i=-10;i<11;i+=1.4)strut(inside,rib,[i+.72,6.81,z],[i+1.4,5.83,z],.085);
  }
  for(const x of [-8.58,-.83]){
    box(inside,iron,x,3.02,-5.80,.19,5.96,.30);
    box(inside,brass,x+.12,3.01,-5.66,.036,5.95,.045);
    for(let y=.22;y<6;y+=.58)box(inside,steel,x,y,-5.62,.105,.075,.051);
  }
  for(const [x,z] of [[-8.7,-3.1],[-8.7,1.2],[-.79,-5.6]]){
    box(inside,rib,x,2.95,z,.27,5.9,.25);
    strut(inside,steel,[x,4.75,z],[x+1.18,5.81,z],.115,.15);
    for(const y of [.32,2.8,4.87]){box(inside,iron,x,y,z+.145,.35,.21,.035);
      for(const dx of [-.105,.105])place(inside,cylinder,brass,x+dx,y,z+.171,.024,.02,.024).rotation.x=Math.PI/2;}
  }
  const xx=2.12,zz=-5.30;
  for(const level of [.28,1.5,2.64,3.78]) {
    box(inside,wood,xx,level,zz,2.65,.11,.82);
    for(const x of [xx-1.30,xx+1.30])box(inside,steel,x,level+.06,zz,.09,.15,.94);
  }
  for(const x of [xx-1.29,xx+1.29])for(const z of [zz-.35,zz+.35])box(inside,steel,x,2.04,z,.10,4.1,.10);
  for(const [x,y] of [[1.52,.62],[2.30,1.83],[1.5,2.96],[2.56,3.99]]){
    box(inside,wood,x,y,zz,.82,.56,.64);
    for(const d of [-.26,.26])box(inside,brass,x+d,y,zz+.33,.04,.54,.025);
    for(const side of [-1,1])box(inside,iron,x,y+side*.25,zz+.334,.80,.032,.028);
    box(inside,iron,x+.11,y+.04,zz+.344,.16,.063,.018);
    box(inside,brass,x+.11,y+.04,zz+.358,.095,.027,.01);
  }
  place(inside,globe,enamel(0xe6c49a,.26),2.89,2.93,zz+.03,.30,.29,.29);
  box(inside,iron,2.89,2.92,zz+.27,.49,.085,.07);
  box(inside,red,4.74,.92,-4.85,1.9,1.74,.87);
  for(let i=0;i<6;i++){box(inside,iron,4.74,.31+i*.235,-4.397,1.73,.029,.045);box(inside,brass,4.74,.40+i*.235,-4.36,.76,.033,.06);}
  for(let i=0;i<4;i++)place(inside,ring,iron,4.77,2.93,-5.68+i*.047,.43,.57,.44);
  for(const x of [-5.1,-4.05]){
    box(inside,wood,x,.36,3.65,.92,.72,.67);
    for(const dx of [-.34,.34])box(inside,iron,x+dx,.36,4,.06,.7,.045);
    for(const y of [.05,.56,.69])box(inside,iron,x,y,4,.93,.035,.035);
    for(const dx of [-.22,.21]){box(inside,brass,x+dx,.55,4.03,.09,.10,.028);box(inside,iron,x+dx,.54,4.055,.038,.048,.020);}
  }
  lamp(inside,-1.15,4.63,-1.52,1.15);lamp(inside,4.7,3.98,-4.86,.45);
  // A thin scattering volume and warm floor spill give the practical its visible direction.
  const beamMat=new T.ShaderMaterial({transparent:true,depthWrite:false,side:T.FrontSide,blending:T.AdditiveBlending,
    vertexShader:'varying float h;varying vec3 norm,viewdir;void main(){h=uv.y;vec4 p=modelViewMatrix*vec4(position,1.);norm=normalMatrix*normal;viewdir=-p.xyz;gl_Position=projectionMatrix*p;}',
    fragmentShader:'varying float h;varying vec3 norm,viewdir;void main(){float edge=smoothstep(.0,.72,abs(dot(normalize(norm),normalize(viewdir))));gl_FragColor=vec4(.91,.45,.13,.047*edge*pow(h,1.35));}'});
  place(inside,new T.CylinderGeometry(.28,2.1,4.4,52,1,true),beamMat,-1.15,2.20,-1.52);
  const spill=new T.SpotLight(0xffac48,165,14,.86,.87,2);
  spill.position.set(-1.15,4.53,-1.52);spill.target.position.set(-.8,0,1);set.add(spill,spill.target);
  const capLight=new T.PointLight(0xffcf86,12,3.8);
  capLight.position.set(-1.70,5.37,-.36);set.add(capLight);
  const seaTime=outside(set);
  batchProps(inside);batchProps(set);
  contactShade(scene,-.35,-.18,8.2,3.9,.49);
  for(const [x,z] of [[2.35,-.03],[-.87,-1.22],[-.87,1.22]])contactShade(scene,x,z,1.15,.79,.82);
  const aircraft=createPersonalAircraft();aircraft.rig.position.set(.15,1.047,0);aircraft.setPilotVisible(false);aircraft.animate();polishAirframe(aircraft.rig);wheels(aircraft.rig);scene.add(aircraft.rig);
  const mascot=createStandingMascot();mascot.scale.setScalar( .68);mascot.rotation.y=1.0;
  const mesh=mascot.getObjectByProperty('isMesh',true);mesh.geometry.computeBoundingBox();
  mascot.position.set(-.41,1.047-.12+.04+.07-mesh.geometry.boundingBox.min.y* .68,1.63);scene.add(mascot);
  for(const g of [aircraft.rig,mascot])g.traverse(m=>{if(m.isMesh && ![].concat(m.material).some(k=>k.transparent)){m.castShadow=true;m.receiveShadow=true;}});
  scene.add(new T.HemisphereLight(0x99b2d0,0x8e6950,.69));
  const key=new T.SpotLight(0xffb56c,172,31,.82,.77,2);key.position.set(-2.0,5.25,3.9);key.target.position.set(-.2,.4,.5);
  key.castShadow=true;key.shadow.mapSize.set(1024,1024);key.shadow.normalBias=.016;key.shadow.bias=-.00018;
  key.shadow.camera.near=.35;key.shadow.camera.far=19;key.shadow.autoUpdate=false;key.shadow.needsUpdate=true;scene.add(key,key.target);
  const nightFill=new T.DirectionalLight(0x8ab9ed,1.08);nightFill.position.set(-6,4,-4);scene.add(nightFill);
  const back=new T.PointLight(0xffa154,40,12);back.position.set(2.1,3.6,-3.5);scene.add(back);
  let lastShadow=-1;
  return {scene, update(time){
    mascot.scale.y= .68*(1+.014*Math.sin(time*1.9));mascot.rotation.y=1.12+.115*Math.sin(time*.54);mascot.rotation.z=.021*Math.sin(time*.8);
    seaTime.value=time;
    if(Math.abs(time-lastShadow)>.20){key.shadow.needsUpdate=true;lastShadow=time;}
  }};
}
