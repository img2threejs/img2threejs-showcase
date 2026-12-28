import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { currentRoute } from '../../src/router';
import { demoPath, needsDemoCatalog, planNavigation, shareDescription } from '../../src/share';

const site = 'https://img2threejs.io';
const root = fileURLToPath(new URL('../..', import.meta.url));

const a = 'bmx-endurance';
const b = 'warhauler';
const home = { name: 'home' } as const;
const routeA = { name: 'demo', id: a } as const;
const routeB = { name: 'demo', id: b } as const;
const render = (route: object) => ({ kind: 'render', route });
const tidy = (url: string, route: object) => ({ kind: 'tidy', url, route });
const leave = (url: string) => ({ kind: 'leave', url });
const hasDemo = (id: string) => id === a || id === b;

const cases = [
  ['1 home', '/', render(home), false],
  ['1 explicit index', '/index.html', render(home), false],
  ['1 bare hash', '/#', render(home), false],
  ['1 home hash', '/#/', render(home), false],
  ['1 non-route', '/#pipeline', render(home), false],
  ['2 workbench', `/#/x/${a}`, render({ name: 'workbench', id: a }), false],
  ['2 drawer', '/#/faq', render({ name: 'drawer', key: 'faq' }), false],
  ['3 legacy', `/?quality=low#/demo/${a}`, leave(`/demo/${a}/?quality=low`), true],
  ['4 unknown legacy', '/?quality=low#/demo/nope', tidy('/?quality=low', home), true],
  ['5 hash query', `/?q=one%20two#/demo/${a}?capture=1`, render(routeA), false, true],
  ['5 other hash query', `/#/demo/${a}?flag=a%20b`, render(routeA), false],
  ['5 capture search', `/?capture=1#/demo/${a}`, render(routeA), false, true],
  ['6 live hash', `/#/demo/${a}`, render(routeA), false, false, false],
  ['7 canonical', `/demo/${a}/`, render(routeA), true],
  ['7 explicit index preserves fragment', `/demo/${a}/index.html?quality=low#pipeline`, tidy(`/demo/${a}/?quality=low#pipeline`, routeA), true],
  ['7 slashless', `/demo/${a}`, tidy(`/demo/${a}/`, routeA), true],
  ['7 capture search', `/demo/${a}/?capture=1`, render(routeA), true, true],
  ['8.1 same id', `/demo/${a}/?quality=low#/demo/${a}`, tidy(`/demo/${a}/?quality=low`, routeA), true],
  ['8.2 same id with hash query', `/demo/${a}/#/demo/${a}?capture=1`, render(routeA), true, true],
  ['8.3 home', `/demo/${a}/?analytics=off#/`, leave('/?analytics=off'), true],
  ['8.4 other demo', `/demo/${a}/?quality=low#/demo/${b}`, leave(`/demo/${b}/?quality=low`), true],
  ['8.5 unknown other demo', `/demo/${a}/?quality=low#/demo/nope`, leave('/?quality=low'), true],
  ['8.6 drawer', `/demo/${a}/#/faq`, leave('/#/faq'), true],
  ['8.6 workbench', `/demo/${a}/#/x/${b}`, leave(`/#/x/${b}`), true],
  ['8.6 other demo with hash query', `/demo/${a}/#/demo/${b}?capture=1`, leave(`/#/demo/${b}?capture=1`), true, true],
  ['8.6 other demo with capture search', `/demo/${a}/?capture=1#/demo/${b}`, leave(`/?capture=1#/demo/${b}`), true, true],
  ['9 unknown path', '/demo/nope/?quality=low#/faq', leave('/?quality=low'), true],
  ['10 live same-id hash', `/demo/${b}/#/demo/${b}`, tidy(`/demo/${b}/`, routeB), true, false, false],
  ['10 live other-id hash', `/demo/${a}/#/demo/${b}`, leave(`/demo/${b}/`), true, false, false],
] as const;

for (const [name, href, expected, needsCatalog, capture = false, cold = true] of cases) {
  test(`navigation ${name}`, () => {
    const url = new URL(href, site);
    const flags = { capture, cold };
    assert.equal(needsDemoCatalog(url, flags), needsCatalog);
    assert.deepEqual(planNavigation(url, flags, needsCatalog ? hasDemo : () => {
      assert.fail('membership is only read when the catalog is needed');
    }), expected);
    if ('url' in expected) {
      const landing = new URL(expected.url, site);
      assert.equal(landing.search, url.search);
      if (url.hash.includes('?')) assert.equal(landing.hash, url.hash);
      assert.equal(planNavigation(landing, { capture, cold: true }, hasDemo).kind, 'render');
    }
  });
}

test('case 8.2 rejects a router that always strips the hash for the same id', () => {
  const url = new URL(`/demo/${a}/#/demo/${a}?capture=1`, site);
  const wrong = tidy(demoPath(a, '/'), routeA);
  const assertCase = (actual: object) => assert.deepEqual(actual, render(routeA));
  assert.throws(() => assertCase(wrong), { code: 'ERR_ASSERTION' });
  assertCase(planNavigation(url, { cold: true, capture: true }, hasDemo));
});

test('share description keeps an override, then a sentence, then whole words', () => {
  const sentence = 'A'.repeat(88) + '.';
  const wide = 'original model '.repeat(20).trimEnd();
  assert.equal(shareDescription({ blurb: `${sentence} ${wide}` }), sentence);
  assert.equal(shareDescription({ blurb: wide }), 'original model '.repeat(13).trimEnd() + '…');
  assert.equal(shareDescription({ blurb: sentence, shareDescription: wide.slice(0, 60) }), wide.slice(0, 60));
  assert.equal(shareDescription({ blurb: sentence }), sentence);
});

test('production share catalog loads without browser globals and keeps both renderer titles', async () => {
  assert.equal(typeof globalThis.navigator, 'undefined');
  assert.equal(typeof globalThis.window, 'undefined');
  assert.equal(typeof globalThis.document, 'undefined');
  const server = await createServer({
    root, configFile: false, logLevel: 'silent', server: { middlewareMode: true, hmr: false },
    define: { 'import.meta.env.DEV': 'false' },
  });
  try {
    const { shareCatalog, hasDemo: exists } = await server.ssrLoadModule('/src/share-catalog.ts');
    const { demos } = await server.ssrLoadModule('/src/demos/registry.ts');
    const { pixiDemos } = await server.ssrLoadModule('/src/pixi/registry.ts');
    const { dragonRevolver } = await server.ssrLoadModule('/src/dragon-revolver/exhibit.ts');
    const { lensStudio } = await server.ssrLoadModule('/src/eos-m6-lens-studio/exhibit.ts');
    const { serpentKatana } = await server.ssrLoadModule('/src/serpent-katana/exhibit.ts');
    const all = [...demos, ...pixiDemos, lensStudio, dragonRevolver, serpentKatana];
    const ids = shareCatalog.map(({ id }: { id: string }) => id).sort();
    assert.deepEqual(ids, all.map(({ id }) => id).sort());
    assert.ok(all.every(({ id }) => exists(id)));
    assert.equal(exists('robin-nami-sunny'), false);
    for (const [id, title] of [
      ['eos-m6-lens-studio', 'Canon EOS M6 · Lens Studio · img2threejs'],
      ['dragon-revolver', 'Dragon Revolver · img2threejs'],
      ['serpent-katana', 'Serpent Katana · img2threejs'],
      ['coffee-house', 'Moonlight Cafe — PixiJS Showcase'],
    ]) {
      assert.equal(shareCatalog.find((entry: { id: string }) => entry.id === id).documentTitle, title);
    }
    await assert.rejects(server.ssrLoadModule('/src/pixi/showcase.ts'), /navigator is not defined/);
  } finally {
    await server.close();
  }
});

test('a pathname selects its viewer even when there is no hash', () => {
  const globals = globalThis as unknown as { window?: { location: URL } };
  globals.window = { location: new URL(`${site}/demo/bmx-endurance/?quality=low`) };
  try {
    assert.deepEqual(currentRoute(), { name: 'demo', id: 'bmx-endurance' });
  } finally {
    delete globals.window;
  }
});

test('analytics preserves legacy paths, referrers, and persisted consent on restore', async () => {
  const globals = globalThis as unknown as Record<string, unknown>;
  const server = await createServer({ root, configFile: false, logLevel: 'silent', server: { middlewareMode: true, hmr: false } });
  const events: unknown[][] = [];
  let preference: string | null = null;
  try {
    const { initAnalytics, trackPageView, reportableLocation } = await server.ssrLoadModule('/src/analytics.ts');
    const location = new URL(`${site}/`);
    globals.window = { location, gtag: (...args: unknown[]) => events.push(args), localStorage: { getItem: () => preference } };
    globals.navigator = { webdriver: false };
    globals.document = { referrer: 'https://example.test/', querySelector: () => ({}) };
    initAnalytics();
    trackPageView('Home');
    trackPageView('Restored', `${site}/demo/bmx-endurance`, { restored: true });
    location.hash = '#/faq';
    trackPageView('FAQ');
    const views = events.filter((entry) => entry[0] === 'event' && entry[1] === 'page_view')
      .map((entry) => entry[2] as Record<string, string>);
    assert.deepEqual(views.map((view) => [view.page_location, view.page_referrer]), [
      [`${site}/`, 'https://example.test/'],
      [`${site}/demo/bmx-endurance`, undefined],
      [`${site}/faq`, `${site}/demo/bmx-endurance`],
    ]);
    assert.equal(Object.hasOwn(views[1], 'page_referrer'), false);
    preference = '1';
    trackPageView('Disabled restore', `${site}/demo/bmx-endurance`, { restored: true });
    trackPageView('Disabled navigation', `${site}/faq`);
    preference = null;
    trackPageView('Enabled restore', `${site}/demo/bmx-endurance`, { restored: true });
    const laterViews = events.filter(([kind, name]) => kind === 'event' && name === 'page_view').slice(3)
      .map(([, , payload]) => payload as Record<string, string>);
    assert.deepEqual(laterViews.map(({ page_title, page_referrer }) => [page_title, page_referrer]), [['Enabled restore', undefined]]);
    for (const path of ['/demo/bmx-endurance/', '/demo/bmx-endurance/index.html', '/#/demo/bmx-endurance']) {
      location.href = `${site}${path}`;
      location.search = '?quality=low';
      assert.equal(reportableLocation(), `${site}/demo/bmx-endurance?quality=low`, path);
    }
    for (const [path, expected] of [['/?a=1#/faq', '/faq?a=1'], ['/#pipeline', '/pipeline'], ['/index.html#/', '/index.html/']]) {
      location.href = `${site}${path}`;
      assert.equal(reportableLocation(), `${site}${expected}`, path);
    }
  } finally {
    delete globals.window;
    delete globals.navigator;
    delete globals.document;
    await server.close();
  }
});
