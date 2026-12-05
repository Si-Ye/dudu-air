import * as T from 'three';

const $ = (id) => document.getElementById(id),
  canvas = $('view');

const renderer = new T.WebGLRenderer({
  canvas, antialias:true, alpha:false, powerPreference:'high-performance',
});

renderer.setPixelRatio(Math.min(devicePixelRatio, 1.65));

const scene = new T.Scene(),
  camera = new T.PerspectiveCamera(35, 1, 0.1, 1700);

export { $, camera, canvas, renderer, scene };
