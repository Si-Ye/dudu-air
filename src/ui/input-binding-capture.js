let pending;
export const gamepadBindingPending = () => Boolean(pending);
export function armGamepadBinding(kind, accept) { pending = { kind, accept, pads: new Map() }; }
export function cancelGamepadBinding() { pending = null; }

export function captureGamepadBinding(pad, onCapture = () => {}) {
  if (!pending) return false;
  let state = pending.pads.get(pad.index);
  if (!state) {
    state = {
      baseline: pad.axes.map((value, index) => pad.mapping === 'standard' && index < 4 ? 0 : value),
      neutral: pad.buttons.every(button => !button.pressed && button.value < .35),
      activeAxes: pad.axes.map((value, index) => pad.mapping !== 'standard' || index >= 4 || Math.abs(value) < .35),
    };
    pending.pads.set(pad.index, state);
    return false;
  }
  if (pending.kind === 'buttons' && !state.neutral) {
    state.neutral = pad.buttons.every(button => !button.pressed && button.value < .35);
    return false;
  }
  const index = pending.kind === 'buttons'
    ? pad.buttons.findIndex(button => button.pressed || button.value > .6)
    : pad.axes.findIndex((value, index) => {
      if (state.activeAxes[index]) return Math.abs(value - state.baseline[index]) > .65;
      if (Math.abs(value) < .35) state.activeAxes[index] = true;
      return false;
    });
  if (index !== -1) {
    const { kind, accept } = pending;
    const { baseline } = state;
    pending = null;
    onCapture(pad);
    if (kind === 'buttons') accept(index);
    else {
      const center = Math.abs(baseline[index]) < .2 ? 0 : baseline[index];
      accept((index + 1) * Math.sign(pad.axes[index] - baseline[index]), center);
    }
  }
  return index !== -1;
}
