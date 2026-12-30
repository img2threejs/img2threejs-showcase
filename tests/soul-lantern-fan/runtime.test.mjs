// Run the shipped modules in Node. Only browser APIs and drawing operations are stand-ins.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createContext, runInContext, SourceTextModule } from 'node:vm';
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
    this.id = attributes.id;
    this.hidden = 'hidden' in attributes;
    this.disabled = 'disabled' in attributes;
    this.value = attributes.value ?? '';
    this.children = [];
    this.style = {
      setProperty(key, value) { this[key] = value; },
      removeProperty(key) { delete this[key]; },
    };
    this.classList = new Set();
    this.classList.contains = this.classList.has.bind(this.classList);
    this.classList.remove = this.classList.delete.bind(this.classList);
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
  append(node) { this.children.push(node); }
  getBoundingClientRect() { return { top: 560, bottom: 760, left: 0, right: 390, width: 390, height: 200 }; }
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
    getExtension: (name) => name === 'KHR_parallel_shader_compile' ? { COMPLETION_STATUS_KHR: constant(name) } : null,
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

async function openPage({ failViewer = false, noWebgl = false, noNativeGzip = false, missingPack = false, holdFox = false, missingFox = false } = {}) {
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
    head: new Element('head'),
    createElement: (tag) => {
      const element = Object.assign(new Element(tag), { ownerDocument: document });
      if (noWebgl) element.getContext = () => null;
      return element;
    },
    createElementNS: (_, tag) => document.createElement(tag),
    querySelector: (selector) => byId(selector.slice(1)),
  });
  document.body.classList.add('loading');
  for (const element of ids.values()) element.ownerDocument = document;
  const frames = [], tasks = new Map(), loads = [], errors = [];
  const target = new EventTarget();
  let now = 0, token = 0;
  // The viewer times render loops synchronously; a frozen mock clock cannot exit those loops.
  const origin = performance.now();
  const clock = () => now + performance.now() - origin;
  const timer = (callback, delay, repeat = 0) => tasks.set(++token, { callback, at: now + delay, repeat }) && token;
  const advance = (ms) => {
    now += ms;
    for (const [id, task] of [...tasks]) {
      if (task.at > now || !tasks.has(id)) continue;
      if (task.repeat) task.at = now + task.repeat;
      else tasks.delete(id);
      task.callback();
    }
  };
  let release, releaseFox;
  const start = new Promise((resolve) => { release = resolve; });
  const fox = holdFox && new Promise((resolve) => { releaseFox = resolve; });
  const context = createContext({
    document, Event, CustomEvent, Blob, Response, TextDecoder, AbortController,
    DecompressionStream: noNativeGzip ? undefined : DecompressionStream,
    ResizeObserver: class { observe() {} disconnect() {} },
    performance: { now: clock }, navigator: {}, screen: { width: 390, height: 844 },
    location: { hash: '', reload() {} }, matchMedia: () => ({ matches: true }),
    innerWidth: 390, innerHeight: 844, devicePixelRatio: 1,
    addEventListener: target.addEventListener.bind(target), removeEventListener: target.removeEventListener.bind(target),
    console: { log() {}, info() {}, warn() {}, error: (error) => errors.push(error) },
    requestAnimationFrame: (callback) => frames.push(callback),
    setTimeout: (callback, delay, ...args) => timer(() => callback(...args), delay), clearTimeout: (id) => tasks.delete(id),
    setInterval: (callback, delay) => timer(callback, delay, delay), clearInterval: (id) => tasks.delete(id),
    fetch: async (filename) => {
      loads.push(filename);
      if (missingPack && filename === 'assets/fan-phone.pack') return new Response(null, { status: 404 });
      if (fox && filename === 'assets/fox-phone.pack') await fox;
      if (missingFox && filename === 'assets/fox-phone.pack') return new Response(null, { status: 404 });
      const bytes = await readFile(new URL(filename, root));
      return new Response(bytes, { headers: { 'Content-Length': String(bytes.length) } });
    },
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
  const startup = /<script src="([^"]+)"/.exec(html)?.[1];
  assert.ok(startup, 'the page must execute its startup script');
  runInContext(await readFile(new URL(startup, root), 'utf8'), context);
  const shell = /<script type="module" src="([^"]+)"/.exec(html)?.[1];
  assert.ok(shell, 'the page must execute its showcase module');
  await load(new URL(shell, root));
  assert.ok(viewer, 'the shell must import the viewer');
  let standInRenderer;
  return {
    byId, document, errors, loads, advance, viewer, release, releaseFox, context, buttons,
    frame() {
      const renderer = context.__fan?.stage?.renderer;
      if (renderer && renderer !== standInRenderer) {
        standInRenderer = renderer;
        // Keep scene transforms, not the thousands of no-op WebGL draws in simulated warm-up.
        renderer.render = (scene) => scene.updateMatrixWorld();
      }
      advance(17);
      for (const draw of frames.splice(0)) draw(clock());
    },
  };
}

async function until(check, message, tick = () => {}) {
  const deadline = Date.now() + 12000;
  while (!check() && Date.now() < deadline) {
    tick();
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.ok(check(), message);
}

async function boot(page) {
  page.release();
  let evaluated = false;
  page.viewer.then(() => { evaluated = true; }, () => { evaluated = true; });
  try {
    await until(() => evaluated, 'startup while drawing frames', () => { page.advance(33); page.frame(); });
  } catch (error) {
    error.message += `: ${JSON.stringify(page.context.__fan?.log)} (${page.loads.join(', ')})`;
    throw error;
  }
  await page.viewer;
}

function assertFallback(page, reason) {
  assert.equal(page.byId('viewer-state').hidden, false);
  assert.match(page.byId('viewer-status').textContent, reason);
  assert.equal(page.byId('viewer-fallback').hidden, false);
  assert.equal(page.byId('viewer-fallback').querySelector('img')?.getAttribute('src'), '../references/soul-lantern-fan.webp');
  assert.equal(page.byId('attacks').hidden, true);
  assert.equal(page.byId('sound').disabled, true);
}

test('the built shell waits, boots the viewer, and runs all seven real attack bindings', { timeout: 35_000 }, async () => {
  const page = await openPage({ noNativeGzip: true });
  page.advance(7999);
  assert.match(page.byId('viewer-status').textContent, /^Loading/);
  page.advance(1);
  assert.match(page.byId('viewer-status').textContent, /^Still preparing/);
  await boot(page);
  const { log, ui, sound, status } = page.context.__fan;
  await until(() => status.view === 'ready', 'the first live picture', () => page.frame());
  assert.equal(page.byId('viewer-state').hidden, true);
  assert.equal(page.byId('attacks').hidden, false);
  assert.equal(page.byId('sound').disabled, false);
  const totalFan = (await readFile(new URL('assets/fan-phone.pack', root))).length;
  assert.ok(log.fanBytes > 0 && log.fanBytes < totalFan, 'the coarse fan draws before the full pack is unpacked');
  // Judgment's spirit head loads separately. Do not start the attack until its packed data has arrived.
  await until(() => log.foxLoaded && log.fanFine, 'the spirit fox head and fine fan finished loading', () => page.frame());
  assert.deepEqual(page.loads.filter((url) => url.endsWith('.pack')), ['assets/fan-phone.pack', 'assets/fox-phone.pack']);
  assert.deepEqual(page.buttons.map((button) => button.dataset.id), attacks);
  for (const id of attacks) {
    const button = page.byId('attacks').querySelector(`[data-id=${id}]`);
    button.click();
    await until(() => ui.attack?.id === id, `${id} started`, () => page.frame());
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
  assert.deepEqual(page.loads.filter((url) => url.endsWith('.m4a')), [], 'muted viewer should not download audio');
  // This context has no audio device. The opt-in must show the genuine viewer status without hiding the 3D picture.
  page.byId('sound').click();
  assert.equal(status.sound, 'unavailable');
  assert.match(page.byId('sound-status').textContent, /Sound is unavailable/);
  assert.equal(page.byId('viewer-state').hidden, true);
  page.byId('c').dispatchEvent(new Event('webglcontextlost'));
  assert.equal(status.view, 'lost');
  assertFallback(page, /graphics card stopped drawing/i);
  assert.deepEqual(page.errors, []);
});

test('Judgment shows loading on its own button while the spirit fox head downloads', { timeout: 25_000 }, async () => {
  const page = await openPage({ holdFox: true });
  await boot(page);
  const { status, ui } = page.context.__fan;
  await until(() => status.view === 'ready' && page.context.__fan.log.fanFine, 'fine fan at rest', () => page.frame());
  const judgment = page.buttons.find((button) => button.dataset.id === 'judgment');
  const note = page.byId('attack-waiting');

  judgment.click();
  assert.equal(status.waiting, 'judgment');
  assert.equal(ui.attack, null);
  assert.equal(judgment.getAttribute('aria-busy'), 'true');
  assert.equal(judgment.getAttribute('aria-describedby'), note.id);
  assert.equal(note.hidden, false);
  assert.ok(judgment.children.includes(note));

  page.byId('idle').click();
  assert.equal(status.waiting, null);
  assert.equal(judgment.getAttribute('aria-busy'), null);

  judgment.click();
  page.releaseFox();
  await until(() => ui.attack?.id === 'judgment', 'Judgment starts when the spirit fox head is ready', () => page.frame());
  assert.equal(status.waiting, null);
  assert.equal(judgment.getAttribute('aria-busy'), null);
  assert.equal(judgment.getAttribute('aria-pressed'), 'true');
});

test('a failed spirit head build marks only Judgment unavailable; other controls still play', { timeout: 25_000 }, async () => {
  const page = await openPage({ holdFox: true, missingFox: true });
  await boot(page);
  const { status, ui } = page.context.__fan;
  await until(() => status.view === 'ready', 'the first live picture', () => page.frame());
  const judgment = page.buttons.find((button) => button.dataset.id === 'judgment');

  judgment.click();
  assert.equal(status.waiting, 'judgment');
  page.releaseFox();
  await until(() => judgment.disabled, 'failed spirit head build disables Judgment', () => page.frame());
  assert.equal(status.view, 'ready');
  assert.equal(status.waiting, null);
  assert.equal(judgment.getAttribute('aria-busy'), null);
  assert.ok(judgment.children.includes(' unavailable'));
  assert.deepEqual(page.buttons.filter((button) => button.disabled), [judgment]);
  assert.equal(page.errors.length, 1);

  const requestsAfterFailure = page.loads.length;
  judgment.click();
  page.buttons[0].click();
  await until(() => ui.attack?.id === 'awakening', 'Lantern Awakening still starts', () => page.frame());
  page.frame();
  assert.equal(status.view, 'ready');
  assert.equal(page.loads.length, requestsAfterFailure, 'disabled Judgment does not request its geometry again');
});

test('a rejected viewer import displays the cover rather than leaving the loading state', async () => {
  const page = await openPage({ failViewer: true });
  page.release();
  await assert.rejects(page.viewer, /viewer module unavailable/);
  await flush();
  page.advance(9000);
  assertFallback(page, /viewer stopped/i);
});

test('no WebGL2 shows a reason and a cover without attempting to load the geometry', async () => {
  const page = await openPage({ noWebgl: true });
  page.release();
  await until(() => page.context.__fan?.status.view === 'unsupported', 'the viewer detected unsupported WebGL2');
  assertFallback(page, /needs WebGL 2/i);
  assert.deepEqual(page.loads, []);
});

test('a missing pack displays the viewer’s build-in-place state', async () => {
  const page = await openPage({ missingPack: true });
  page.release();
  await until(() => page.context.__fan?.status.step === 'build', 'the viewer is building the missing pack');
  assert.match(page.byId('viewer-status').textContent, /Building the fan here/i);
  assert.equal(page.byId('viewer-fallback').hidden, true);
  assert.equal(page.byId('sound').getAttribute('aria-pressed'), 'false');
});
