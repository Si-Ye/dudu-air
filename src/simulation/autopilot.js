import { angle, clamp } from '../core/math.js';
import { mapDepth, mapWidth, worldDelta } from '../world/regions.js';

export const routeArrivalRadius = 18;

const turnRate = .68;
const pitchRate = .53;
const rollRate = .80;
const navigationAcceleration = 1.15;
const turnAcceleration = 3.6;
const pitchAcceleration = 3.2;
const rollAcceleration = 3.2;
const maxClimbPitch = .58;
const maxBank = .51;
const clearance = 10;
const lookahead = 12;
const interval = .3;
const detours = [.40, -.40, .78, -.78, 1.18, -1.18, 1.65, -1.65];

function noseHeading(track, speed, wind) {
  const across = wind.x * Math.sin(track) + wind.z * Math.cos(track);
  return angle(track + Math.asin(clamp(across / speed, -.86, .86)));
}

function groundTrack(attitude, horizontalSpeed, wind) {
  return Math.atan2(
    Math.sin(attitude.heading) * horizontalSpeed - wind.z,
    Math.cos(attitude.heading) * horizontalSpeed + wind.x,
  );
}

function travelRate(current, desired, acceleration, dt) {
  return current + clamp(desired - current, -acceleration * dt, acceleration * dt);
}

function steerRate(heading, nose, current, acceleration, dt) {
  const desired = clamp(angle(heading - nose) * 1.9, -turnRate, turnRate);
  return travelRate(current, desired, acceleration, dt);
}

function predict(position, attitude, heading, turnVelocity, acceleration, speed, horizontalSpeed, wind, elevation) {
  let x = position.x, z = position.z, nose = attitude.heading;
  let altitude = 0, shortfall = 0;
  const climb = Math.sin(maxClimbPitch) * speed * .88;
  for (let time = interval; time <= lookahead; time += interval) {
    const nextVelocity = steerRate(heading, nose, turnVelocity, acceleration, interval);
    const turn = (turnVelocity + nextVelocity) * interval / 2;
    turnVelocity = nextVelocity;
    const mid = nose + turn / 2;
    nose += turn;
    x += (Math.cos(mid) * horizontalSpeed + wind.x) * interval;
    z += (-Math.sin(mid) * horizontalSpeed + wind.z) * interval;
    const wing = 5 + .13 * time;
    const wx = wing * Math.sin(nose), wz = wing * Math.cos(nose);
    const ceiling = clearance + Math.max(
      elevation(x, z, time),
      elevation(x + wx, z + wz, time),
      elevation(x - wx, z - wz, time),
    );
    altitude = Math.max(altitude, ceiling);
    // Allow for pitch response and the loss of horizontal speed when climbing.
    shortfall += Math.max(0, ceiling - position.y - climb * Math.max(0, time - .8));
  }
  return { heading, altitude, shortfall };
}

export class Autopilot {
  engage(position, heading, { yaw = 0, pitch = 0, roll = 0 } = {}) {
    this.track = heading;
    this.altitude = Math.max(24, position.y);
    this.headingCommand = heading;
    this.altitudeCommand = this.altitude;
    this.destination = this.arrived = null;
    this.nextPlan = 0;
    this.turnVelocity = yaw;
    this.steeringAcceleration = navigationAcceleration;
    this.pitchVelocity = pitch;
    this.rollVelocity = roll;
  }

  step(attitude, position, speed, wind, dt, destination, elevation) {
    const horizontalSpeed = speed * Math.max(.82, Math.cos(attitude.pitch));
    if (destination !== this.destination) {
      if (!destination) this.track = groundTrack(attitude, horizontalSpeed, wind);
      this.destination = destination;
      this.arrived = null;
      this.nextPlan = 0;
    }
    let desiredTrack = this.track;
    if (destination && !this.arrived) {
      const dx = worldDelta(destination.x - position.x, mapWidth);
      const dz = worldDelta(destination.z - position.z, mapDepth);
      if (Math.hypot(dx, dz) <= routeArrivalRadius) {
        this.arrived = destination;
        this.track = desiredTrack = groundTrack(attitude, horizontalSpeed, wind);
        this.nextPlan = 0;
      } else {
        desiredTrack = Math.atan2(-dz, dx);
      }
    }

    this.nextPlan -= dt;
    if (this.nextPlan <= 0) {
      this.nextPlan += .22;
      const heading = noseHeading(desiredTrack, horizontalSpeed, wind);
      const forecast = target => predict(position, attitude, target, this.turnVelocity, this.steeringAcceleration,
        speed, horizontalSpeed, wind, elevation);
      this.steeringAcceleration = navigationAcceleration;
      let plan = forecast(heading);
      let cost = plan.shortfall;
      if (cost > 0) {
        // Predict and fly the same faster turn response only when clearance calls for it.
        this.steeringAcceleration = turnAcceleration;
        plan = forecast(heading);
        cost = plan.shortfall;
        for (const offset of detours) {
          const candidate = forecast(noseHeading(desiredTrack + offset, horizontalSpeed, wind));
          const candidateCost = candidate.shortfall + Math.abs(offset) * 3 +
            Math.abs(angle(candidate.heading - this.headingCommand)) * .7;
          if (candidateCost < cost) {
            plan = candidate;
            cost = candidateCost;
          }
        }
      }
      this.headingCommand = plan.heading;
      this.altitudeCommand = Math.max(this.altitude, plan.altitude);
    }

    const turn = steerRate(this.headingCommand, attitude.heading, this.turnVelocity, this.steeringAcceleration, dt);
    attitude.heading = angle(attitude.heading + (this.turnVelocity + turn) * dt / 2);
    this.turnVelocity = turn;
    const climb = clamp((this.altitudeCommand - position.y) * .55, -2.7, speed * Math.sin(maxClimbPitch));
    const pitch = Math.asin(clamp(climb / speed, -.26, 1));
    const newPitchVelocity = travelRate(this.pitchVelocity, clamp((pitch - attitude.pitch) * 4.4, -pitchRate, pitchRate),
      pitchAcceleration, dt);
    attitude.pitch += (this.pitchVelocity + newPitchVelocity) * dt / 2;
    this.pitchVelocity = newPitchVelocity;
    const bank = -maxBank * clamp(turn / turnRate, -1, 1);
    const newRollVelocity = travelRate(this.rollVelocity, clamp(angle(bank - attitude.bank) * 5, -rollRate, rollRate),
      rollAcceleration, dt);
    attitude.bank = angle(attitude.bank + (this.rollVelocity + newRollVelocity) * dt / 2);
    this.rollVelocity = newRollVelocity;
  }
}
