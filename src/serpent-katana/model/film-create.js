// The film: one path, one clock, and the state of every part at time t.
import { makeFilmPath, makeLandmarks } from './film-script.js';
import { makeCamera } from './film-camera.js';
import { makeState } from './film-state.js';
import { makeCues } from './film-cues.js';

export function createFilm(rig) {
  const film = makeFilmPath();
  const { path, K, end, headAt } = film;
  const { ringAt, exit } = makeLandmarks(path, K);
  const cam = makeCamera(rig, film);
  const ctx = { ...film, ...cam, ringAt, exit, rig };
  const state = makeState(ctx);
  const cues = makeCues(ctx);
  return {
    state, cues, path, headAt, end,
    camera: cam.camera, camPos: cam.camPos,
  };
}
