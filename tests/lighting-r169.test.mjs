import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const shared = new URL('../src/lighting-r169.js', import.meta.url);

test('the installed Three.js still has every shader line the accepted lighting replaces', async () => {
  await import(shared);
});

test('the installed WebGPU renderer still calls every method the street lighting replaces', async () => {
  const { MeshStandardNodeMaterial, PhysicalLightingModel, ShadowNode } = await import('three/webgpu');
  const replaced = [
    [PhysicalLightingModel, ['start', 'direct', 'indirectRadiance', 'indirectDiffuse', 'indirectSpecular', 'ambientOcclusion']],
    [MeshStandardNodeMaterial, ['setupLightingModel']],
    [ShadowNode, ['getShadowMaterial', 'getShadowFilterFn']],
  ];
  for (const [type, methods] of replaced) {
    for (const method of methods) assert.equal(typeof type.prototype[method], 'function', `${type.name}.${method}`);
  }
  await import(new URL('../src/demos/man-robot-studio/street-lighting-r169.js', import.meta.url));
});

// The interior workspaces ship as standalone source packages, so each one carries its own copy.
for (const room of ['living-room', 'modern-bedroom', 'warm-modern-house']) {
  test(`${room} uses the same lighting as the rest of the site`, async () => {
    const copy = new URL(`../showcases/${room}/src/lighting-r169.js`, import.meta.url);
    assert.equal(await readFile(copy, 'utf8'), await readFile(shared, 'utf8'));
  });
}
