import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import ts from 'typescript';

// Shapes built with the r169 extruder, by file: { constructor: how many }. The other extrusions in these files
// come out the same on the current engine and may use THREE.ExtrudeGeometry.
const bevels = {
  'src/demos/sony-wf1000xm3/createSonyWf1000xm3Model.ts': { UnmergedExtrudeGeometry: 2 },
  'src/demos/glock-ghost-protocol/createGlockGhostProtocolModel.ts': { UnmergedExtrudeGeometry: 1 },
  'src/demos/gerber-knife/createGerberKnifeModel.ts': { UnmergedExtrudeGeometry: 1 },
  'src/demos/m9-doppler/m9-bayonet.js': { UnmergedExtrudeGeometry: 1 },
  'src/demos/talon-doppler-ruby/createTalonDopplerRubyModel.ts': { UnmergedExtrudeGeometry: 1 },
  'src/demos/bmx-endurance/createBmxEnduranceBikeModel.ts': { UnmergedExtrudeGeometry: 1 },
  'src/demos/zoom-lens/createZoomLensModel.ts': { UnmergedExtrudeGeometry: 1 },
  'src/dragon-revolver/model/weapon-geo-shape.js': { UnmergedExtrudeGeometry: 1 },
  'src/eos-m6-lens-studio/fabrication.ts': { UnmergedExtrudeGeometry: 1, ExtrudeGeometry: 1 },
  'src/eos-m6-lens-studio/fasteners.ts': { UnmergedExtrudeGeometry: 1 },
  'src/eos-m6-lens-studio/machining.ts': { UnmergedExtrudeGeometry: 1, ExtrudeGeometry: 1 },
  'src/demos/awp-medusa-v2/awpMedusaV2Core.ts': { ExtrudeGeometry: 4 },
  'src/demos/classic-fade/createClassicFadeModel.ts': { ExtrudeGeometry: 1 },
  'src/serpent-katana/model/lib/geo.js': { ExtrudeGeometry: 1 },
};
// Pages and rooms, with the lighting each one loads.
const lighting = {
  'src/scene.ts': 'src/lighting-r169',
  'src/dragon-revolver/stage.ts': 'src/lighting-r169',
  'src/serpent-katana/model/studio.js': 'src/lighting-r169',
  'src/eos-m6-lens-studio/stage.ts': 'src/lighting-r169',
  'src/iphone-duo/scene.ts': 'src/lighting-r169',
  'src/pages/robotStudio.ts': 'src/demos/man-robot-studio/street-lighting-r169',
  'showcases/living-room/src/interior.js': 'showcases/living-room/src/lighting-r169',
  'showcases/modern-bedroom/src/interior.js': 'showcases/modern-bedroom/src/lighting-r169',
  'showcases/warm-modern-house/src/interior.js': 'showcases/warm-modern-house/src/lighting-r169',
};

/** What the code itself says, without comments and strings: imported modules, names in use, methods called. */
async function read(file) {
  const source = ts.createSourceFile(file, await readFile(new URL('../' + file, import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
  const imports = new Map(), used = {}, calls = new Set();
  for (const node of source.statements) {
    if (!ts.isImportDeclaration(node) || node.importClause?.isTypeOnly) continue;
    const target = path.posix.join(path.posix.dirname(file), node.moduleSpecifier.text).replace(/\.[jt]s$/, '');
    const named = node.importClause?.namedBindings?.elements ?? [];
    imports.set(target, named.filter(item => !item.propertyName && !item.isTypeOnly).map(item => item.name.text));
  }
  (function visit(node) {
    // `new Name(...)`, or a choice between two constructors.
    if (ts.isIdentifier(node) && (ts.isNewExpression(node.parent) || ts.isConditionalExpression(node.parent))) used[node.text] = (used[node.text] ?? 0) + 1;
    if (ts.isCallExpression(node)) calls.add(node.expression.getText(source));
    ts.forEachChild(node, visit);
  })(source);
  return { imports, used, calls };
}

test('every demo that needs the r169 bevels or lighting still uses them', async (t) => {
  for (const [file, constructors] of Object.entries(bevels)) await t.test(file, async () => {
    const { imports, used } = await read(file);
    for (const [name, count] of Object.entries(constructors)) {
      assert.ok(imports.get('src/extrude-r169')?.includes(name), file + ' does not import ' + name + ' from src/extrude-r169');
      assert.ok(used[name] >= count, file + ' builds ' + (used[name] ?? 0) + ' of ' + count + ' shapes with ' + name + ' from r169');
    }
  });
  for (const [file, module] of Object.entries(lighting)) await t.test(file, async () => {
    const { imports } = await read(file);
    assert.ok(imports.has(module), file + ' does not import ' + module);
  });
  await t.test('bedroom materials', async () => {
    const { calls } = await read('showcases/modern-bedroom/src/interior.js');
    for (const call of ['bakedPatch.bind', 'clothPatch.bind']) assert.ok(calls.has(call), 'the bedroom does not call ' + call);
  });
});
