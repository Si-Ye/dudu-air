export const padInput = { x: 0, y: 0, boost: false, gun: false };

export function clearPadInput() {
  padInput.x = padInput.y = 0;
  padInput.boost = padInput.gun = false;
}
