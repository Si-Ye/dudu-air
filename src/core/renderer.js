import * as T from 'three';

const $ = (id) => document.getElementById(id),
  canvas = $('view');

let renderer;

try {
  renderer = new T.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: false,
    powerPreference: 'high-performance',
  });
} catch (e) {
  $('error').hidden = false;
  $('error').textContent = '此表演需要 WebGL 2。请在浏览器中启用图形加速后重新打开。';
  throw e;
}

renderer.setPixelRatio(Math.min(devicePixelRatio, 1.65));

const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(35, 1, 0.1, 1700);

export { $, camera, canvas, renderer, scene };
