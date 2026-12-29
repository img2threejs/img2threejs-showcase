import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

/** The studio room at its r169 height. r183 moved it down by 3.5 units, which changes every reflection. */
export function createRoomEnvironment(): RoomEnvironment {
  const room = new RoomEnvironment();
  room.position.set(0, 0, 0);
  return room;
}
