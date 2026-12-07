export const padInput = { x: 0, y: 0, boost: false, gun: false, brake: false };

export function clearPadInput() {
  padInput.x = padInput.y = 0;
  padInput.boost = padInput.gun = padInput.brake = false;
}
