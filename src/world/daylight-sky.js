import * as T from 'three';
import { colorsNow, daylight } from './regions.js';

// A periodic noise field with mipmaps keeps the high cloud deck stable at the horizon.
const size = 128, field = new Uint8Array(size * size);
let seed = 780931;
for (let i = 0; i < field.length; i++) {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  field[i] = seed >>> 24;
}
const weather = new T.DataTexture(field, size, size, T.RedFormat);
weather.wrapS = weather.wrapT = T.RepeatWrapping;
weather.magFilter = T.LinearFilter;
weather.minFilter = T.LinearMipmapLinearFilter;
weather.generateMipmaps = true;
weather.needsUpdate = true;

export const skyUniforms = {
  zenith:{value:colorsNow[0]}, airColor:{value:colorsNow[1]}, localWater:{value:colorsNow[2]}, keyColor:{value:colorsNow[3]},
  sunDirection:daylight.direction, sunGlow:daylight.glow, weather:{value:weather},
  skyTime:{value:0}, highClouds:{value:1}, classicLighting:{value:0},
};

export const cloudDeck = `
uniform sampler2D weather;
uniform float skyTime, highClouds;
float highVapor(vec2 world) {
  vec2 uv = (world + skyTime * vec2(.41, -.24)) * vec2(.000055,.00016);
  float bank = texture2D(weather, uv).r;
  float fold = texture2D(weather, uv*2.07 + vec2(.19,.34)).r;
  float veil = texture2D(weather, uv*5.13 + vec2(.45,fold*.007)).r;
  return smoothstep(.47,.72,bank*.54 + fold*.31 + veil*.15);
}
`;

export const skyShader = cloudDeck + `
uniform vec3 zenith, airColor, keyColor, sunDirection;
uniform float sunGlow, classicLighting;
uniform vec3 localWater;
vec3 litHorizon(vec3 ray) {
  float side = dot(normalize(ray.xz + vec2(.00001)), normalize(sunDirection.xz));
  return mix(airColor, keyColor, smoothstep(-.13,.96,side) * (sunGlow+.08));
}
vec3 daylightSky(vec3 ray, vec3 eye, float detail, float disk) {
  if(classicLighting>.5) {
    vec3 upper=mix(airColor,zenith,smoothstep(-.16,.31,ray.y));
    return mix(upper,localWater,smoothstep(0.,.42,-ray.y));
  }
  float up = max(ray.y, 0.);
  float column = 1.-exp(-5.6*up);
  vec3 horizon = litHorizon(ray);
  vec3 blue = zenith * vec3(.30,.51,.88);
  vec3 color = mix(horizon*.97, blue, column);
  float angular = length(ray-sunDirection);
  float glow = exp(-angular*4.8);
  color += keyColor*(.24*glow + .38*exp(-angular*21.));
  if(detail>.5 && highClouds>.5 && ray.y>.022) {
    vec2 atHeight = eye.xz + ray.xz*(265.-min(eye.y,245.))/max(.022,ray.y);
    float vapor = highVapor(atHeight);
    float coverage = vapor*smoothstep(.022,.21,ray.y)*(.21+.16*glow);
    color = mix(color,mix(airColor,keyColor,.55+.30*glow)*1.18,coverage);
  }
  float edge = max(.0007, fwidth(angular));
  color += keyColor * disk * (1.-smoothstep(.012-edge,.012+edge,angular))*6.;
  return color;
}
`;
