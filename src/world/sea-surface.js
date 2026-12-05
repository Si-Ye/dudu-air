import { PlaneGeometry } from 'three';

// Long triangles crossing the near plane lose depth precision against shallow beaches.
// Keep the cells short near the pilot while the outer water still reaches the horizon.
export function seaSurface(width) {
  const surface = new PlaneGeometry(width, width, 64, 64);
  const vertices = surface.attributes.position;
  const concentrate = n => n * Math.abs(n) / (width / 2);
  for (let i = 0; i < vertices.count; i++) {
    vertices.setXY(i, concentrate(vertices.getX(i)), concentrate(vertices.getY(i)));
  }
  return surface;
}
