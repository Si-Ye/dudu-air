import * as T from 'three';
import { DEFAULT_APPEARANCE, normalizeAppearance, wardrobeItem } from '../club/personal/catalog.js';
import { setParachuteHeadwear, wearable } from './wardrobe-wearables.js';

const states = new WeakMap(), originalMaterial = new WeakMap();
const zones = { flightFur: 0, seatedArm: 1, arm: 2, seatedLeg: 3, leg: 4, standingFur: 5, standingPaw: 6 };
const colors = (item, count) => Array.from({ length: count }, (_, i) => new T.Color(item.colors[i] ?? 0xffffff));

// The pattern uses each mesh's bind coordinates before bone deformation.
// Sleeves, cuffs and soles therefore move with the existing character skin.
const clothingFunctions = `
varying vec3 vWardrobe;
uniform vec3 wardFur[2];
uniform vec3 wardTop[3];
uniform vec3 wardPants[3];
uniform vec3 wardShoes[3];
uniform vec3 wardSocks[3];
uniform ivec4 wardCuts;
uniform bool wardUseFur;
float wardBand(float v, float a, float b) {
  return smoothstep(a-0.006, a+0.006, v) * (1.0-smoothstep(b-0.006, b+0.006, v));
}
float wardStripe(float v, float size) {
  float edge = clamp(fwidth(v) / size, 0.035, 0.19);
  float distance = abs(fract(v / size + 0.19) - 0.5);
  return smoothstep(0.31-edge, 0.31+edge, distance);
}
vec3 wardShirt(vec3 p, float arm, vec3 base) {
  int cut = wardCuts.x;
  if (cut == 0) return base;
  float x = abs(p.x), y = p.y, z = p.z;
  float neck = cut == 2 ? 0.80 - max(0.0, 0.22-x)*0.72 : 0.80;
  float edge = cut == 3 ? 0.19 : cut == 5 ? 0.13 : 0.20;
  float coverage = wardBand(y, edge, neck)*step(-0.53,z);
  if (cut == 4) {
    float bib = wardBand(y,0.29,0.62)*step(x,0.43);
    float straps = wardBand(x,0.215,0.34)*wardBand(y,0.58,0.79);
    coverage = max(bib,straps)*step(0.0,z);
  }
  if (arm >= 0.0) {
    float sleeve = cut == 2 || cut == 6 ? 0.33 : cut == 4 ? 0.0 : cut == 3 ? 0.84 : 0.67;
    coverage = sleeve > 0.0 ? 1.0-smoothstep(sleeve-0.018,sleeve+0.018,arm) : 0.0;
  }
  vec3 cloth = wardTop[0];
  bool front = z > 0.22 && arm < 0.0;
  if (cut == 1) {
    if (front && (x < 0.018 || (y > neck-0.14 && x < 0.24))) cloth = wardTop[1];
    if (front && wardBand(x,0.23,0.49)*wardBand(y,0.37,0.40)>0.65) cloth = wardTop[2];
  } else if (cut == 2) {
    cloth = mix(cloth,wardTop[1],wardStripe(y,0.115));
    if (front && distance(vec2(x,y),vec2(0.18,0.61))<0.032) cloth = wardTop[2];
  } else if (cut == 3) {
    cloth *= 0.89+0.11*cos(y*52.0);
    if (front && x < 0.022) cloth = wardTop[1];
    if (front && distance(vec2(p.x,y),vec2(-0.29,0.57))<0.063) cloth = wardTop[2];
  } else if (cut == 4) {
    if (front && wardBand(x,0.05,0.19)*wardBand(y,0.37,0.51)>0.6) cloth = wardTop[1]*0.75;
    if (front && distance(vec2(x,y),vec2(0.275,0.605))<0.030) cloth = wardTop[2];
  } else if (cut == 5) {
    vec2 dotUV = fract(vec2(p.x + p.z * 0.67,y)/0.22)-0.5;
    float crescent = step(length(dotUV),0.26)*step(0.206,length(dotUV-vec2(0.11,0.024)));
    cloth = mix(cloth,wardTop[1],crescent);
  } else {
    float stripe = wardBand(y,0.52+p.x*0.30,0.59+p.x*0.30);
    if (arm < 0.0) cloth = mix(cloth,wardTop[1],stripe*step(0.0,z));
    else if (arm > 0.16) cloth = wardTop[2];
  }
  if (arm < 0.0 && y-edge<0.035 && cut != 4) cloth = mix(cloth,wardTop[2],0.65);
  return mix(base,cloth,coverage);
}
vec3 wardLower(vec3 p, float down, float toe, vec3 base) {
  int pants = wardCuts.y, shoes = wardCuts.z, socks = wardCuts.w;
  float x = abs(p.x), y = p.y, z = p.z;
  if (pants > 0) {
    float hem = pants == 2 ? 0.38 : pants == 1 ? 0.74 : pants == 4 ? 0.77 : 0.88;
    float coverage = 1.0-smoothstep(hem-0.012,hem+0.012,down);
    vec3 fabric = wardPants[0];
    if (pants == 5) {
      float grid = max(wardStripe(x+z*0.71,0.13),wardStripe(down,0.14));
      fabric = mix(fabric,wardPants[1],grid*0.63);
    }
    if (pants == 1 && z > 0.102 && down > 0.22 && down < 0.46) {
      fabric = mix(fabric,wardPants[2],float(down < 0.28));
      fabric *= 0.85;
    }
    if (pants == 3 && x > 0.48) fabric = mix(fabric,wardPants[1],0.55);
    if (down > hem-0.07 && pants != 5) fabric = wardPants[1];
    base = mix(base,fabric,coverage);
  }
  if (socks > 0) {
    float cuff = socks == 4 ? 0.87 : socks == 3 ? 0.62 : 0.69;
    float coverage = smoothstep(cuff-0.012,cuff+0.012,down);
    vec3 yarn = wardSocks[0];
    if (socks == 1) yarn *= 0.91+0.09*cos(x*132.0+z*138.0);
    if (socks == 2) yarn = mix(yarn,wardSocks[1],wardStripe(down,0.105));
    if (socks == 3) yarn = mix(yarn,wardSocks[1],wardStripe(down + abs(fract((x+z*0.44)/0.17)-0.5)*0.13,0.12));
    if (socks == 5) yarn = mix(yarn,wardSocks[1],step(length(fract(vec2(x+z*0.6,down)/0.16)-0.5),0.23));
    if (down < cuff+0.035) yarn = wardSocks[2];
    base = mix(base,yarn,coverage);
  }
  if (shoes > 0) {
    float rim = shoes == 1 ? 0.87 : shoes == 3 ? 0.76 : shoes == 5 ? 1.05 : 0.93;
    float coverage = smoothstep(rim-0.012,rim+0.012,toe);
    vec3 shoe = wardShoes[0];
    if (shoes == 2 && toe > 1.17) shoe = wardShoes[1];
    if (shoes == 3 && toe < 0.91) shoe = mix(shoe,wardShoes[1],0.74);
    if (shoes == 4 && x > 0.42 && toe < 1.13) shoe = wardShoes[1];
    if (shoes == 5 && toe > 1.15 && z > 0.24) shoe = mix(shoe,wardShoes[1],0.66);
    float laces = wardStripe(toe,0.047);
    if (shoes < 5 && toe > 0.98 && toe < 1.135 && z > 0.14) shoe = mix(shoe,wardShoes[1],laces);
    if (y < WARD_SOLE && coverage > 0.01) shoe = wardShoes[2];
    base = mix(base,shoe,coverage);
  }
  return base;
}
`;

function wardrobeMaterial(original, zone, choices) {
  const source = originalMaterial.get(original) ?? original;
  const { skin, top, pants, shoes, socks } = choices;
  const standing = zone === 'standingFur';
  const body = standing || zone === 'flightFur';
  const lower = pants.cut || shoes.cut || socks.cut;
  const upper = body || zone === 'seatedArm' || zone === 'arm' || zone === 'standingPaw';
  const needsGarment = standing ? top.cut || lower : upper ? top.cut : lower;
  if (skin.id === 'classic' && !needsGarment) return source;
  const material = source.clone();
  originalMaterial.set(material, source);
  material.customProgramCacheKey = () => `dudu-air-wardrobe-${zone}`;
  material.onBeforeCompile = shader => {
    shader.uniforms.wardFur = { value: colors(skin, 2) };
    shader.uniforms.wardTop = { value: colors(top, 3) };
    shader.uniforms.wardPants = { value: colors(pants, 3) };
    shader.uniforms.wardShoes = { value: colors(shoes, 3) };
    shader.uniforms.wardSocks = { value: colors(socks, 3) };
    shader.uniforms.wardCuts = { value: new Int32Array([top.cut || 0, pants.cut || 0, shoes.cut || 0, socks.cut || 0]) };
    shader.uniforms.wardUseFur = { value: skin.id !== 'classic' };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWardrobe;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvWardrobe = position;`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\n#define WARD_SOLE ${standing ? '-0.985' : zone === 'seatedLeg' ? '-0.326' : '-1.11'}\n${clothingFunctions}`);
    const paint = [
      'wardShirt(vWardrobe + vec3(0.0,0.09*smoothstep(0.25,0.71,vWardrobe.y),0.0),-1.0,diffuseColor.rgb)',
      'wardShirt(vWardrobe,clamp((vWardrobe.z-0.11)/0.58,0.0,1.0),diffuseColor.rgb)',
      'wardShirt(vWardrobe,clamp((0.71-vWardrobe.y)/0.89,0.0,1.0),diffuseColor.rgb)',
      'wardLower(vWardrobe,(vWardrobe.z+0.25)/0.85,(vWardrobe.z+0.17)/0.63,diffuseColor.rgb)',
      'wardLower(vWardrobe,clamp(-vWardrobe.y/1.11,0.0,1.2),clamp(-vWardrobe.y/1.12,0.0,1.2)+max(0.0,vWardrobe.z)*0.71,diffuseColor.rgb)',
      'vWardrobe.y < 0.19 ? wardLower(vWardrobe,(0.19-vWardrobe.y)/1.20,-vWardrobe.y+max(0.0,vWardrobe.z)*0.71,diffuseColor.rgb) : wardShirt(vWardrobe + vec3(0.0,0.28*smoothstep(0.20,0.53,vWardrobe.y),0.0),-1.0,diffuseColor.rgb)',
      'wardShirt(vWardrobe,clamp((0.50-vWardrobe.y)/0.43,0.0,1.0),diffuseColor.rgb)',
    ][zones[zone]];
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      if (wardUseFur) {
        float belly = ${body ? 'clamp((diffuseColor.g-0.62)/0.205,0.0,1.0)' : '0.0'};
        diffuseColor.rgb = mix(wardFur[0],wardFur[1],belly) * ${body ? 'clamp(0.45+diffuseColor.g,0.78,1.04)' : '1.0'};
      }
      diffuseColor.rgb = ${paint};`);
  };
  return material;
}

export function setPilotAppearance(pilot, value) {
  const appearance = normalizeAppearance(value);
  const key = Object.values(appearance).join(' ');
  const previous = states.get(pilot);
  if (previous?.key === key) return;
  const choices = Object.fromEntries(Object.entries(appearance).map(([slot, id]) => [slot, wardrobeItem(slot, id)]));
  const materials = new Set();
  pilot.traverse(node => {
    const coverage = node.userData.clothing;
    if (coverage === undefined) return;
    const make = (material, index) => {
      const zone = Array.isArray(coverage) ? coverage[index] : coverage;
      if (zone == null) return material;
      const decorated = wardrobeMaterial(material, zone, choices);
      if (originalMaterial.has(decorated)) materials.add(decorated);
      return decorated;
    };
    node.material = Array.isArray(node.material) ? node.material.map(make) : make(node.material);
  });
  for (const material of previous?.materials ?? []) material.dispose();

  const head = pilot.getObjectByName('飞行员头部');
  head.getObjectByName('衣柜头饰')?.removeFromParent();
  const ornaments = new T.Group();
  ornaments.name = '衣柜头饰';
  for (const slot of ['hat', 'accessory']) {
    const object = wearable(slot, choices[slot]);
    if (!object) continue;
    const standing = head.userData.standingMascot;
    if (slot === 'hat') {
      object.scale.set(standing ? 1.14 : 1.06, 1, standing ? 1.19 : 1.1);
      object.position.z += 0.026;
    } else {
      const offsets = { goggles: .12, spectacles: .19, bow: .16, bandana: .14 };
      const depth = offsets[choices.accessory.id];
      if (depth) object.position.z += depth + (standing ? .046 : 0);
    }
    // Sun brim and cap bill have space above the goggles, even when mixed.
    if (choices.accessory.id === 'goggles' && slot === 'hat' && ['cap', 'sunhat'].includes(choices.hat.id)) object.position.y += 0.046;
    if (slot === 'accessory' && ['earmuffs', 'headset'].includes(choices.accessory.id) && choices.hat.id === 'aviator') {
      object.scale.x = 1.075;
      object.position.y -= 0.040;
    }
    ornaments.add(object);
  }
  if (ornaments.children.length) head.add(ornaments);
  setParachuteHeadwear(pilot, pilot.getObjectByName('可解脱降落伞包')?.visible === true);
  states.set(pilot, { key, materials });
}

export function disposePilotAppearance(pilot) {
  setPilotAppearance(pilot, DEFAULT_APPEARANCE);
  states.delete(pilot);
}
