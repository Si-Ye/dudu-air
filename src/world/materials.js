import * as T from 'three';
import { mat } from '../core/geometry.js';
import { cloudDeck, skyUniforms } from './daylight-sky.js';
import atlasUrl from '../../assets/environment/environment-albedo.webp';

const atlasReady = { value: 0 };
const environmentAtlas = new T.TextureLoader().load(atlasUrl, () => {
  atlasReady.value = 1;
});
environmentAtlas.colorSpace = T.SRGBColorSpace;
environmentAtlas.anisotropy = 2;
environmentAtlas.minFilter = T.LinearMipmapLinearFilter;

const surface = Object.freeze({
  turf: 0, sand: 1, slate: 2, snow: 3, sandstone: 4,
  coral: 5, timber: 6, tile: 7, metal: 8, plain: -1,
});

// Color ratios keep the island's vertex palette and the prop's painted color.
// Mirror the samples at their edges and use the unwrapped derivatives for mips.
const atlasShader = `
uniform sampler2D environmentAtlas;
uniform float environmentReady;
const vec3 environmentMean[9] = vec3[9](
  vec3(.258,.283,.068), vec3(.880,.604,.352), vec3(.258,.262,.198),
  vec3(.761,.791,.880), vec3(.665,.212,.098), vec3(.831,.658,.456),
  vec3(.546,.258,.105), vec3(.624,.209,.102), vec3(.198,.301,.235)
);
vec3 surfaceColor(vec2 uv, int tile) {
  vec2 mirrorPhase = fract(uv * .5 + .5) * 2. - 1.;
  vec2 cell = vec2(float(tile % 3), float(tile / 3));
  vec2 pixels = 128. * cell + 16.5 + 95. * abs(mirrorPhase);
  vec2 sampleUV = vec2(pixels.x, 512. - pixels.y) / 512.;
  vec2 gradient = vec2(95., -95.) / 512. * mix(vec2(-1.), vec2(1.), step(0., mirrorPhase));
  vec2 dx = dFdx(uv), dy = dFdy(uv);
  float footprint = 95.*max(length(dx),length(dy));
  vec3 sampleColor = textureGrad(environmentAtlas, sampleUV, dx*gradient, dy*gradient).rgb;
  return mix(sampleColor,environmentMean[tile],smoothstep(8.,24.,footprint));
}
vec3 surfaceDetail(vec2 uv, int tile) {
  return surfaceColor(uv, tile) / environmentMean[tile];
}
vec3 stoneDetail(vec3 p, vec3 normal, int tile) {
  vec3 weight = abs(normal);
  weight *= weight;
  return surfaceDetail(p.zy, tile) * weight.x +
    surfaceDetail(p.xz, tile) * weight.y +
    surfaceDetail(p.xy, tile) * weight.z;
}
`;

const terrainPaint = `
uniform int terrainBiome;
varying vec3 landPosition;
varying vec3 landNormal;
varying float landLevel;
void paintTerrain(inout vec3 color) {
  if (environmentReady < .5) return;
  float clarity = 1. - smoothstep(112., 245., length(vViewPosition));
  vec3 p = landPosition;
  vec3 n = normalize(landNormal + vec3(0., .0001, 0.));
  float slope = 1. - abs(n.y);
  float coast = 1. - smoothstep(.034, .15, landLevel);
  float rockiness = max(smoothstep(.23, .69, slope), smoothstep(.55, .86, landLevel));
  vec2 fieldUV = p.xz / 14. + vec2(sin(p.z * .13), cos(p.x * .10)) * .14;
  vec3 detail;
  vec3 paint = color;
  if (terrainBiome == 3) {
    vec3 strata = vec3(p.x / 19., (p.y + .6 * sin(p.x * .17)) / 13., p.z / 19.);
    vec3 side = mix(surfaceDetail(strata.xy, 4), surfaceDetail(strata.zy, 4),
      smoothstep(.28, .72, abs(n.x)));
    vec3 top = surfaceDetail(vec2((p.x + .37 * p.z) / 18., strata.y + .05 * p.z), 4);
    detail = mix(top, side, smoothstep(.17, .61, slope));
    paint *= mix(vec3(1.), vec3(1.13, .91, .78), smoothstep(.10, .42, landLevel) * .55);
  } else if (terrainBiome == 2) {
    float snowLine = smoothstep(.40, .63, landLevel - slope * .11);
    detail = mix(stoneDetail(p / 17., n, 2), surfaceDetail(fieldUV, 3), snowLine);
    paint = mix(color, vec3(.79, .86, .91), snowLine * .66);
  } else {
    vec3 meadow = mix(surfaceDetail(fieldUV, 0),
      stoneDetail(p / 15., n, terrainBiome == 1 ? 5 : 2), rockiness);
    detail = mix(meadow, surfaceDetail(fieldUV, 1), coast);
    if (terrainBiome == 1) {
      paint = mix(color, vec3(.80, .64, .41), coast * .31);
    }
  }
  color = mix(color, paint * clamp(detail, .54, 1.48), clarity * .84);
}
`;

function bindAtlas(shader) {
  shader.uniforms.environmentAtlas = { value: environmentAtlas };
  shader.uniforms.environmentReady = atlasReady;
  for (const key of ['weather','skyTime','highClouds','sunDirection']) shader.uniforms[key] = skyUniforms[key];
  shader.vertexShader = 'varying vec3 sunSamplePosition;\n' + shader.vertexShader.replace('#include <project_vertex>', `
    #include <project_vertex>
    vec4 cloudPoint = vec4(transformed,1.);
    #ifdef USE_INSTANCING
      cloudPoint = instanceMatrix * cloudPoint;
    #endif
    sunSamplePosition = (modelMatrix * cloudPoint).xyz;
  `);
  shader.fragmentShader = cloudDeck + '\nuniform vec3 sunDirection; varying vec3 sunSamplePosition;\n' +
    shader.fragmentShader.replace('#include <lights_fragment_end>', `
      #include <lights_fragment_end>
      if (highClouds>.5) {
        vec2 projected = sunSamplePosition.xz + sunDirection.xz*((265.-sunSamplePosition.y)/max(.16,sunDirection.y));
        reflectedLight.directDiffuse *= 1.-.26*highVapor(projected);
      }
    `);
}

function terrainMaterial(biome) {
  const material = mat(0xffffff, { vertexColors: true, side: T.DoubleSide, metalness: 0, roughness: 0.99 });
  material.customProgramCacheKey = () => 'terrain-albedo-atlas';
  material.onBeforeCompile = shader => {
    bindAtlas(shader);
    shader.uniforms.terrainBiome = { value: biome };
    shader.vertexShader = `
      attribute float surfaceLevel;
      varying vec3 landPosition;
      varying vec3 landNormal;
      varying float landLevel;
    ` + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      landPosition = position;
      landNormal = objectNormal;
      landLevel = surfaceLevel;
    `);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <color_pars_fragment>', '#include <color_pars_fragment>\n' + atlasShader + terrainPaint)
      .replace('#include <color_fragment>', '#include <color_fragment>\npaintTerrain(diffuseColor.rgb);');
  };
  return material;
}

const landmarkMaterial = mat(0xffffff, { roughness: 0.92, metalness: 0, side: T.DoubleSide });
landmarkMaterial.customProgramCacheKey = () => 'landmark-albedo-atlas';
landmarkMaterial.onBeforeCompile = shader => {
  bindAtlas(shader);
  shader.vertexShader = `
    attribute vec3 surfacePaint;
    flat varying vec3 propPaint;
    varying vec2 propUV;
  ` + shader.vertexShader.replace('#include <begin_vertex>', `
    #include <begin_vertex>
    propPaint = surfacePaint;
    propUV = uv;
  `);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <color_pars_fragment>', `#include <color_pars_fragment>
      ${atlasShader}
      flat varying vec3 propPaint;
      varying vec2 propUV;
    `)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      if (propPaint.x == 8.) roughnessFactor = .36;
      else if (propPaint.x == 7.) roughnessFactor = .55;
    `)
    .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      if (propPaint.x == 8.) metalnessFactor = .46;
    `)
    .replace('#include <color_fragment>', `#include <color_fragment>
      if (propPaint.x >= 0. && environmentReady > .5) {
        float clarity = 1. - smoothstep(80., 205., length(vViewPosition));
        vec3 detail = surfaceDetail(propUV * propPaint.yz, int(propPaint.x));
        diffuseColor.rgb *= mix(vec3(1.), clamp(detail, .43, 1.75), clarity * .9);
      }
    `);
};

export { environmentAtlas, landmarkMaterial, surface, terrainMaterial };
