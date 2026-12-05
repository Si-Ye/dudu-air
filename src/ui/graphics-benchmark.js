import * as T from 'three';
import { camera, canvas, renderer } from '../core/renderer.js';
import { graphicsDefaults, meetsGraphicsTarget, percentile, selectMeasuredGraphics } from '../core/graphics-preferences.js';
import { rig } from '../models/aircraft.js';
import { createFlightTestDraw } from '../world/flight-lighting.js';
import { flightPixelRatio } from './quality.js';

const warmupFrames = 4;
const measuredFrames = 40;

function nextFrame(signal) {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const id = requestAnimationFrame(now => {
      signal.removeEventListener('abort', abort);
      resolve(now);
    });
    function abort() {
      cancelAnimationFrame(id);
      reject(signal.reason);
    }
    signal.addEventListener('abort', abort, { once: true });
  });
}

async function getAutoTarget(signal) {
  let previous = await nextFrame(signal);
  const intervals = [];
  for (let i = 0; i < 6; i++) {
    const now = await nextFrame(signal);
    intervals.push(now - previous);
    previous = now;
  }
  const interval = percentile(intervals, .8);
  return interval <= 9 ? 120 : interval <= 21 ? 60 : 30;
}

async function measureLevel({ level, width, height, flight, sampleCamera, anchor, gl, signal }) {
  const ratio = flightPixelRatio(level, width, height, graphicsDefaults);
  const target = new T.WebGLRenderTarget(
    Math.max(1, Math.floor(width * ratio)),
    Math.max(1, Math.floor(height * ratio)),
    { samples: gl.getContextAttributes()?.antialias ? Math.min(4, gl.getParameter(gl.MAX_SAMPLES)) : 0 },
  );
  target.texture.colorSpace = renderer.outputColorSpace;
  const lookAt = anchor.clone().add(new T.Vector3(0, -6, -4));
  const costs = [], intervals = [], pixel = new Uint8Array(4);
  let previous;
  let minCalls = Infinity;
  let firstFrameMs;

  try {
    for (let i = 0; i <= warmupFrames + measuredFrames; i++) {
      const now = await nextFrame(signal);
      signal.throwIfAborted();
      if (gl.isContextLost()) throw new Error('WebGL context lost');
      if (i >= warmupFrames + 1) intervals.push(now - previous);
      if (i === warmupFrames + measuredFrames) break;
      previous = now;
      // Sweep a short fly-by so several parts of the current coast and cloud bank are visible.
      const angle = .52 + .46 * Math.sin(2 * Math.PI * i / measuredFrames);
      sampleCamera.position.set(Math.sin(angle) * 22, 6.5, Math.cos(angle) * 22).add(anchor);
      sampleCamera.lookAt(lookAt);
      const oldTarget = renderer.getRenderTarget();
      const oldFace = renderer.getActiveCubeFace();
      const oldMipmap = renderer.getActiveMipmapLevel();
      const start = performance.now();
      try {
        renderer.setRenderTarget(target);
        flight.draw(sampleCamera, anchor, level);
        // Flush the real draw work before timing. An empty RAF or queued GPU submission can look deceptively fast.
        renderer.readRenderTargetPixels(target, target.width >> 1, target.height >> 1, 1, 1, pixel);
        if (i === 0) firstFrameMs = performance.now() - start;
        if (gl.isContextLost()) throw new Error('WebGL context lost');
        if (i >= warmupFrames) {
          costs.push(performance.now() - start);
          minCalls = Math.min(minCalls, renderer.info.render.calls);
        }
      } finally {
        renderer.setRenderTarget(oldTarget, oldFace, oldMipmap);
      }
    }
    if (!minCalls || !costs.length || !intervals.length) throw new Error('No flight frames rendered');
    return { level, firstFrameMs, frames: costs.length, renderMs: percentile(costs, .95), frameMs: percentile(intervals, .95), minCalls };
  } finally {
    target.dispose();
  }
}

export async function testFlightGraphics({ target, signal, onProgress }) {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  const gl = renderer.getContext();
  if (!width || !height || gl.isContextLost()) throw new Error('Flight renderer unavailable');
  const fps = target === 'auto' ? await getAutoTarget(signal) : Number(target);
  signal.throwIfAborted();
  const sampleCamera = new T.PerspectiveCamera(camera.fov, width / height, camera.near, camera.far);
  const anchor = rig.position.clone();
  const flight = createFlightTestDraw();
  const tested = [];
  try {
    for (const level of [2, 1, 0]) {
      onProgress(level, fps);
      const sample = await measureLevel({ level, width, height, flight, sampleCamera, anchor, gl, signal });
      tested.push(sample);
      if (meetsGraphicsTarget(sample.renderMs, sample.frameMs, fps, sample.firstFrameMs)) break;
    }
    return selectMeasuredGraphics(tested, fps, target === 'auto');
  } finally {
    flight.dispose();
  }
}

