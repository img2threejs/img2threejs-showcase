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
const mark = b => createHash('sha256').update(b).digest('hex'), clips = new Map(fs.readdirSync(path.join(root, 'sounds')).map(f => [mark(fs.readFileSync(path.join(root, 'sounds', f))), f])), sources = [], decoding = new Map();
class Param { constructor() { this.value = 1; } cancelScheduledValues() {} setValueAtTime(v) { this.value = v; } linearRampToValueAtTime(v) { this.value = v; } }
class Node_ { connect(n) { this.next = n; return n; } }
class Audio_ {
  constructor() { this.state = 'running'; this.destination = new Node_(); this.at = performance.now(); } get currentTime() { return (performance.now() - this.at) / 1000; }
  createGain() { return Object.assign(new Node_(), { gain: new Param() }); } createBufferSource() { const s = Object.assign(new Node_(), { context: this, start: (_, at = 0) => { s.from = at; sources.push(s); }, stop: () => { s.stopped = true; } }); return s; }
  async decodeAudioData(b) { const name = clips.get(mark(new Uint8Array(b))); const hold = decoding.get(name); if (hold) { hold.started = true; await hold.pending; } return { name, bytes: b.byteLength, duration: 9 }; }
  async resume() { this.state = 'running'; } async suspend() { this.state = 'suspended'; } async close() { this.state = 'closed'; } }
const code = fs.readFileSync(path.join(root, 'unpack.js'), 'utf8');
class Worker_ { constructor() { const box = { fetch: read, console, WebAssembly, TextDecoder, setTimeout, performance, ArrayBuffer, Uint8Array, Int8Array, Uint16Array, Int16Array, Uint32Array, Float32Array, DataView, postMessage: data => setTimeout(() => this.onmessage?.({ data }), 0) }; box.self = box; vm.runInNewContext(code, box); this.box = box; } postMessage(data) { this.box.onmessage({ data }); } }

const win = new Target(), frames = []; let clock = performance.now();
Object.assign(globalThis, { window: globalThis, self: globalThis, document: page, innerWidth: 640, innerHeight: 360, devicePixelRatio: 1, matchMedia: () => Object.assign(new Target(), { matches: false }), addEventListener: win.addEventListener.bind(win), removeEventListener: win.removeEventListener.bind(win), requestAnimationFrame: f => frames.push(f), fetch: read, AudioContext: Audio_, Worker: Worker_, createImageBitmap: async () => ({ width: 8, height: 8 }), ravenTier: 'mobile' }); globalThis.navigator ??= {}; globalThis.MessageChannel = class { constructor() { const a = this.port1 = {}; this.port2 = { postMessage: data => setImmediate(() => a.onmessage({ data })) }; } };   // Node's own would keep the test from ending
globalThis.CustomEvent ??= class { constructor(type) { this.type = type; } };
globalThis.ravenFiles = Object.fromEntries([['weapon', 'weapon.lo.bin'], ['stage', 'stage.mobile.bin'], ['noise', 'noise.bin']].map(([k, f]) => [k, read(BASE + 'assets/' + f).then(r => r.arrayBuffer())]));
// The page's own frames, one after another as fast as they come, 1/60 s apart by its clock.
const play = async seconds => { for (let i = 0; i < seconds * 60; i++) { clock += 1000 / 60; frames.splice(0).forEach(f => f(clock)); if (i % 6 === 0) await wait(0); } };
const until = async (what, name) => { for (let i = 0; i < 3000; i++) { if (what()) return; await play(1 / 60); await wait(4); } assert.fail('never happened: ' + name); };
const loud = () => sources.filter(s => s.buffer.name !== 'night.m4a' && !s.stopped), heard = s => { let k = 1, n = s; while (n.next) { n = n.next; k *= n.gain?.value ?? 1; } return n === s.context.destination ? k : 0; }, blade = () => [...raven.st.rig.group.matrix.elements];

test('each button plays its skill and its sound; mute, leaving and a lost graphics card stop them', { timeout: 120000 }, async t => {
  await import(pathToFileURL(path.join(root, 'viewer.js')).href); await until(() => raven.warmed && raven.flown, 'everything is loaded'); assert.equal(buttons.length, 6); assert.equal(sources.length, 0, 'silent before anyone presses');
  const reset = page.querySelector('#reset');
  reset.disabled = false;                                                  // showcase.js does that when the page is ready
  const press = id => buttons.find(b => b.dataset.skill === id).click();
  await t.test('decodes completed in the background start only on return', async () => {
    const names = ['night.m4a', 'requiem.m4a'];
    const holds = names.map(name => {
      const hold = { started: false };
      hold.pending = new Promise(release => { hold.release = release; });
      decoding.set(name, hold);
      return hold;
    });
    try {
      press('requiem');
      await until(() => holds.every(h => h.started), 'both decodes are in flight');
      await play(.2);
      page.hidden = true;
      page.dispatchEvent({ type: 'visibilitychange' });
      holds.forEach(h => h.release());
      await play(.5);
      assert.equal(raven.sound.state, 'suspended');
      assert.deepEqual(sources.map(s => s.buffer.name), [], 'neither ambience nor skill starts while hidden');
    } finally {
      holds.forEach(h => h.release());
      decoding.clear();
      page.hidden = false;
      page.dispatchEvent({ type: 'visibilitychange' });
    }
    await until(() => names.every(name => sources.some(s => s.buffer.name === name)), 'both clips start on return');
    assert.ok(sources.find(s => s.buffer.name === 'requiem.m4a').from > .03, 'the skill audio seeks to the current pose');
    reset.click();
  });
  for (const b of buttons) await t.test(b.dataset.skill, async () => {
    const id = b.dataset.skill, rest = blade(); assert.equal(b.disabled, false); b.click(); await until(() => loud().some(s => s.buffer.name === id + '.m4a'), 'the sound of ' + id);
    assert.equal(b.attributes['aria-pressed'], 'true'); assert.deepEqual(raven.casts().slice(-1), [id]); let far = 0; for (let i = 0; i < 12; i++) { await play(.2); far = Math.max(far, ...blade().map((v, k) => Math.abs(v - rest[k]))); } assert.ok(far > .3, `the scythe moves (${far.toFixed(2)})`);
    const now = loud(); assert.equal(now.length, 1, 'one skill recording at a time'); assert.equal(now[0].buffer.name, id + '.m4a'); assert.ok(heard(now[0]) > .9, 'and it reaches the loudspeaker'); assert.ok(now[0].buffer.bytes > 60000, 'the full recording was loaded');
  });
  await t.test('mute', async () => { page.querySelector('#sound').click(); assert.equal(heard(loud()[0]), 0); page.querySelector('#sound').click(); assert.ok(heard(loud()[0]) > .9); });
  await t.test('an interrupted Requiem cannot reclaim the camera or land an impact', async () => {
    const { st } = raven, { apply } = st, captures = [];
    let shot;
    st.apply = function (frame) {
      const env = apply.call(this, frame);
      shot = { blade: blade(), camera: st.camera.matrixWorld.toArray(), fov: st.camera.fov,
        giant: st.giant.group.visible, trench: env.trench, rift: st.rifts[3].mesh.visible,
        future: frame.cues.filter(c => c.at > frame.time).map(c => c.at),
        impacts: frame.cues.filter(c => Math.abs(frame.time - c.at) < .05).length };
      return env;
    };
    try {
      for (const mode of ['wheel', 'double', 'triple']) {
        reset.click();
        raven.still('wheel', 0); // align the idle animation clock across the control and both interruptions
        raven.go();
        if (mode === 'triple') press('requiem');
        await play(11 / 60);
        if (mode === 'triple') press('storm');
        else if (mode === 'double') press('requiem');
        await play(11 / 60);
        press('wheel');
        const samples = [];
        let tick = 0;
        for (const target of [30, 324, 366, 426]) {
          await play((target - tick) / 60);
          tick = target;
          samples.push(shot);
        }
        captures.push(samples);
      }
    } finally {
      st.apply = apply;
    }
    assert.deepEqual(captures[1], captures[0], 'Requiem → Wheel must look like Wheel alone past the handoff');
    assert.deepEqual(captures[2], captures[0], 'Requiem → Storm → Wheel must not leave queued strikes');
    assert.deepEqual(loud().map(s => s.buffer.name), ['wheel.m4a']);
  });
  await t.test('a move taken over leaves over several frames, not in one', async () => {
    const { st } = raven, { apply } = st, lens = () => ({ at: st.camera.matrixWorld.toArray().slice(12, 15), light: st.env.light, raven: st.env.giant?.morph ?? 0, stones: st.targets.mesh.visible, cuts: st.rifts.filter(r => r.mesh.visible).length, feathers: st.feathers.mesh.visible ? st.feathers.mesh.geometry.instanceCount : 0 }), far = (a, b) => Math.hypot(...a.at.map((v, i) => v - b.at[i]));
    let shot, due = []; st.apply = function (frame) { const env = apply.call(this, frame); shot = lens(); due = frame.cues.filter(c => c.at > frame.time); return env; };
    // The moment `next` is pressed `at` seconds into `id`: the two pictures before it and the first thirty after it.
    const over = async (id, at, next) => { reset.click(); raven.still('wheel', 0); raven.go(); press(id); await play(at - 1 / 60); const seen = [shot]; await play(1 / 60); seen.push(shot); await next(); for (let i = 0; i < 30; i++) { await play(1 / 60); seen.push(shot); } return seen; };
    try {
      for (const [how, next] of Object.entries({ 'another move': () => press('wheel'), 'the same move': () => press('requiem'), reset: () => reset.click(), 'two presses at once': () => { press('storm'); press('wheel'); }, 'back from hidden': async () => { page.hidden = true; await play(.2); press('wheel'); await play(.2); page.hidden = false; } })) {
        const [, was, first, ...later] = await over('requiem', 3.5, next); assert.ok(was.light < .25 && was.raven === 1 && was.stones, 'Requiem is dark, with its raven and its stones');
        assert.ok(first.light < .25, `${how}: the night stays for the first frame (${first.light.toFixed(2)})`); assert.ok(first.raven > .85, `${how}: so does the raven (${first.raven.toFixed(2)})`); assert.ok(first.stones, `${how}: and the stones`);
        const birds = later.map(s => s.raven), lights = later.map(s => s.light); if (how !== 'the same move') { assert.ok(birds.filter(v => v > .1 && v < .9).length > 12, `${how}: the raven comes apart over many frames`); assert.equal(birds.at(-1), 0, `${how}: and is gone`); assert.ok(lights.at(-1) > .9, `${how}: the light is back`); }
        lights.reduce((a, b) => { assert.ok(Math.abs(b - a) < .12, `${how}: the light never jumps`); return b; }, first.light);
      }
      { const [, was, first, ...later] = await over('harvest', 3.5, () => press('step')); assert.equal(was.cuts, 3); assert.equal(first.cuts, 3, 'the open cuts stay'); assert.equal(later.at(-1).cuts, 0, 'and close'); }
      { const [before, was, first] = await over('storm', 3.2, () => press('chain')); assert.ok(first.feathers >= was.feathers - 5 && was.feathers > 100, 'the thrown feathers stay'); assert.ok(far(was, first) < Math.max(.3, 2 * far(before, was)), `the shake of the last hit rings out (${far(was, first).toFixed(2)} m)`); }
      // Quick taps: each press starts from what the one before it had left on screen.
      { const seen = await over('requiem', 3.5, async () => { press('storm'); await play(6 / 60); press('chain'); await play(6 / 60); press('wheel'); }); assert.ok(seen[2].raven > .2 && seen[2].raven < .9, 'the raven goes on leaving'); assert.equal(seen.at(-1).raven, 0); }
      { await over('requiem', 4.0, () => reset.click()); assert.equal(due.length, 0, 'nothing is left to strike after a reset'); assert.deepEqual(raven.casts(), []); }
    } finally { st.apply = apply; press('wheel'); await until(() => loud().some(s => s.buffer.name === 'wheel.m4a'), 'sound'); }
  });
  await t.test('nothing kept of a move is still in sight when it is dropped', async () => {
    const { st } = raven, { apply } = st, { data, home, cells, mesh } = st.targets;
    // The broken stones as drawn: how high the top of each piece is, and how much of its size is left.
    const look = () => ({ trench: st.env.trench && { ...st.env.trench }, pieces: mesh.visible ? home.map((h, i) => { const size = Math.hypot(...data.slice(i * 16, i * 16 + 3)), r = h.r / .62 * size; return { size, r, y: data[i * 16 + 13], top: data[i * 16 + 13] + r }; }) : [] });
    let shot; st.apply = function (frame) { const env = apply.call(this, frame); shot = look(); return env; };
    const over = async (id, at, next) => { reset.click(); raven.still('wheel', 0); raven.go(); press(id); await play(at); const seen = [shot]; next(); for (let i = 0; i < 30; i++) { await play(1 / 60); seen.push(shot); } return seen; };
    const seenOf = s => Math.max(0, ...s.pieces.filter(p => p.top > 0).map(p => p.r));                     // radius of the largest piece above the ground, m
    try {
      for (const [how, next, last] of [['Reset', () => reset.click()], ["Reaper's Wheel", () => press('wheel')], ['Feather Storm again', () => press('storm'), 13]]) {
        const seen = await over('storm', 4.3, next), end = last ?? seen.findLastIndex(s => s.pieces.length), air = seen[0].pieces.flatMap((p, i) => p.y > 1 ? [i] : []);
        assert.ok(air.length > 10, `${how}: blocks are in the air (${air.length})`); assert.ok(end > 10 && end < 29, `${how}: they are kept for a while, then dropped (${end})`);
        assert.ok(air.every(i => seen[1].pieces[i].size > .95), `${how}: all there in the first frame`);
        assert.ok(seenOf(seen[end]) < .03, `${how}: nothing is left to see in the last frame (${seenOf(seen[end]).toFixed(2)} m)`);
        for (let f = 1; f <= end; f++) for (const i of air) assert.ok(seen[f - 1].pieces[i].size - seen[f].pieces[i].size < .2, `${how}: no block goes in one frame`);
      }
      { const seen = await over('requiem', 3.5, () => reset.click()), end = seen.findLastIndex(s => s.pieces.length), stood = seen[0].pieces.flatMap((p, i) => p.top > 0 && p.size > .5 ? [i] : []);
        assert.ok(stood.length > cells, 'stones stand'); for (let f = 1; f <= end; f++) for (const i of stood) assert.ok(seen[f].pieces[i].size > .99, 'standing stones do not shrink'); assert.ok(seenOf(seen[end]) < .03, `they sink out of sight (${seenOf(seen[end]).toFixed(2)} m)`); }
      { const seen = await over('requiem', 8, () => reset.click()), end = seen.findLastIndex(s => s.trench); assert.ok(seen[0].trench.wide > .3, 'the ground is open'); assert.ok(seen[end].trench.wide < .01 && seen[end].trench.healed > .99, 'it has closed, rim and all, before it is dropped'); }
    } finally { st.apply = apply; press('wheel'); await until(() => loud().some(s => s.buffer.name === 'wheel.m4a'), 'sound'); }
  });
  await t.test('a late press does not throw or spin what the move is already tidying away', async () => {
    const { st } = raven, { data, home, mesh } = st.targets, tick = ms => { clock += ms; frames.splice(0).forEach(f => f(clock)); };
    // Each broken piece as drawn: its middle, its turn (three axes without their length), how much of it is left, and whether it lies on the ground.
    const look = () => home.map((h, i) => { const m = data.slice(i * 16, i * 16 + 16), size = Math.hypot(m[0], m[1], m[2]); return mesh.visible && size > .02 && m[13] > -49 ? { at: [m[12], m[13], m[14]], axes: [0, 1, 2, 4, 5, 6, 8, 9, 10].map(k => m[k] / size), seen: m[13] + h.r / .62 * size > 0, lies: m[13] < h.r * .75 + .02 } : null; });
    const turned = (a, b) => Math.acos(Math.max(-1, Math.min(1, (a.axes.reduce((n, v, k) => n + v * b.axes[k], 0) - 1) / 2))), aside = (a, b) => Math.hypot(b.at[0] - a.at[0], b.at[2] - a.at[2]);
    const after = async (id, at, next, last) => { reset.click(); raven.still('wheel', 0); raven.go(); press(id); await play(at - last.reduce((a, b) => a + b, 0) / 1000); last.forEach(tick); const start = look(); let was = start, fast = 0, spin = 0, slid = 0, flew = 0; next();
      for (let i = 0; i < 26; i++) { tick(1000 / 60); const now = look(); now.forEach((p, k) => { const a = was[k], b = start[k]; if (!p?.seen || !a || !b) return; fast = Math.max(fast, aside(a, p) * 60); spin = Math.max(spin, turned(a, p) * 60); if (b.lies) slid = Math.max(slid, aside(b, p)); else flew = Math.max(flew, aside(b, p)); }); was = now; } await wait(0);
      return { fast, spin, slid, flew }; };
    const even = Array(6).fill(1000 / 60), uneven = [65, 8, 27];
    try {
      // The limits lie just above what the moves really throw: 14.3 m/s sideways and 8.9 rad/s.
      for (const [id, times] of [['storm', [5.3, 5.4, 5.5]], ['step', [5.1, 5.2, 5.367]]]) for (const at of times) for (const [pace, last] of [['even', even], ['uneven', uneven]]) for (const [to, next] of [['Reset', () => reset.click()], ...(at === times[1] && pace === 'even' ? [["Reaper's Wheel", () => press('wheel')]] : [])]) {
        const r = await after(id, at, next, last), name = `${id} at ${at} s to ${to}, ${pace} steps: `; assert.ok(r.fast < 15, `${name}no piece shoots off (${r.fast.toFixed(1)} m/s)`); assert.ok(r.spin < 9.5, `${name}or whirls (${r.spin.toFixed(1)} rad/s)`); assert.ok(r.slid < .02, `${name}and what lies on the ground stays there (${r.slid.toFixed(2)} m)`); }
      // Not by stopping everything: what is really in the air flies on, before the tidying begins and just after.
      for (const at of [4.3, 5.25]) { const r = await after('storm', at, () => reset.click(), even); assert.ok(r.flew > 2 && r.fast > 6 && r.spin > 5, `blocks in the air at ${at} s fly on (${r.flew.toFixed(1)} m)`); }
    } finally { press('wheel'); await until(() => loud().some(s => s.buffer.name === 'wheel.m4a'), 'sound'); }
  });
  await t.test('leaving', () => { win.dispatchEvent({ type: 'pagehide' }); assert.equal(loud().length, 0); });
  await t.test('graphics card lost', async () => {
    buttons[1].click(); await until(() => loud().length, 'sound'); let told = 0; page.addEventListener('raven-lost', () => told++); raven.st.renderer.domElement.dispatchEvent({ type: 'webglcontextlost', preventDefault() {} }); const n = raven.stats.n; await play(.5);
    assert.equal(told, 1); assert.equal(raven.stats.n, n, 'no more frames'); assert.equal(loud().length, 0); assert.equal(raven.sound.state, 'closed'); assert.deepEqual(raven.casts(), []); assert.ok(buttons.every(b => b.disabled)); });
});
