import * as T from 'three';
import standingModel from '../../assets/models/dudu-standing.bin?url&inline';
import flightModel from '../../assets/models/dudu-flight.bin?url&inline';
import furImage from '../../assets/models/dudu-fur.png';
import eyeImage from '../../assets/models/dudu-eyes.png';

const loader = new T.TextureLoader();
function loadColorTexture(url, name) {
  const texture = loader.load(url);
  texture.name = name;
  texture.colorSpace = T.SRGBColorSpace;
  return texture;
}

const fur = new T.MeshStandardMaterial({ map: loadColorTexture(furImage, '肥嘟嘟绒面'), roughness: .52 });
const nose = new T.MeshStandardMaterial({
  color: new T.Color().setRGB(.194618, .040915, .011612),
  roughness: .46,
});
const eyes = new T.MeshStandardMaterial({ map: loadColorTexture(eyeImage, '肥嘟嘟正视双眼'), roughness: .37 });
const paws = new T.MeshStandardMaterial({ color: 0xedaf25, roughness: .52 });
const flightEyes = eyes.clone();
const blink = { value: 0 };
flightEyes.customProgramCacheKey = () => 'dudu-eye-lid';
flightEyes.onBeforeCompile = shader => {
  shader.uniforms.duduBlink = blink;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform float duduBlink;')
    .replace('#include <map_fragment>', '#include <map_fragment>\n' + [
      'if (duduBlink > 0.0) {',
      '  float edge = (1.0 - duduBlink) * 0.36;',
      '  float lid = smoothstep(edge, edge + 0.026, abs(vMapUv.y - 0.5));',
      '  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.84687, 0.42327, 0.01850), lid);',
      '}',
    ].join('\n'));
};

const strapRows = 25, strapAngles = 72;
function readGeometry(data) {
  const raw = atob(data.slice(data.indexOf(',') + 1));
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const header = new Uint32Array(bytes.buffer, 0, 7);
  const [signature, vertices, indices, ...groups] = header;
  if (signature !== 0x31554444 || indices !== groups.reduce((sum, count) => sum + count, 0)) {
    throw new Error('肥嘟嘟模型数据不完整。');
  }
  const positionData = new Int16Array(bytes.buffer, 28, vertices * 3);
  const uvOffset = 28 + positionData.byteLength;
  const uv = new Uint16Array(bytes.buffer, uvOffset, vertices * 2);
  const indexOffset = uvOffset + uv.byteLength;
  const index = new Uint16Array(bytes.buffer, indexOffset, indices);
  const normalOffset = indexOffset + index.byteLength;
  const normal = new Int8Array(bytes.buffer, normalOffset, vertices * 3);
  const positions = Float32Array.from(positionData, value => value / 12000);
  const geometry = new T.BufferGeometry();
  geometry.setIndex(new T.BufferAttribute(index, 1));
  geometry.setAttribute('position', new T.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new T.BufferAttribute(normal, 3, true));
  geometry.setAttribute('uv', new T.BufferAttribute(uv, 2, true));
  let start = 0;
  groups.forEach((count, i) => {
    if (count) geometry.addGroup(start, count, i);
    start += count;
  });
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const tail = normalOffset + normal.byteLength;
  const radii = tail === bytes.length ? null : new Uint16Array(bytes.buffer, tail + tail % 2, strapRows * strapAngles);
  return { geometry, radii };
}

const standing = readGeometry(standingModel);
const flight = readGeometry(flightModel);

export function makeMascotSurface(isStanding) {
  const model = new T.Mesh(
    (isStanding ? standing : flight).geometry,
    [fur, nose, isStanding ? eyes : flightEyes, paws],
  );
  model.name = isStanding ? '肥嘟嘟站姿网格' : '肥嘟嘟飞行网格';
  model.userData.duduModel = isStanding ? 'standing' : 'flight';
  model.userData.clothing = isStanding
    ? ['standingFur', null, null, 'standingPaw']
    : ['flightFur', null, null, null];
  return model;
}

export function setMascotBlink(value) {
  blink.value = value;
}

export function mascotRadius(theta, y) {
  const fraction = theta / (2 * Math.PI);
  const angle = (fraction - Math.floor(fraction)) * strapAngles;
  const at = T.MathUtils.clamp((y - .52) / (.566) * (strapRows - 1), 0, strapRows - 1);
  const row = Math.min(Math.floor(at), strapRows - 2);
  const column = Math.floor(angle) % strapAngles;
  const next = (column + 1) % strapAngles;
  const data = flight.radii;
  const weight = angle - Math.floor(angle);
  const a = T.MathUtils.lerp(data[row * strapAngles + column], data[row * strapAngles + next], weight);
  const b = T.MathUtils.lerp(data[(row + 1) * strapAngles + column], data[(row + 1) * strapAngles + next], weight);
  return T.MathUtils.lerp(a, b, at - row) / 16000;
}

