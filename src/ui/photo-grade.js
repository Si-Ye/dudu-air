import * as T from 'three';
import { canvas, renderer } from '../core/renderer.js';

const photoGrades = [
  ['original', '原片', '#77bbcc', '#f0e4b3'],
  ['gold', '暖阳', '#c58049', '#ffdb91'],
  ['marine', '海蓝', '#217caf', '#a7dcd9'],
  ['dusk', '暮色', '#6c527a', '#cc9da9'],
  ['film', '胶片', '#776755', '#d4bc8c'],
  ['mono', '黑白', '#394149', '#e3e7ea'],
  ['teal', '青橙', '#377e77', '#f3a376'],
  ['pastel', '柔雾', '#a4b9bb', '#f1d7dc'],
  ['clear', '通透', '#4e96a4', '#f1f9e1'],
];

const uniforms = { sourceFrame: { value: null }, grade: { value: 0 } };
const material = new T.ShaderMaterial({
  uniforms,
  depthTest: false,
  depthWrite: false,
  toneMapped: false,
  vertexShader: `
    varying vec2 frameUv;
    void main() {
      frameUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `,
  // The default framebuffer already contains display-space color.
  fragmentShader: `
    uniform sampler2D sourceFrame;
    uniform int grade;
    varying vec2 frameUv;

    float photoLuminance(vec3 c) {
      return dot(c, vec3(0.2126, 0.7152, 0.0722));
    }

    vec3 adjust(vec3 c, float saturation, float contrast, float exposure) {
      return (mix(vec3(photoLuminance(c)), c, saturation) - 0.5) * contrast + 0.5 + exposure;
    }

    void main() {
      vec3 c = texture2D(sourceFrame, frameUv).rgb;
      float luma = photoLuminance(c);
      float highlights = smoothstep(0.28, 0.88, luma);
      if (grade == 1) {
        c = adjust(c, 1.10, 1.03, 0.01) * vec3(1.07, 1.01, 0.86) + vec3(0.02, 0.0, 0.0);
      } else if (grade == 2) {
        c = adjust(c, 1.15, 1.08, -0.03) * vec3(0.88, 1.02, 1.10) + vec3(0.0, 0.01, 0.03);
      } else if (grade == 3) {
        c = adjust(c, 0.79, 1.06, -0.07) * vec3(1.04, 0.90, 1.05);
        c += mix(vec3(0.052, 0.007, 0.12), vec3(0.10, 0.015, 0.02), highlights);
      } else if (grade == 4) {
        c = adjust(c, 0.65, 0.92, 0.0) * vec3(1.02, 0.93, 0.76) + vec3(0.053, 0.038, 0.028);
        float edge = smoothstep(0.21, 0.70, length(frameUv - 0.5));
        float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        c = c * (1.0 - 0.21 * edge) + (grain - 0.5) * 0.03;
      } else if (grade == 5) {
        c = vec3(photoLuminance(c * vec3(1.10, 1.0, 0.86)));
        c = adjust(c, 0.0, 1.24, -0.035);
      } else if (grade == 6) {
        c = adjust(c, 1.08, 1.16, -0.015);
        c += mix(vec3(-0.055, 0.09, 0.078), vec3(0.115, 0.024, -0.028), highlights);
      } else if (grade == 7) {
        c = adjust(c, 0.67, 0.8, 0.037);
        c = mix(c, vec3(0.99, 0.91, 0.93), 0.16);
      } else if (grade == 8) {
        c = clamp(adjust(c, 1.26, 1.19, -0.025), 0.0, 1.0);
        c = mix(c, c * c * (3.0 - 2.0 * c), 0.29);
      }
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }
  `,
});

const passCamera = new T.Camera();
const pass = new T.Mesh(new T.PlaneGeometry(2, 2), material);
pass.frustumCulled = false;

function releasePhotoFrame() {
  uniforms.sourceFrame.value?.dispose();
  uniforms.sourceFrame.value = null;
}

function capturePhotoFrame() {
  const { width, height } = canvas;
  let frame = uniforms.sourceFrame.value;
  if (!frame || frame.image.width !== width || frame.image.height !== height) {
    releasePhotoFrame();
    frame = uniforms.sourceFrame.value = new T.FramebufferTexture(width, height);
    // An opaque drawing buffer has no alpha channel to copy into an RGBA texture.
    if (!renderer.getContext().getContextAttributes().alpha) {
      frame.format = T.RGBFormat;
      frame.internalFormat = 'RGB8';
    }
  }
  renderer.copyFramebufferToTexture(frame);
}

function drawPhotoGrade(grade) {
  uniforms.grade.value = grade;
  renderer.render(pass, passCamera);
}

export { capturePhotoFrame, drawPhotoGrade, releasePhotoFrame, photoGrades };
