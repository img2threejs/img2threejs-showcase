import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstat, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { createServer } from 'vite';

const evidence = process.env.EVIDENCE;
const match = 'ec16d80379c4439a3ca193ca1d1e45517a05fca2b4cc66fd02c279271dbf25aa';
const image = 'pocket-radio.webp';
const ref = `references/${image}`;
const dist = process.env.RADIO_DIST ?? 'dist';

async function files(dir, prefix = '') {
  const out = new Map();
  const entries = await readdir(path.join(dir, prefix), { withFileTypes: true });
  for (const e of entries) {
    const key = path.join(prefix, e.name);
    if (e.isDirectory()) for (const [name, size] of await files(dir, key)) out.set(name, size);
    else out.set(key, (await lstat(path.join(dir, key))).size);
  }
  return out;
}

function inspectWebp(bytes) {
  assert.equal(bytes.toString('ascii', 0, 4), 'RIFF');
  assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
  assert.equal(bytes.readUInt32LE(4) + 8, bytes.length);
  const chunks = [];
  let width, height;
  for (let i = 12; i + 8 < bytes.length;) {
    const kind = bytes.toString('ascii', i, i + 4);
    chunks.push(kind);
    const len = bytes.readUInt32LE(i + 4);
    if (kind === 'VP8 ') {
      assert.equal(bytes.readUIntBE(i + 11, 3), 0x9d012a);
      width = bytes.readUInt16LE(i + 14) & 0x3fff;
      height = bytes.readUInt16LE(i + 16) & 0x3fff;
    }
    i += 8 + len + (len % 2);
  }
  return { width, height, chunks };
}

const cases = {
  async reference() {
    const fixture = evidence && await readFile(path.join(evidence, 'reference-mutation'), 'utf8').catch(e => {
      if (e.code !== 'ENOENT') throw e;
      return '';
    });
    const bytes = await readFile(fixture?.trim() || path.join('public', ref));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), match, 'cleared reference crop hash');
    assert.equal(bytes.length, 82972);
    assert.ok(bytes.length <= 819200);
    assert.deepEqual(inspectWebp(bytes), { width: 830, height: 565, chunks: ['VP8 '] });
    const references = await readdir('public/references');
    assert.deepEqual(references.filter(name => name.startsWith('pocket-radio.')), [image]);
    assert.equal((await readdir('public/og')).some(name => name.includes('pocket-radio')), false);
    // The share catalog omits photo provenance. Read the actual viewer metadata,
    // without loading a build or evaluating any lazy demo runtime.
    const vite = await createServer({ configFile: false, logLevel: 'silent',
      mode: 'production', server: { middlewareMode: true, hmr: false, ws: false },
    });
    try {
      const { demos } = await vite.ssrLoadModule('/src/demos/registry.ts');
      const entries = demos.filter(item => item.id === 'pocket-radio');
      assert.equal(entries.length, 1, 'one credited gallery entry');
      const [entry] = entries;
      assert.equal(entry.referenceImage, '/' + ref);
      assert.match(entry.referenceLabel, /ブルーノ・プラス.+CC0/);
      assert.equal(entry.referenceUrl,
        'https://commons.wikimedia.org/w/index.php?title=File:Transistor_radio_TR-55_by_sony.jpg&oldid=1148735715');
    } finally {
      await vite.close();
    }
  },
  async 'incremental bytes'() {
    assert.ok(evidence, 'EVIDENCE must point to the baseline ledger');
    const baseline = Number(process.env.BASELINE_BYTES);
    assert.ok(Number.isSafeInteger(baseline) && baseline > 0, 'measured positive parent byte count');
    const candidate = await files(dist);
    // Optional compact disposable dist overlay. Its path and files are outside the real build.
    const overlay = path.join(evidence, 'budget-negative');
    try {
      for (const [key, size] of await files(overlay)) candidate.set(key, size);
    } catch (e) { if (e.code !== 'ENOENT') throw e; }
    const total = [...candidate.values()].reduce((sum, size) => sum + size, 0);
    console.log({ baseline, total, delta: total - baseline, remaining: 1_000_000_000 - total });
    assert.ok(total - baseline <= 262144, `added ${total - baseline} B; reserve 262144 B`);
    assert.ok(total <= 1_000_000_000, 'Pages total cap');
    assert.equal(candidate.get(ref), 82972);
    assert.deepEqual([...candidate.keys()].filter(name => name.startsWith('source/')).sort(), ['source/index.json']);
  },
};

const selected = process.env.RADIO_CASE;
assert.ok(selected && Object.hasOwn(cases, selected), `Unknown RADIO_CASE ${selected}`);
test(selected, cases[selected]);
