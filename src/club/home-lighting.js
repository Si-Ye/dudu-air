import * as T from 'three';
import { installShowWings } from './show-airfoils.js';

export const coastSun = new T.Vector3(-.34, .0008, -1).normalize().applyAxisAngle(new T.Vector3(0,1,0), .58);

function createNoise() {
  const size = 128;
  const pixels = new Uint8Array(size * size);
  let seed = 78013;
  for (let i = 0; i < pixels.length; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    pixels[i] = seed >>> 24;
  }
  const texture = new T.DataTexture(pixels, size, size, T.RedFormat);
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

const noise = createNoise();
const skyVertex = 'varying vec3 ray;void main(){ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';
const waterVertex = 'varying vec3 world;void main(){world=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}';

export function makeCoastMaterials() {
  const time = { value: 0 };
  const uniforms = { time, noiseImage: { value: noise }, sunDir: { value: coastSun } };
  const sky = new T.ShaderMaterial({
    uniforms, vertexShader:skyVertex, side:T.BackSide, depthWrite:false,
    fragmentShader:`uniform sampler2D noiseImage;uniform vec3 sunDir;uniform float time;varying vec3 ray;
    void main(){
      vec3 d=normalize(ray);float h=d.y,sep=length(d-sunDir);
      float toward=pow(max(0.,dot(normalize(d.xz),normalize(sunDir.xz))),6.);
      vec3 c=mix(vec3(.72,.33,.215),vec3(.023,.075,.206),smoothstep(-.016,.21,h));
      c=mix(c,vec3(.018,.059,.16),smoothstep(.19,.63,h)*.78);
      c+=vec3(.86,.245,.024)*pow(toward,5.)*exp(-abs(h-.01)*24.);
      vec2 uv=vec2(atan(d.x,d.z)*.72,h*6.3)+vec2(time*.0007,0.);
      float wisps=texture2D(noiseImage,uv*.13).r*.67+texture2D(noiseImage,uv*.29).r*.33;
      c=mix(c,vec3(1.,.64,.41),smoothstep(.53,.73,wisps)*exp(-abs(h-.04)*29.)*toward*.56);
      c+=vec3(1.,.45,.085)*exp(-sep*76.) + vec3(2.5,1.95,.96)*(1.-smoothstep(.009,.011,sep));
      gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
    }` });
  const sea = new T.ShaderMaterial({
    uniforms, vertexShader:waterVertex,
    fragmentShader:`uniform sampler2D noiseImage;uniform vec3 sunDir;uniform float time;varying vec3 world;
    float seaNoise(vec2 p){return texture2D(noiseImage,p).r-.5;}
    void main(){
      vec3 eye=cameraPosition-world;float dist=length(eye);vec3 v=eye/dist;
      vec2 p=world.xz;float t=time*.075;
      float roll=seaNoise(p*.007+vec2(t*.055,-t*.02));
      float longwave=seaNoise(vec2(p.x*.012,p.y*.029)+roll*.025+t*.014);
      float a=seaNoise(vec2(p.x*.016+p.y*.005,p.y*.062)+vec2(-t*.054,t*.044));
      float b=seaNoise(vec2(p.x*.039,p.y*.105)+vec2(t*.044,t*.021));
      float small=1.-smoothstep(70.,440.,dist);
      vec3 n=normalize(vec3((a*.14+b*.11*small+longwave*.10),1.,(longwave*.16+roll*.14+b*.08)));
      float fr=pow(1.-clamp(dot(n,v),0.,1.),3.);
      float angle=max(0.,dot(reflect(-sunDir,n),v));
      float scatter=pow(angle,180.)*.08+pow(angle,900.)*.39+pow(angle,3100.)*.85;
      vec3 c=mix(vec3(.009,.064,.112),vec3(.048,.109,.183),fr);
      c*=1.+a*.20+longwave*.32;
      c+=vec3(1.28,.52,.12)*scatter*(.78+small*.6);
      float horizon=smoothstep(115.,1400.,dist);
      c=mix(c,vec3(.31,.26,.28)+vec3(.33,.13,.045)*pow(max(dot(-v,sunDir),0.),34.),horizon*.85);
      gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
    }` });
  return { time, sky, sea };
}

export function polishAirframe(rig) {
  const painted = new Map();
  rig.traverse(node=>{ if (node.name.endsWith('挂弹') || node.name === '双翼整流罩与挂架') node.visible=false; });
  function coat(material) {
    if (!material.isMeshStandardMaterial || material.transparent) return material;
    if (!painted.has(material)) {
      const finish = new T.MeshPhysicalMaterial({
        color: material.color, map: material.map, side: material.side, vertexColors: material.vertexColors,
        metalness: Math.max(.10, material.metalness), roughness: Math.min(.42, material.roughness),
        clearcoat: .72, clearcoatRoughness: .28, specularIntensity: .66,
      });
      painted.set(material, finish);
    }
    return painted.get(material);
  }
  rig.traverse(node => {
    if (node.userData.livery === true) node.material = Array.isArray(node.material)
      ? node.material.map(coat) : coat(node.material);
  });
  const hood=rig.getObjectByName('红色珐琅仪表台');
  if(hood)hood.material=new T.MeshStandardMaterial({color:0x8c4030,roughness:.42,metalness:.14});
  const consoleGroup=rig.getObjectByName('座舱仪表总成');
  if(consoleGroup){consoleGroup.position.y-=.24;consoleGroup.scale.y*=.67;}

  const glass=rig.getObjectByName('座舱挡风玻璃');
  if(glass){
    const windscreen=new T.MeshPhysicalMaterial({color:0xc6deed,transparent:true,opacity:.22,side:T.DoubleSide,
      roughness:.14,metalness:.12,clearcoat:1,clearcoatRoughness:.10,depthWrite:false});
    windscreen.forceSinglePass=true;
    windscreen.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
        float glance=pow(1.-abs(dot(normal,normalize(vViewPosition))),2.);
        float highlight=smoothstep(.65,.96,dot(reflect(-normalize(vViewPosition),normal),normalize(vec3(-.48,.67,.57))));
        outgoingLight+=vec3(.72,.44,.18)*(highlight+.26*glance);
        diffuseColor.a=clamp(.12+.30*glance+.43*highlight,.12,.73);
        #include <opaque_fragment>`);
    };
    glass.material=windscreen;
  }
  const rivets = new T.InstancedMesh(new T.SphereGeometry(.013, 8, 5),
    new T.MeshStandardMaterial({ color: 0xcfaa84, metalness: .39, roughness: .47 }), 16);
  const mark = new T.Object3D();
  for (let i = 0; i < rivets.count; i++) {
    const angle = i / rivets.count * Math.PI * 2;
    mark.position.set(2.47, .076 + Math.cos(angle) * .505, Math.sin(angle) * .597);
    mark.updateMatrix();
    rivets.setMatrixAt(i, mark.matrix);
  }
  rig.add(rivets);
  installShowWings(rig);
}

// Bind to the silhouette and world sun vector. Shared flight and hangar materials keep their own shaders.
export function sunsetEdgeLight(rig) {
  const variants=new Map();
  const toward=coastSun.clone();toward.y=.24;toward.normalize();
  // A back-face shell draws only the exposed ear contour. The opaque fur covers the inner folds.
  const earRim=new T.ShaderMaterial({
    side:T.BackSide, depthWrite:false, uniforms:{sunset:{value:toward}},
    vertexShader:`uniform vec3 sunset;varying float glow;
      void main(){
        vec3 n=normalize(normalMatrix*normal);
        float sunward=dot(n,normalize(mat3(viewMatrix)*sunset));
        glow=smoothstep(1.48,1.72,position.y)*smoothstep(-.25,.42,sunward);
        vec4 viewPosition=modelViewMatrix*vec4(position,1.);
        viewPosition.xyz+=n*.009*glow;
        gl_Position=projectionMatrix*viewPosition;
      }`,
    fragmentShader:`varying float glow;void main(){
      if(glow<.1)discard;
      gl_FragColor=vec4(mix(vec3(.60,.23,.035),vec3(1.60,.88,.22),glow),1.);
      #include <colorspace_fragment>
    }`,
  });
  const earMeshes=[];
  function material(original){
    if(variants.has(original))return variants.get(original);
    if(original.map?.name==='肥嘟嘟绒面'){
      const copy=original.clone();copy.color.multiply(new T.Color().setRGB(1.08,.84,.68));
      variants.set(original,copy);return copy;
    }
    if(original.name!=='展翼烤漆')return original;
    const copy=original.clone();
    copy.metalness=0;copy.roughness=.72;copy.clearcoat=0;copy.specularIntensity=0;
    copy.customProgramCacheKey=()=>original.customProgramCacheKey()+'-coast-wing-edge';
    copy.onBeforeCompile=(shader,renderer)=>{
      original.onBeforeCompile.call(original,shader,renderer);
      shader.uniforms.sunsetVector={value:toward};
      shader.fragmentShader='uniform vec3 sunsetVector;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
        vec3 L=normalize(mat3(viewMatrix)*sunsetVector);
        float width=clamp(fwidth(paintPoint.y)*1.4,.009,.035);
        float front=1.-smoothstep(.002,.002+width,paintPoint.y);
        float back=1.-smoothstep(.002,.002+width,1.-paintPoint.y);
        float tip=smoothstep(.985,.998,paintPoint.x);
        float lit=smoothstep(-.65,.4,dot(normal,L));
        float edge=max(max(back,front*.42),tip*.40);
        outgoingLight*=.9+.1*sin(clamp(paintPoint.y,0.,1.)*3.14159);
        outgoingLight=mix(outgoingLight,vec3(1.65,.79,.19),edge*(.54+.43*lit));
        #include <opaque_fragment>`);
    };
    variants.set(original,copy);return copy;
  }
  rig.traverse(mesh=>{
    if(!mesh.isMesh)return;
    if(mesh.userData.duduModel==='flight')earMeshes.push(mesh);
    mesh.material=Array.isArray(mesh.material)?mesh.material.map(material):material(mesh.material);
  });
  for(const fur of earMeshes){
    const outline=new T.Mesh(fur.geometry,earRim);
    outline.renderOrder=1;fur.add(outline);
  }
}

export function addGrain(material, amount, scale) {
  material.customProgramCacheKey = () => 'home-material-grain';
  material.onBeforeCompile = shader => {
    shader.uniforms.homeGrain = { value: noise };
    shader.uniforms.grainScale = { value: scale };
    shader.uniforms.grainAmount = { value: amount };
    shader.vertexShader = 'varying vec3 grainPoint;\n' + shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\ngrainPoint=(modelMatrix*vec4(position,1.)).xyz;');
    shader.fragmentShader = [
      'varying vec3 grainPoint;uniform sampler2D homeGrain;uniform float grainScale,grainAmount;',
      shader.fragmentShader.replace('#include <color_fragment>', [
        '#include <color_fragment>',
        'vec2 uvGrain=(grainPoint.xz+vec2(grainPoint.y*.79,grainPoint.y*.64))*grainScale;',
        'float grain=texture2D(homeGrain,uvGrain).r*.72+texture2D(homeGrain,uvGrain*.23).r*.28;',
        'diffuseColor.rgb*=1.+(grain-.5)*grainAmount;',
      ].join('\n')),
    ].join('\n');
  };
}

