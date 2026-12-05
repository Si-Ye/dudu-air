import { PROTOCOL_VERSION, WORLD_VERSION } from '../../src/club/shared/protocol.js';

const seatOperations = new Set(['create', 'join', 'resume']);

export function clubRequest(type, fields = {}, legacy = false) {
  return { v: PROTOCOL_VERSION, type, ...(!legacy && seatOperations.has(type) ? { worldVersion: WORLD_VERSION } : {}), ...fields };
}
