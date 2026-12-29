// Run the shipped modules in Node. Only browser APIs and drawing operations are stand-ins.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createContext, SourceTextModule } from 'node:vm';
import path from 'node:path';

const root = process.env.FAN_PAGE
  ? pathToFileURL(path.resolve(process.env.FAN_PAGE) + path.sep)
  : new URL('../../public/soul-lantern-fan/', import.meta.url);
const attacks = ['awakening', 'cuts', 'cyclone', 'judgment', 'lilies', 'phantoms', 'seal'];
const flush = () => new Promise((resolve) => setImmediate(resolve));

class Element extends EventTarget {
  constructor(tag = '', attributes = {}) {
    super();
    this.attributes = new Map(Object.entries(attributes));
    this.dataset = { id: attributes['data-id'] };
    this.hidden = 'hidden' in attributes;
    this.disabled = 'disabled' in attributes;
    this.value = attributes.value ?? '';
    this.children = [];
    this.style = {};
    this.classList = new Set();
    this.classList.contains = this.classList.has.bind(this.classList);
    this.classList.toggle = (key, on) => on ? this.classList.add(key) : this.classList.delete(key);
    this.textContent = '';
    if (tag === 'canvas') {
      this.width = this.clientWidth = 390;
      this.height = this.clientHeight = 844;
    }
  }
  setAttribute(key, value) { this.attributes.set(key, String(value)); }
  getAttribute(key) { return this.attributes.get(key) ?? null; }
  removeAttribute(key) { this.attributes.delete(key); }
  prepend(node) { this.children.unshift(node); }
  querySelector(selector) {
    const id = /^\[data-id=([\w-]+)\]$/.exec(selector)?.[1];
    return this.children.find((child) => id ? child.dataset.id === id : child.tag === selector) ?? null;
  }
  dispatchEvent(event) {
    const result = super.dispatchEvent(event);
    this[`on${event.type}`]?.(event);
    return result;
  }
  click() { if (!this.disabled) this.dispatchEvent(new Event('click')); }
  getContext(kind) {
    if (kind === '2d') {
      const gradient = { addColorStop() {} };
      return new Proxy({
        getImageData: (_, __, width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
        createLinearGradient: () => gradient, createRadialGradient: () => gradient,
      }, { get: (target, key) => target[key] ?? (() => {}) });
    }
    return this.gl ??= webgl(this);
  }
}

function webgl(canvas) {
  const ids = new Map();
  const constant = (key) => ids.get(key) ?? ids.set(key, 1000 + ids.size).get(key);
  const context = { canvas, drawingBufferWidth: 390, drawingBufferHeight: 844 };
  const answers = {
    getParameter: (key) => key === constant('VERSION') ? 'WebGL 2.0'
      : [constant('SCISSOR_BOX'), constant('VIEWPORT')].includes(key) ? [0, 0, 390, 844] : 16,
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    getContextAttributes: () => ({ alpha: true }),
    getExtension: () => null,
    getSupportedExtensions: () => [],
    getProgramParameter: (_, key) => [constant('ACTIVE_UNIFORMS'), constant('ACTIVE_ATTRIBUTES')].includes(key) ? 0 : true,
    getShaderParameter: () => true,
    getProgramInfoLog: () => '',
    getShaderInfoLog: () => '',
    checkFramebufferStatus: () => constant('FRAMEBUFFER_COMPLETE'),
    isContextLost: () => false,
    getError: () => 0,
  };
  return new Proxy(context, {
    get: (target, key) => target[key] ?? answers[key] ?? (/^[A-Z][A-Z0-9_]+$/.test(key)
      ? constant(key) : target[key] = key.startsWith('create') ? () => ({}) : () => {}),
  });
}

const attrs = (tag) => Object.fromEntries([...tag.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map(([, key, value]) => [key, value ?? '']));

async function openPage({ failViewer = false } = {}) {
  const html = await readFile(new URL('index.html', root), 'utf8');
  const ids = new Map();
  const buttons = [];
  for (const [, tag, attributes] of html.matchAll(/<([a-z][\w-]*)\s+([^<>]*)>/g)) {
    const parsed = attrs(attributes);
    if (!parsed.id && !parsed['data-id']) continue;
    const element = new Element(tag, parsed);
    if (parsed.id) ids.set(parsed.id, element);
    else buttons.push(element);
  }
  const byId = (id) => ids.get(id) ?? null;
  byId('attacks').children = buttons;
  byId('viewer-status').textContent = /id="viewer-status"[^>]*>([^<]+)/.exec(html)?.[1];
  const fallbackImage = /<template id="fallback-picture">\s*<img ([^<>]+)>/.exec(html)?.[1];
  if (fallbackImage) byId('fallback-picture').content = {
    cloneNode: () => Object.assign(new Element('img', attrs(fallbackImage)), { tag: 'img' }),
  };
  const document = Object.assign(new EventTarget(), {
    body: new Element('body'),
    createElement: (tag) => Object.assign(new Element(tag), { ownerDocument: document }),
    createElementNS: (_, tag) => document.createElement(tag),
    querySelector: (selector) => byId(selector.slice(1)),
  });
  for (const element of ids.values()) element.ownerDocument = document;
  const frames = [], tasks = new Map(), loads = [], errors = [];
  const target = new EventTarget();
  let now = 0, token = 0;
  const timer = (callback, delay, repeat = 0) => tasks.set(++token, { callback, at: now + delay, repeat }) && token;
  const advance = (ms) => {
    now += ms;
    for (const [id, task] of tasks) {
      if (task.at > now) continue;
      if (task.repeat) task.at = now + task.repeat;
      else tasks.delete(id);
      task.callback();
    }
  };
  let release;
  const start = new Promise((resolve) => { release = resolve; });
  const context = createContext({
    document, Event, Blob, Response, TextDecoder, DecompressionStream,
    performance: { now: () => now }, navigator: {}, screen: { width: 390, height: 844 },
    location: { hash: '', reload() {} }, matchMedia: () => ({ matches: true }),
    innerWidth: 390, innerHeight: 844, devicePixelRatio: 1,
    addEventListener: target.addEventListener.bind(target), removeEventListener: target.removeEventListener.bind(target),
    console: { log() {}, info() {}, warn() {}, error: (error) => errors.push(error) },
    requestAnimationFrame: (callback) => frames.push(callback),
    setTimeout: timer, clearTimeout: (id) => tasks.delete(id),
    setInterval: (callback, delay) => timer(callback, delay, delay), clearInterval: (id) => tasks.delete(id),
    fetch: async (filename) => { loads.push(filename); return new Response(await readFile(new URL(filename, root))); },
    createImageBitmap: async () => ({ width: 8, height: 8, close() {} }),
    MessageChannel: class { port1 = {}; port2 = { postMessage: () => queueMicrotask(() => this.port1.onmessage()) }; },
  });
  context.window = context.self = context;
  let viewer;
  async function load(url) {
    const module = new SourceTextModule(await readFile(url, 'utf8'), {
      context, identifier: url.href,
      importModuleDynamically: (specifier, parent) => {
        viewer = start.then(() => {
          if (failViewer) throw new Error('viewer module unavailable');
          return load(new URL(specifier, parent.identifier));
        });
        return viewer;
      },
    });
    await module.link(() => assert.fail('expected a self-contained viewer bundle'));
    await module.evaluate();
    return module;
  }
  await load(new URL('showcase.js', root));
  assert.ok(viewer, 'the shell must import the viewer');
  return {
    byId, document, errors, loads, advance, viewer, release, context, buttons,
    frame() { advance(17); for (const draw of frames.splice(0)) draw(now); },
  };
}

function assertFallback(page) {
  assert.equal(page.byId('viewer-state').hidden, false);
  assert.match(page.byId('viewer-status').textContent, /viewer stopped/i);
  assert.equal(page.byId('viewer-fallback').hidden, false);
  assert.equal(page.byId('viewer-fallback').querySelector('img')?.getAttribute('src'), '../references/soul-lantern-fan.webp');
  assert.equal(page.byId('attacks').hidden, true);
  assert.equal(page.byId('sound').disabled, true);
}

test('the built shell waits, boots the viewer, and runs all seven real attack bindings', { timeout: 12_000 }, async () => {
  const page = await openPage();
  page.advance(7999);
  assert.match(page.byId('viewer-status').textContent, /^Loading/);
  page.advance(1);
  assert.match(page.byId('viewer-status').textContent, /^Still preparing/);
  page.release();
  await page.viewer;
  page.frame();
  const { log, ui, sound } = page.context.__fan;
  assert.equal(page.byId('viewer-state').hidden, true);
  assert.equal(page.byId('attacks').hidden, false);
  assert.equal(page.byId('sound').disabled, false);
  assert.equal(log.fanBytes, (await readFile(new URL('assets/fan-phone.pack', root))).length);
  // The fox loads separately. Do not begin its attack until the packed data has arrived.
  for (let i = 0; i < 300 && !log.foxLoaded; i++) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(log.foxLoaded, 'the fox finished loading');
  assert.deepEqual(page.loads.filter((url) => url.endsWith('.pack')), ['assets/fan-phone.pack', 'assets/fox-phone.pack']);
  assert.deepEqual(page.buttons.map((button) => button.dataset.id), attacks);
  for (const id of attacks) {
    const button = page.byId('attacks').querySelector(`[data-id=${id}]`);
    button.click();
    page.advance(70); // a first press on an unbuilt skill queues its setup on a short timer
    assert.equal(ui.attack?.id, id);
    assert.equal(button.getAttribute('aria-pressed'), 'true');
    assert.equal(sound.ctx, null, `audio was created before opt-in: ${id}`);
  }
  const fold = page.byId('fold');
  fold.value = '0';
  fold.dispatchEvent(new Event('input'));
  assert.equal(fold.getAttribute('aria-valuetext'), 'Closed');
  const time = page.byId('time');
  time.value = '2.35';
  time.dispatchEvent(new Event('focus'));
  assert.equal(time.getAttribute('aria-valuetext'), '2 seconds');
  time.dispatchEvent(new Event('blur'));
  page.byId('c').dispatchEvent(new Event('webglcontextlost'));
  assertFallback(page);
  assert.deepEqual(page.errors, []);
});

test('a rejected viewer import displays the cover rather than leaving the loading state', async () => {
  const page = await openPage({ failViewer: true });
  page.release();
  await assert.rejects(page.viewer, /viewer module unavailable/);
  await flush();
  page.advance(9000);
  assertFallback(page);
});
