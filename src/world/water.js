import * as T from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { skyShader, skyUniforms } from './daylight-sky.js';
import { seaSurface } from './sea-surface.js';

export function createSea(scene, sky) {
  const sea = new Reflector(seaSurface(2600),{
    // Multisampled half-float targets can resolve to negative colors at grazing angles.
    textureWidth:512, textureHeight:320, multisample:0, clipBias:.0001,
    shader:{
    uniforms:{
      tDiffuse:{value:null}, color:{value:null}, textureMatrix:{value:null},
    },
    vertexShader:`
      uniform mat4 reflectedWorld;
      varying vec4 mirrorPoint;
      varying vec3 worldPoint;
      void main() {
        vec4 p = modelMatrix * vec4(position,1.);
        worldPoint = p.xyz;
        mirrorPoint = reflectedWorld * p;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec3 worldPoint;
      varying vec4 mirrorPoint;
      uniform sampler2D tDiffuse;
      uniform float mirrorReady;
      uniform vec2 mirrorTexel;
      uniform vec3 aircraftShadow;
      uniform float t, detail, reflections, aircraftVisible;
      ${skyShader}
      // Fine wave slopes fade into a broader highlight below the pixel footprint.
      float waveSlope(float phase) {
        return cos(phase) * (1.-smoothstep(.55,3.1,fwidth(phase)));
      }
      vec3 modernWater(vec2 p, vec3 view, float distanceToEye) {
        float waveTime = t*.65;
        float swell = dot(p,vec2(.089,.061)) + waveTime*.57;
        float bend = sin(dot(p,vec2(.041,-.058)) - waveTime*.32);
        if(detail>.5) {
          float eddy = texture2D(weather,(p+waveTime*.24)*.00064).r;
          bend += 2.6*(eddy-.5);
          swell += .81*sin(dot(p,vec2(-.056,.095))) + 1.3*eddy;
        }
        vec2 swellSlope = vec2(.043,.035)*waveSlope(swell+.85*bend);
        vec2 slope = swellSlope;
        if(detail>.5) {
          slope += vec2(-.048,.083)*waveSlope(dot(p,vec2(-.24,.47))+1.67*bend+waveTime*.86);
          slope += vec2(.036,.020)*waveSlope(dot(p,vec2(.72,.28))-waveTime*1.14+sin(swell));
        }
        if(detail>1.5) {
          vec2 cells = p*.0014+vec2(waveTime*.00028,-waveTime*.00019);
          vec2 gust = vec2(texture2D(weather,cells).r,texture2D(weather,cells+vec2(.29,.17)).r)-.5;
          float streak = dot(p,vec2(.62,-.96))+waveTime*1.33+1.2*sin(swell*.73)+3.8*gust.x;
          slope += vec2(.030,-.049)*waveSlope(streak);
          slope += gust*.084;
          if(detail>2.5) {
            slope += vec2(.020,.029)*waveSlope(dot(p,vec2(1.39,2.13))-waveTime*1.7+sin(streak));
            slope += vec2(-.018,.012)*waveSlope(dot(p,vec2(-2.67,1.14))+waveTime*2.1+5.1*gust.y);
          }
        }
        vec3 n = normalize(vec3(-slope.x,1.,-slope.y));
        vec3 r = reflect(-view,n);
        r.y = max(.008,r.y);
        float incidence = clamp(mix(view.y,dot(view,n),.38),0.,1.);
        float fresnel = .045+.86*pow(1.-incidence,4.4);
        vec3 body = localWater*vec3(.65,.81,.89)*(.89+.32*dot(n,sunDirection));
        vec3 color = body;
        if(reflections>.5) {
          vec3 reflected = normalize(mix(vec3(-view.x,view.y,-view.z),r,.56));
          vec3 skyReflection = daylightSky(reflected,worldPoint,0.,0.);
          float objectCoverage = 0.;
          if(mirrorReady>.5) {
            vec2 projected = mirrorPoint.xy / max(mirrorPoint.w,.0001);
            vec2 dx = dFdx(projected), dy = dFdy(projected);
            // Let the fine waves catch light without scattering thin reflected geometry.
            vec2 limit = .9*mirrorTexel;
            vec2 ripple = clamp(swellSlope*.022+(slope-swellSlope)*.004,-limit,limit);
            vec2 uv = projected + ripple;
            vec2 edge = min(projected,1.-projected);
            float weight = smoothstep(0.,.05,min(edge.x,edge.y))*(1.-smoothstep(180.,460.,distanceToEye));
            if(mirrorPoint.w>0. && weight>0.) {
              vec4 objects = textureGrad(tDiffuse,uv,dx,dy);
              objectCoverage = clamp(objects.a*weight,0.,1.);
              skyReflection = skyReflection*(1.-objectCoverage)+objects.rgb*weight;
            }
          }
          color = mix(body,skyReflection*.82,fresnel*.77);
          vec3 halfVector = normalize(view+sunDirection);
          float cosine = max(dot(n,halfVector),0.);
          float variance = min(.019,dot(fwidth(n),fwidth(n))*.45);
          float roughness = .0065+variance;
          float width = max(.0001,1.-cosine*cosine*(1.-roughness));
          float lobe = roughness*roughness/(width*width);
          color += keyColor*lobe*(.58+1.35*fresnel)*(.0065/roughness)*(1.-objectCoverage);
        }
        if(highClouds>.5 && detail>1.5) {
          vec2 shadowPoint = p+sunDirection.xz*(265./max(.16,sunDirection.y));
          color *= 1.-.10*highVapor(shadowPoint);
        }
        return mix(color,litHorizon(-view)*.97,smoothstep(110.,970.,distanceToEye));
      }
      vec3 classicWater(vec2 p, float distanceToEye) {
        float swell=.5+.5*sin(dot(p,vec2(.052,.072))+.34*t);
        float phase=p.y*1.05+.46*sin(p.x*.43+t*.6)+t*.98;
        float breakup=smoothstep(.32,.84,.5+.5*sin(p.x*.28+sin(p.y*.42)));
        float line=smoothstep(.96,1.,sin(phase))*breakup*(1.-smoothstep(.2,1.4,fwidth(phase)));
        vec3 body=localWater*(.88+.23*swell)+min(1.,detail)*line*.13/(1.+.007*distanceToEye);
        return mix(body,vec3(.59,.76,.73),smoothstep(70.,660.,distanceToEye)*.85);
      }
      void main() {
        vec2 p=worldPoint.xz;
        vec3 toEye=cameraPosition-worldPoint;
        float distanceToEye=length(toEye);
        vec3 view=toEye/max(distanceToEye,.001);
        vec3 color;
        if(classicLighting>.5) {
          color=classicWater(p,distanceToEye);
          if(reflections>.5) color=mix(color,modernWater(p,view,distanceToEye),.32);
        } else color=modernWater(p,view,distanceToEye);
        if(aircraftVisible>.5) {
          vec2 foot = aircraftShadow.xz-sunDirection.xz*aircraftShadow.y/max(.16,sunDirection.y);
          vec2 delta = (p-foot)/vec2(4.4,3.3);
          color *= 1.-.36*exp(-dot(delta,delta))*(1.-smoothstep(3.,24.,aircraftShadow.y));
        }
        gl_FragColor = vec4(color,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    },
  });
  const target = sea.getRenderTarget(), reflection = target.texture;
  reflection.generateMipmaps = true;
  reflection.minFilter = T.LinearMipmapLinearFilter;
  const uniforms = sea.material.uniforms;
  Object.assign(uniforms,skyUniforms,{
    t:skyUniforms.skyTime, reflections:{value:1},
    aircraftShadow:{value:new T.Vector3()}, aircraftVisible:{value:0}, detail:{value:0},
    reflectedWorld:{value:new T.Matrix4()}, mirrorReady:{value:0},
    mirrorTexel:{value:new T.Vector2(1/target.width,1/target.height)},
  });
  sea.rotation.x = -Math.PI/2;
  scene.add(sea);
  const drawMirror = sea.onBeforeRender, inverseSea = new T.Matrix4();
  const viewport = new T.Vector4(), lastProjection = new T.Matrix4();
  let lastCamera, lastTime = -Infinity;
  const lastEye = new T.Vector3(), lastRotation = new T.Quaternion();
  sea.onBeforeRender = (renderer, world, camera) => {
    const now = performance.now();
    if (uniforms.detail.value < 2.5 || !uniforms.reflections.value || camera.position.y <= .12) {
      uniforms.mirrorReady.value = 0;
      return;
    }
    renderer.getCurrentViewport(viewport);
    const scale = Math.min(.55, 896 / Math.max(1,viewport.z,viewport.w));
    const width = Math.max(1, Math.round(viewport.z*scale)), height = Math.max(1, Math.round(viewport.w*scale));
    if (target.width !== width || target.height !== height) {
      target.setSize(width,height);
      uniforms.mirrorTexel.value.set(1/width,1/height);
      uniforms.mirrorReady.value = 0;
    }
    if (uniforms.mirrorReady.value && lastCamera === camera && now-lastTime < 50 &&
        lastProjection.equals(camera.projectionMatrix) &&
        lastEye.distanceToSquared(camera.position) < .000001 && lastRotation.angleTo(camera.quaternion) < .00001) return;
    const alpha = renderer.getClearAlpha(), skyVisible = sky.visible;
    const background = world.background;
    try {
      // Only reflect scene objects. The analytic sky already supplies the water's distant reflection.
      sky.visible = false;
      world.background = null;
      renderer.setClearAlpha(0);
      drawMirror.call(sea,renderer,world,camera);
      uniforms.reflectedWorld.value.multiplyMatrices(uniforms.textureMatrix.value,inverseSea.copy(sea.matrixWorld).invert());
      uniforms.mirrorReady.value = 1;
      lastCamera = camera;
      lastProjection.copy(camera.projectionMatrix);
      lastEye.copy(camera.position);
      lastRotation.copy(camera.quaternion);
      lastTime = now;
    } finally {
      renderer.setClearAlpha(alpha);
      world.background = background;
      sky.visible = skyVisible;
    }
  };
  return sea;
}
