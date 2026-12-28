import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as THREE from 'three';
import { countModel } from '../../src/serpent-katana/metrics';
import { createPlayback, DURATION } from '../../src/serpent-katana/playback';

test('watching starts the whole shot from zero, whatever was on screen before', () => {
  for (const reduced of [false, true]) {
    const play = createPlayback(reduced);
    play.look('eye');
    play.setSerpent(false);
    play.tick(5);
    play.play();
    assert.deepEqual([play.view, play.clock, play.serpent, play.paused, play.ended], ['film', 0, true, false, false]);
    play.tick(7);
    play.pause();
    play.play();
    assert.deepEqual([play.clock, play.paused], [0, false], 'replay');
  }
});

test('pause holds the shot where it is until it is resumed', () => {
  const play = createPlayback(false);
  play.play();
  play.tick(4);
  play.pause();
  assert.equal(play.paused, true);
  assert.equal(play.animating, false);
  play.tick(3);
  assert.equal(play.clock, 4);
  play.resume();
  play.tick(1);
  assert.equal(play.clock, 5);
});

test('only the shot can be paused, and leaving it clears the pause', () => {
  const play = createPlayback(false);
  play.pause();
  assert.equal(play.paused, false);
  play.play();
  play.pause();
  play.look('sword');
  assert.deepEqual([play.view, play.paused, play.animating], ['sword', false, true]);
  play.play();
  play.tick(DURATION);
  play.pause();
  assert.equal(play.paused, false, 'there is nothing left to pause at the end');
});

test('model metrics count every instance, share materials once and report image textures only', () => {
  const material = new THREE.MeshStandardMaterial();
  const data = new THREE.MeshStandardMaterial({ map: new THREE.DataTexture(new Uint8Array(4), 1, 1) });
  const sword = new THREE.Group();
  sword.add(new THREE.Mesh(new THREE.BoxGeometry(), material), new THREE.InstancedMesh(new THREE.PlaneGeometry(), material, 10));
  const strands = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry() as never);
  strands.instanceCount = 5;
  const hidden = new THREE.Mesh(strands, data);
  hidden.visible = false;
  const serpent = new THREE.Group();
  serpent.add(hidden);
  sword.add(serpent);
  assert.deepEqual(countModel([['Sword', sword], ['Serpent', serpent]]), {
    triangles: 12 + 20 + 10, meshes: 3, materials: 2, imageTextures: 0,
    parts: [{ name: 'Sword', meshes: 2, triangles: 32 }, { name: 'Serpent', meshes: 1, triangles: 10 }],
  });
});
