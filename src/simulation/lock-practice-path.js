export const practiceStations = {
  cross: { x: -96, y: 48, z: 45, q: [0, 0, 0, 1] },
  cover: { x: -57, y: 14.5, z: -60, q: [0, 0, 0, 1] },
};

export function practicePosition(exercise, index, time) {
  if (exercise === 'cover') {
    return index === 0
      ? [-13 + 4 * Math.sin(time * .75), 14.5, -60 + 8 * Math.cos(time * .56)]
      : [-19 + 2 * Math.sin(time * .6), 28 + 1.6 * Math.sin(time * .52), -73 + 3 * Math.sin(time * .48)];
  }
  return index === 0
    ? [-47 + 5 * Math.sin(time * .52), 48.5 + .9 * Math.sin(time * .73), 45.5 + 9 * Math.sin(time * .72)]
    : [-64 + 5 * Math.sin(time * .62), 49.5 + .9 * Math.sin(time * .84), 45 + 11 * Math.cos(time * .74)];
}
