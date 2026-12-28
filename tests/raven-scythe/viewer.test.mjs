// The built Raven Scythe page run in Node with stand-ins for the screen, the graphics card and the loudspeaker: the real scripts, files and clocks.
// Every skill button must move the scythe and start its own recording; mute, leaving and a lost graphics card must silence it.
//   node --test tests/raven-scythe/viewer.test.mjs
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = process.env.RAVEN_PAGE ?? path.join(path.dirname(fileURLToPath(import.meta.url)), '../../public/raven-scythe');
const BASE = 'http://page.test/raven-scythe/', html = fs.readFileSync(path.join(root, 'index.html'), 'utf8'), wait = ms => new Promise(k => setTimeout(k, ms));

// ---- Screen ----
class Target { constructor() { this.on = {}; } addEventListener(k, f) { (this.on[k] ??= []).push(f); } removeEventListener(k, f) { this.on[k] = (this.on[k] ?? []).filter(g => g !== f); } dispatchEvent(e) { for (const f of this.on[e.type] ?? []) f(e); return true; } }
const style = new Proxy({}, { get: (o, k) => o[k] ?? '', set: (o, k, v) => { o[k] = v; return true; } });
class Element extends Target {
  constructor(data = {}) { super(); this.dataset = data; this.attributes = {}; this.style = style; this.textContent = ''; this.hidden = false; this.disabled = true; const names = this.names = new Set(); this.classList = { add: k => names.add(k), remove: k => names.delete(k), toggle: (k, v = !names.has(k)) => { v ? names.add(k) : names.delete(k); } }; }
  get parentElement() { return this.parent ??= new Element(); }
  append() {} setAttribute(k, v) { this.attributes[k] = v; } getAttribute(k) { return this.attributes[k] ?? null; } toggleAttribute(k, v) { v ? this.attributes[k] = '' : delete this.attributes[k]; } setPointerCapture() {}
  getContext() { return this.gl ??= card(this); }
  click() { if (!this.disabled) this.dispatchEvent({ type: 'click' }); }
}
const buttons = [...html.matchAll(/data-skill="(\w+)"/g)].map(m => new Element({ skill: m[1] })), found = new Map(), page = new Target();
Object.assign(page, { baseURI: BASE, hidden: false, createElement: () => new Element(), createElementNS: () => new Element(), querySelector: q => found.get(q) ?? found.set(q, new Element()).get(q), querySelectorAll: () => buttons });

// ---- Graphics card: takes everything, draws nothing ----
function card(canvas) {
  const ids = new Map(), number = k => ids.get(k) ?? ids.set(k, 1000 + ids.size).get(k), made = { canvas, drawingBufferWidth: 640, drawingBufferHeight: 360 };
  const answers = {
    getParameter: k => k === number('VERSION') ? 'WebGL 2.0' : [number('SCISSOR_BOX'), number('VIEWPORT')].includes(k) ? [0, 0, 640, 360] : 16, getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }), getContextAttributes: () => ({ alpha: true }),
    getExtension: () => null, getSupportedExtensions: () => [], getProgramParameter: (_, k) => [number('ACTIVE_UNIFORMS'), number('ACTIVE_ATTRIBUTES')].includes(k) ? 0 : true, getShaderParameter: () => true, getProgramInfoLog: () => '', getShaderInfoLog: () => '', getSyncParameter: () => number('SIGNALED'), checkFramebufferStatus: () => number('FRAMEBUFFER_COMPLETE'), isContextLost: () => false, getError: () => 0,
  };
  return new Proxy(made, { get: (o, k) => k in o ? o[k] : typeof k !== 'string' ? undefined : answers[k] ?? (/^[A-Z][A-Z0-9_]+$/.test(k) ? number(k) : o[k] = k.startsWith('create') ? () => ({}) : () => {}) });
}

// ---- Files, loudspeaker, worker ----
const slow = new Map(), read = async url => { const u = String(url); if (slow.has(path.basename(u))) await slow.get(path.basename(u)); const f = path.join(root, decodeURIComponent(new URL(u).pathname).replace('/raven-scythe/', '')); return fs.existsSync(f) ? new Response(fs.readFileSync(f)) : new Response('', { status: 404 }); };
const mark = b => createHash('sha256').update(b).digest('hex'), clips = new Map(fs.readdirSync(path.join(root, 'sounds')).map(f => [mark(fs.readFileSync(path.join(root, 'sounds', f))), f])), sources = [];
class Param { constructor() { this.value = 1; } cancelScheduledValues() {} setValueAtTime(v) { this.value = v; } linearRampToValueAtTime(v) { this.value = v; } }
class Node_ { connect(n) { this.next = n; return n; } }
class Audio_ {
  constructor() { this.state = 'running'; this.destination = new Node_(); this.at = performance.now(); } get currentTime() { return (performance.now() - this.at) / 1000; }
  createGain() { return Object.assign(new Node_(), { gain: new Param() }); } createBufferSource() { const s = Object.assign(new Node_(), { start: (_, at = 0) => { s.from = at; sources.push(s); }, stop: () => { s.stopped = true; } }); return s; }
  async decodeAudioData(b) { return { name: clips.get(mark(new Uint8Array(b))), bytes: b.byteLength, duration: 9 }; } async resume() { this.state = 'running'; } async suspend() { this.state = 'suspended'; } async close() { this.state = 'closed'; } }
const code = fs.readFileSync(path.join(root, 'unpack.js'), 'utf8');
class Worker_ { constructor() { const box = { fetch: read, console, WebAssembly, TextDecoder, setTimeout, performance, ArrayBuffer, Uint8Array, Int8Array, Uint16Array, Int16Array, Uint32Array, Float32Array, DataView, postMessage: data => setTimeout(() => this.onmessage?.({ data }), 0) }; box.self = box; vm.runInNewContext(code, box); this.box = box; } postMessage(data) { this.box.onmessage({ data }); } }

const win = new Target(), frames = []; let clock = performance.now();
Object.assign(globalThis, { window: globalThis, self: globalThis, document: page, innerWidth: 640, innerHeight: 360, devicePixelRatio: 1, matchMedia: () => Object.assign(new Target(), { matches: false }), addEventListener: win.addEventListener.bind(win), removeEventListener: win.removeEventListener.bind(win), requestAnimationFrame: f => frames.push(f), fetch: read, AudioContext: Audio_, Worker: Worker_, createImageBitmap: async () => ({ width: 8, height: 8 }), ravenTier: 'mobile' }); globalThis.navigator ??= {}; globalThis.MessageChannel = class { constructor() { const a = this.port1 = {}; this.port2 = { postMessage: data => setImmediate(() => a.onmessage({ data })) }; } };   // Node's own would keep the test from ending
globalThis.CustomEvent ??= class { constructor(type) { this.type = type; } };
globalThis.ravenFiles = Object.fromEntries([['weapon', 'weapon.lo.bin'], ['stage', 'stage.mobile.bin'], ['noise', 'noise.bin']].map(([k, f]) => [k, read(BASE + 'assets/' + f).then(r => r.arrayBuffer())]));
// The page's own frames, one after another as fast as they come, 1/60 s apart by its clock.
const play = async seconds => { for (let i = 0; i < seconds * 60; i++) { clock += 1000 / 60; frames.splice(0).forEach(f => f(clock)); if (i % 6 === 0) await wait(0); } };
const until = async (what, name) => { for (let i = 0; i < 3000; i++) { if (what()) return; await play(1 / 60); await wait(4); } assert.fail('never happened: ' + name); };
const loud = () => sources.filter(s => s.buffer.name !== 'night.m4a' && !s.stopped), heard = s => { let k = 1, n = s; while (n.next) { n = n.next; k *= n.gain?.value ?? 1; } return k; }, blade = () => [...raven.st.rig.group.matrix.elements];

test('each button plays its skill and its sound; mute, leaving and a lost graphics card stop them', { timeout: 120000 }, async t => {
  await import(pathToFileURL(path.join(root, 'viewer.js')).href); await until(() => raven.warmed && raven.flown, 'everything is loaded'); assert.equal(buttons.length, 6); assert.equal(sources.length, 0, 'silent before anyone presses');
  page.querySelector('#reset').disabled = false;                             // showcase.js does that when the page is ready
  for (const b of buttons) await t.test(b.dataset.skill, async () => {
    const id = b.dataset.skill, rest = blade(); assert.equal(b.disabled, false); b.click(); await until(() => loud().some(s => s.buffer.name === id + '.m4a'), 'the sound of ' + id);
    assert.equal(b.attributes['aria-pressed'], 'true'); assert.deepEqual(raven.casts().slice(-1), [id]); let far = 0; for (let i = 0; i < 12; i++) { await play(.2); far = Math.max(far, ...blade().map((v, k) => Math.abs(v - rest[k]))); } assert.ok(far > .3, `the scythe moves (${far.toFixed(2)})`);
    const now = loud(); assert.equal(now.length, 1, 'one skill recording at a time'); assert.equal(now[0].buffer.name, id + '.m4a'); assert.ok(heard(now[0]) > .9, 'and it reaches the loudspeaker'); assert.ok(now[0].buffer.bytes > 60000, 'silence would pack to almost nothing');
  });
  await t.test('mute', async () => { page.querySelector('#sound').click(); assert.equal(heard(loud()[0]), 0); page.querySelector('#sound').click(); assert.ok(heard(loud()[0]) > .9); });
  await t.test('a hidden page starts nothing, and the skill joins in when the page is back', async () => {
    let go; page.querySelector('#reset').click(); const before = sources.length, ctx = raven.sound; assert.equal(loud().length, 0, 'reset stops the sound'); buttons[0].click(); page.hidden = true; page.dispatchEvent({ type: 'visibilitychange' }); await wait(60); await play(.5); assert.equal(sources.length, before); assert.equal(ctx.state, 'suspended');
    page.hidden = false; page.dispatchEvent({ type: 'visibilitychange' }); await until(() => sources.length > before, 'the sound joins in'); });
  await t.test('leaving', () => { win.dispatchEvent({ type: 'pagehide' }); assert.equal(loud().length, 0); });
  await t.test('graphics card lost', async () => {
    buttons[1].click(); await until(() => loud().length, 'sound'); let told = 0; page.addEventListener('raven-lost', () => told++); raven.st.renderer.domElement.dispatchEvent({ type: 'webglcontextlost', preventDefault() {} }); const n = raven.stats.n; await play(.5);
    assert.equal(told, 1); assert.equal(raven.stats.n, n, 'no more frames'); assert.equal(loud().length, 0); assert.equal(raven.sound.state, 'closed'); assert.deepEqual(raven.casts(), []); assert.ok(buttons.every(b => b.disabled)); });
});
