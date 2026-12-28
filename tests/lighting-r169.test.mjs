import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const shared = new URL('../src/lighting-r169.js', import.meta.url);

test('the installed Three.js still has every shader line the accepted lighting replaces', async () => {
  await import(shared);
});

// The interior workspaces ship as standalone source packages, so each one carries its own copy.
for (const room of ['living-room', 'modern-bedroom', 'warm-modern-house']) {
  test(`${room} uses the same lighting as the rest of the site`, async () => {
    const copy = new URL(`../showcases/${room}/src/lighting-r169.js`, import.meta.url);
    assert.equal(await readFile(copy, 'utf8'), await readFile(shared, 'utf8'));
  });
}
