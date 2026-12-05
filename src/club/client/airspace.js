import * as T from 'three';
import { MAP_DEPTH, MAP_WIDTH, worldDelta } from '../shared/world.js';

export class AirspaceBoundary {
  constructor(parent) {
    const material = new T.ShaderMaterial({
      transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true,
      uniforms: { warning: {value:0}, height: {value:1} },
      vertexShader: `varying vec2 coord;
        void main(){coord=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 coord; uniform float warning, height;
        void main(){
          float y=coord.y*height;
          float w=max(.12,fwidth(y));
          float rim=1.-smoothstep(.7-w,1.6+w,min(y,height-y));
          float stripe=1.-smoothstep(.25,.65+w,abs(fract(y/18.+.5)-.5)*18.);
          float panel=abs(fract(coord.x*48.+.5)-.5);
          float seam=1.-smoothstep(.012,.032+fwidth(coord.x)*48.,panel);
          vec3 ink=mix(vec3(.10,.67,.95),vec3(1.,.49,.10),warning);
          gl_FragColor=vec4(ink,.075+rim*.71+stripe*.29+seam*.15+warning*.035);
          #include <colorspace_fragment>
        }`
    });
    const geometry=new T.CylinderGeometry(1,1,1,160,1,true);
    geometry.translate(0,.5,0);
    this.wall=new T.Mesh(geometry,material);
    this.wall.name='交战航区边界';
    this.wall.visible=false;
    parent.add(this.wall);
    const svg='http://www.w3.org/2000/svg';
    this.chart=document.createElementNS(svg,'svg');
    this.chart.id='clubChartBoundary';
    this.chart.setAttribute('aria-label','交战航区边界');
    this.chart.setAttribute('role','img');
    this.chart.setAttribute('viewBox',`0 0 ${MAP_WIDTH} ${MAP_DEPTH}`);
    this.chart.setAttribute('preserveAspectRatio','none');
    document.getElementById('chartField').append(this.chart);
    this.hide();
  }

  hide() {
    this.zone=null;
    this.wall.visible=false;
    this.chart.style.display='none';
  }

  update(zone,anchor) {
    if (!zone) {
      if(this.zone) this.hide();
      return;
    }
    if(this.zone!==zone) {
      this.zone=zone;
      this.wall.visible=true;
      this.wall.scale.set(zone.radius,zone.height,zone.radius);
      this.wall.material.uniforms.height.value=zone.height;
      this.chart.replaceChildren();
      for(const sx of [-MAP_WIDTH,0,MAP_WIDTH]) for(const sz of [-MAP_DEPTH,0,MAP_DEPTH]) {
        const x=zone.x+MAP_WIDTH/2+sx,z=zone.z+MAP_DEPTH/2+sz;
        if(x+zone.radius<0 || x-zone.radius>MAP_WIDTH || z+zone.radius<0 || z-zone.radius>MAP_DEPTH) continue;
        const circle=document.createElementNS(this.chart.namespaceURI,'circle');
        circle.setAttribute('cx',x);circle.setAttribute('cy',z);circle.setAttribute('r',zone.radius);
        this.chart.append(circle);
      }
      this.chart.style.display='';
    }
    const dx=worldDelta(zone.x-anchor.x,MAP_WIDTH),dz=worldDelta(zone.z-anchor.z,MAP_DEPTH);
    this.wall.position.set(anchor.x+dx,0,anchor.z+dz);
    const margin=Math.min(zone.radius-Math.hypot(dx,dz),zone.height-anchor.y);
    this.wall.material.uniforms.warning.value=1-T.MathUtils.smoothstep(margin,0,16);
  }
}
