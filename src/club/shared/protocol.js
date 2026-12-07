export const PROTOCOL_VERSION = 13;
// Coordinates, world seams and authoritative terrain must agree before assigning a seat.
export const WORLD_VERSION = 4;
export const SOCKET_PATH = '/ws';
export const TICK_HZ = 30;
export const SNAPSHOT_HZ = 15;
export const MAX_ROOM_CAPACITY = 10;
export const RECONNECT_MS = 30_000;
export const MAX_INPUT_AGE_MS = 350;
export const ROOM_CODE = /^[A-Z0-9]{6}$/;
