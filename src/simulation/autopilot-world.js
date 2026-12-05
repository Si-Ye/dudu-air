import { Box3 } from 'three';
import { terrainAt } from '../world/collision.js';
import { fleet, outcrops, piers } from '../world/harbors.js';
import { landmarkSites } from '../world/landmarks.js';
import { mapDepth, mapWidth, worldDelta } from '../world/regions.js';

let fixedObstacles, vessels;

function bounds(object, root, x, z) {
  object.updateWorldMatrix(true, true);
  const { min, max } = new Box3().setFromObject(object);
  return {
    x: x + (min.x + max.x) / 2 - root.position.x,
    z: z + (min.z + max.z) / 2 - root.position.z,
    width: (max.x - min.x) / 2,
    depth: (max.z - min.z) / 2,
    height: max.y,
  };
}

function collectObstacles() {
  fixedObstacles = [
    ...outcrops.map(({ g, x, z }) => bounds(g, g, x, z)),
    ...piers.map(({ d, isle }) => bounds(d, isle, isle.userData.x, isle.userData.z)),
    ...landmarkSites.flatMap(site => site.solidRoot.children.map(solid =>
      bounds(solid, site.root, site.x, site.z))),
  ];
  vessels = fleet.map(({ g, solid }) => {
    solid.geometry.computeBoundingBox();
    const { min, max } = solid.geometry.boundingBox;
    return {
      point: g.position,
      velocity: g.userData.boatVelocity,
      radius: Math.hypot(Math.max(max.x, -min.x), Math.max(max.z, -min.z)) + 2,
      height: max.y + .6,
    };
  });
}

export function autopilotElevation(x, z, time) {
  if (!fixedObstacles) collectObstacles();
  let height = terrainAt(x, z, true);
  for (const obstacle of fixedObstacles) {
    if (height < obstacle.height &&
      Math.abs(worldDelta(x - obstacle.x, mapWidth)) <= obstacle.width &&
      Math.abs(worldDelta(z - obstacle.z, mapDepth)) <= obstacle.depth)
      height = obstacle.height;
  }
  for (const boat of vessels) {
    if (height < boat.height &&
      Math.hypot(
        worldDelta(x - boat.point.x - boat.velocity.x * time, mapWidth),
        worldDelta(z - boat.point.z - boat.velocity.z * time, mapDepth),
      ) <= boat.radius)
      height = boat.height;
  }
  return height;
}
