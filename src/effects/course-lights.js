import * as T from 'three';
import { gateRadius } from '../state/challenge.js';

const tube = .24, rim = gateRadius + tube;
const tubeGeometry = new T.TorusGeometry(rim,tube,6,80);
const haloGeometry = new T.RingGeometry(rim - 1.3, rim + 3.1,80);
const arrowGeometry = new T.ConeGeometry(.62,1.8,4);
const arrowMaterial = new T.MeshBasicMaterial({color:0xed822d});
const duration = .85;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

function makeRing(i) {
  const clock = {value:0}, lead = {value:1};
  const ring = new T.Mesh(tubeGeometry,new T.ShaderMaterial({
    uniforms:{clock,lead},
    vertexShader:`varying vec2 xy;
      void main(){xy=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 xy;
      uniform float clock,lead;
      void main(){
        float streak=pow(.5+.5*cos(atan(xy.y,xy.x)*4.-clock*2.8),8.);
        float pulse=.5+.5*sin(clock*4.);
        vec3 base=mix(vec3(.12,.60,.43),vec3(1.,.43,.045),lead);
        gl_FragColor=vec4(mix(base,vec3(1.,.98,.79),.12*pulse+.83*streak),1.);
        #include <colorspace_fragment>
      }`
  }));
  ring.name = '航线环' + (i + 1);
  const halo = new T.Mesh(haloGeometry,new T.ShaderMaterial({
    uniforms:{clock, passed:{value:0}, lead, radius:{value:rim}},
    transparent:true, depthWrite:false, side:T.DoubleSide, forceSinglePass:true,
    vertexShader:`varying vec2 xy;
      void main(){xy=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 xy;
      uniform float clock,passed,lead,radius;
      void main(){
        float a=atan(xy.y,xy.x), r=length(xy);
        float wave=.5+.5*sin(clock*4.);
        float spark=pow(.5+.5*cos(a*6.-clock*3.),12.);
        float d=abs(r-radius-passed*(2.25+.32*sin(9.*a)));
        float glow=exp(-d*(3.2-wave*.6));
        float shards=smoothstep(-.7,-.7+max(.01,passed*1.2),cos(11.*a+sin(3.*a)));
        float alpha=glow*(.54+.24*wave+.22*spark)*(1.-passed)*mix(1.,shards,min(1.,passed*4.));
        if(alpha<.012) discard;
        vec3 color=mix(vec3(.16,.79,.68),vec3(1.,.30,.035),lead);
        color=mix(color,vec3(1.,.98,.75),spark*.8+passed*.15);
        gl_FragColor=vec4(color,alpha);
        #include <colorspace_fragment>
      }`
  }));
  const arrow = new T.Mesh(arrowGeometry,arrowMaterial);
  arrow.rotation.x = Math.PI / 2;
  arrow.position.y = -rim;
  ring.add(halo,arrow);
  ring.userData.passedAt = -Infinity;
  return ring;
}

function lightRing(ring,clock,upcoming,lead) {
  const still = reducedMotion.matches;
  const progress = (clock - ring.userData.passedAt) / duration;
  const dissolving = !still && progress >= 0 && progress < 1;
  ring.visible = upcoming || dissolving;
  if (!ring.visible) return;
  const [halo,arrow] = ring.children;
  const u = halo.material.uniforms;
  u.clock.value = still ? 0 : clock;
  u.lead.value = lead || dissolving ? 1 : 0;
  u.passed.value = dissolving ? progress : 0;
  ring.material.uniforms.clock.value = still ? 0 : clock;
  ring.material.visible = !dissolving;
  arrow.visible = !dissolving;
}
export { makeRing, lightRing };
