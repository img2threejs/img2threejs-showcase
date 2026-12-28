// Runs the published page's own files in Node: a small document made from index.html, a graphics card that accepts
// everything and draws nothing, a sound card that keeps count, and a clock the test turns by hand.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';

const VOID = new Set(['meta', 'link', 'img', 'path', 'input', 'br']);

class Element extends EventTarget {
  constructor(tag, attributes = {}) {
    super();
    Object.assign(this, { tag, attributes, children: [], parent: null, style: {}, width: 300, height: 150 });
    this.hidden = 'hidden' in attributes;
    this.disabled = 'disabled' in attributes;
    this.dataset = Object.fromEntries(Object.entries(attributes).filter(([k]) => k.startsWith('data-')).map(([k, v]) => [k.slice(5), v]));
    const classes = new Set((attributes.class ?? '').split(/\s+/).filter(Boolean));
    this.classList = {
      add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c),
      toggle: (c, on = !classes.has(c)) => (on ? classes.add(c) : classes.delete(c), on),
    };
  }
  append(...nodes) { for (const n of nodes) { n.parent = this; this.children.push(n); } }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  removeAttribute(name) { delete this.attributes[name]; }
  setPointerCapture() {}
  get lastChild() { return this.children.at(-1); }
  get textContent() { return this.children.map((c) => c.textContent).join(''); }
  set textContent(text) { this.children = [{ textContent: String(text), parent: this }]; }
  *all() { for (const c of this.children) if (c instanceof Element) { yield c; yield* c.all(); } }
  is(simple) {
    return [...simple.matchAll(/([#.]?)([\w-]+)|\[([\w-]+)\]/g)].every(([, kind, name, attribute]) =>
      attribute ? attribute in this.attributes : kind === '#' ? this.attributes.id === name : kind === '.' ? this.classList.contains(name) : this.tag === name);
  }
  matches(selector) {
    const steps = selector.split(' ');
    if (!this.is(steps.pop())) return false;
    for (let up = this.parent; up && steps.length; up = up.parent) if (up.is?.(steps.at(-1))) steps.pop();
    return !steps.length;
  }
  querySelectorAll(selector) { return [...this.all()].filter((e) => e.matches(selector)); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
}

function parse(html) {
  const root = new Element('document');
  let at = root;
  for (const [, comment, close, open, rest, text] of html.matchAll(/(<!--[\s\S]*?-->|<![^>]*>)|<\/([\w-]+)>|<([\w-]+)([^>]*)>|([^<]+)/g)) {
    if (comment) continue;
    if (close) at = at.parent;
    else if (open) {
      const node = new Element(open, Object.fromEntries([...rest.matchAll(/([\w:-]+)(?:="([^"]*)")?/g)].map(([, k, v = '']) => [k, v])));
      at.append(node);
      if (!VOID.has(open) && !rest.trimEnd().endsWith('/')) at = node;
    } else if (text.trim()) at.append({ textContent: text });
  }
  return root;
}

function graphics(count) {
  const numbers = new Map();
  const constant = (name) => numbers.get(name) ?? numbers.set(name, numbers.size + 1).get(name);
  const answers = {
    getContextAttributes: () => ({}), getError: () => 0, isContextLost: () => false,
    getExtension: (name) => (/multiview|multisampled/i.test(name) ? null : {}),
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    getParameter: (p) => (p === constant('VERSION') ? 'WebGL 2.0' : p === constant('SHADING_LANGUAGE_VERSION') ? 'WebGL GLSL ES 3.00'
      : p === constant('VIEWPORT') || p === constant('SCISSOR_BOX') ? new Int32Array(4) : 16),
    getProgramParameter: (_, p) => (['ACTIVE_UNIFORMS', 'ACTIVE_ATTRIBUTES', 'ACTIVE_UNIFORM_BLOCKS'].some((n) => p === constant(n)) ? 0 : true),
    getShaderParameter: () => true, getProgramInfoLog: () => '', getShaderInfoLog: () => '', getAttribLocation: () => -1,
    checkFramebufferStatus: () => constant('FRAMEBUFFER_COMPLETE'),
  };
  return new Proxy(answers, { get(target, name) {
    if (name in target) return target[name];
    if (typeof name !== 'string') return undefined;
    if (/^[A-Z0-9_]+$/.test(name)) return constant(name);
    if (/^draw(Arrays|Elements|Range)/.test(name)) return () => { count.draws++; };
    return /^(create|fence)/.test(name) ? () => ({}) : () => undefined;
  } });
}

// The clip's length and the size of its AAC frames: an encoder stores silence in a few bytes a frame.
export function readClip(bytes) {
  const file = Buffer.from(bytes), box = (name) => { const at = file.indexOf(name, 0, 'latin1'); if (at < 0) throw new Error(`no ${name} in the clip`); return at + 4; };
  const head = box('mvhd'), sizes = box('stsz');
  const duration = file.readUInt32BE(head + 16) / file.readUInt32BE(head + 12), frames = file.readUInt32BE(sizes + 8);
  const loud = Array.from({ length: frames }, (_, i) => file.readUInt32BE(sizes + 12 + i * 4)).filter((n) => n > 100).length;
  return { duration, silent: loud < frames * 0.5 };
}

export async function openPage(directory, { edit = {}, failing = () => false, patience = 60 } = {}) {
  const read = (name) => readFile(path.join(directory, name));
  const source = async (name) => (edit[name] ?? String)(String(await read(name)));
  const count = { draws: 0 }, clips = new Map(), sources = [], contexts = [], errors = [], scripts = [], held = [];
  let now = 0, frames = [], holding = false;
  const document = parse(await source('index.html')), body = document.querySelector('body');
  Object.assign(document, { hidden: false, body, head: document.querySelector('head'), documentElement: document.querySelector('html'),
    createElement: (tag) => { const e = new Element(tag); if (tag === 'canvas') e.getContext = () => (e.gl ??= graphics(count)); return e; } });
  document.createElementNS = (_, tag) => document.createElement(tag);
  document.head.append = (node) => { if (node.tag === 'script') scripts.push(node.src.split('?')[0]); };

  class AudioContext {
    constructor() { contexts.push(this); this.state = 'running'; this.destination = {}; }
    get currentTime() { return now / 1000; }
    createGain() { return { gain: { value: 1, setTargetAtTime() {} }, connect: (to) => to }; }
    createBufferSource() {
      const context = this, s = { buffer: null, from: null, until: Infinity, connect: (to) => to,
        start(_, offset = 0) { s.from = context.currentTime - offset; }, stop(at = context.currentTime) { s.until = at; },
        get playing() { return context.state === 'running' && s.from !== null && context.currentTime < Math.min(s.until, s.from + s.buffer.duration); } };
      sources.push(s);
      return s;
    }
    async decodeAudioData(bytes) {
      if (holding) await new Promise((resolve) => held.push(resolve));
      return clips.get(bytes) ?? readClip(bytes);
    }
    async resume() { this.state = 'running'; }
    async close() { this.state = 'closed'; }
  }
  const sandbox = Object.assign(new EventTarget(), {
    document, AudioContext, Response, DecompressionStream, TextDecoder, CustomEvent, setTimeout, clearTimeout, URL,
    console: { ...console, error: (...a) => errors.push(a.map(String).join(' ')), warn: (...a) => errors.push(a.map(String).join(' ')) },
    performance: { now: () => now }, requestAnimationFrame: (f) => frames.push(f), matchMedia: () => ({ matches: false }),
    location: { hash: '#test', reload() {} }, screen: { width: 1280, height: 720 }, innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
    fetch: async (url) => { const name = url.split('?')[0]; return failing(name) ? new Response('', { status: 503 }) : new Response(await read(name)); },
  });
  for (const name of ['addEventListener', 'removeEventListener', 'dispatchEvent']) sandbox[name] = sandbox[name].bind(sandbox);
  sandbox.window = sandbox.self = sandbox;
  const context = vm.createContext(sandbox);
  vm.runInContext(await source('showcase.js'), context, { filename: 'showcase.js' });
  for (const name of scripts) vm.runInContext(await source(name), context, { filename: name });

  // Plays the page on by `ms`, one frame every 16 ms, and lets files and promises through in between.
  const run = async (ms) => {
    for (const end = now + ms; now < end;) {
      now += 16;
      const due = frames;
      frames = [];
      for (const f of due) f(now);
      await new Promise(setImmediate);
    }
  };
  const until = async (test, what) => {
    for (const limit = Date.now() + patience * 1000; !test();) {
      if (Date.now() > limit) throw new Error(`${what} did not happen${errors.length ? `: ${errors.join(' | ')}` : ''}`);
      await run(16);
    }
  };
  const $ = (selector) => document.querySelector(selector);
  return { $, $$: (selector) => document.querySelectorAll(selector), run, until, count, sources, contexts, errors,
    get viewer() { return sandbox.__tiger; },
    press(selector) { const b = $(selector); if (b.disabled || b.hidden) throw new Error(`${selector} cannot be pressed`); b.dispatchEvent(new Event('click')); },
    playing: () => sources.filter((s) => s.playing),
    hide(hidden) { document.hidden = hidden; document.dispatchEvent(new Event('visibilitychange')); },
    hold() { holding = true; }, release() { holding = false; for (const resolve of held.splice(0)) resolve(); },
    pending: () => held.length };
}
