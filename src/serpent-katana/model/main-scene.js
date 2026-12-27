// Builds the scene once: the studio, the sword, the great serpent, the effects, the soul and the small serpent.
import { createStudio } from './studio.js';
import { createSword } from './sword.js';
import { createSoul } from './soul.js';
import { createSerpent } from './god/serpent.js';
import { createFx } from './fx.js';
import { createPost } from './post.js';
import { createCoil } from './coil/index.js';
import { createFilm } from './film.js';

export function buildScene(stage) {
  const studio = createStudio(
    stage, { pixelRatio: 1 },
  );
  const { renderer, scene, camera } = studio;
  const post = createPost(studio);
  const resize = (w, h) => {
    studio.resize(w, h);
    post.resize(w, h);
  };

  const sword = createSword();
  sword.rig.rotation.set(0, -.12, .15);
  scene.add(sword.rig);

  const spirit = createSerpent();
  sword.rig.add(spirit.group);

  const fx = createFx(
    sword.rig, spirit, scene,
  );

  const soul = createSoul();
  sword.sword.add(soul.point);
  soul.point.castShadow = false;
  soul.point.receiveShadow = false;

  const coil = createCoil(sword.sword);
  const film = coil.wrap(
    createFilm(sword.rig),
  );

  return {
    studio, renderer, scene, camera, post, resize,
    sword, spirit, fx, soul, coil, film,
  };
}
