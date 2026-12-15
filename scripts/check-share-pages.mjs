import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { catalogDiagnostics, expectedDemo, idPattern, loadShareInputs, root } from './share-pages.mjs';
import { decodeHtml, inspectJpeg, inspectPng, parseFallback, parseHead } from './share-html.mjs';
import { FALLBACK_ALT, FALLBACK_INPUTS, MAX_CARD_BYTES, sha256 } from './make-og-demo.mjs';
import { demoPath } from '../src/share.ts';

export { sha256 };
const digest = /^[a-f0-9]{64}$/;
const fallbackFile = /^og-fallback\.([a-f0-9]{10})\.jpg$/;
const cardFile = /^([a-z0-9]+(?:-[a-z0-9]+)*)\.([a-f0-9]{10})\.jpg$/;
const missing = (error) => {
  if (error.code !== 'ENOENT') throw error;
  return undefined;
};

function equals(a, b) {
  try { assert.deepEqual(a, b); return true; } catch { return false; }
}

export function checkDemoHtml(html, expected) {
  const { id, meta, graph, title, description, credit } = expected;
  const issues = [];
  let head;
  try { head = parseHead(html); } catch (error) { issues.push(`V2 ${id}: ${error.message}`); }
  if (head) {
    let last = 0;
    for (const [key, value] of Object.entries(meta)) {
      const nodes = head.entries.get(key);
      if (nodes?.length !== 1 || nodes[0].value !== value) issues.push(`V2 ${id}: ${key}`);
      for (const node of nodes ?? []) last = Math.max(last, node.end);
    }
    for (const key of head.entries.keys()) if (!Object.hasOwn(meta, key)) issues.push(`V3 ${id}: ${key}`);
    if (Buffer.byteLength(html.slice(0, last)) > 16_384) issues.push(`V5 ${id}: required tag after byte 16384`);
    try {
      if (head.jsonLd.length !== 1) throw new Error('expected one JSON-LD script');
      const parsed = JSON.parse(head.jsonLd[0]);
      const webPage = parsed['@graph']?.find((node) => node['@type'] === 'WebPage');
      const webSite = parsed['@graph']?.find((node) => node['@type'] === 'WebSite');
      if (!webPage || !webSite) throw new Error('missing WebPage or WebSite');
      const expectedPage = graph['@graph'].find((node) => node['@type'] === 'WebPage');
      for (const key of ['url', 'name', 'description']) if (webPage[key] !== expectedPage[key]) issues.push(`V4 ${id}: ${key}`);
      if (!webSite['@id'] || webPage.isPartOf?.['@id'] !== webSite['@id']) issues.push(`V4 ${id}: isPartOf`);
      if (!equals(parsed, graph) && !issues.some((message) => message.startsWith(`V4 ${id}:`))) issues.push(`V4 ${id}: JSON-LD graph`);
    } catch (error) { issues.push(`V4 ${id}: ${error.message}`); }
  }
  if (html.includes('og-cover.png')) issues.push(`V3 ${id}: og-cover.png`);
  try {
    const { heading, links, paragraphs } = parseFallback(html);
    if (!equals(heading, [title])) issues.push(`V6 ${id}: h1`);
    if (!equals(paragraphs, credit ? [description, credit] : [description])) issues.push(`V6 ${id}: description or credit`);
    if (!links.includes('/')) issues.push(`V6 ${id}: home link`);
  } catch (error) { issues.push(`V6 ${id}: ${error.message}`); }
  return issues;
}

export function checkImage(bytes, image) {
  const { id, file, type, width, height } = image;
  if (!bytes) return [`V7a ${id}: missing ${file}`];
  const issues = [];
  const sha = sha256(bytes);
  try {
    const png = type === 'image/png';
    const info = png ? inspectPng(bytes) : inspectJpeg(bytes);
    if (info.type !== type || info.width !== width || info.height !== height) throw new Error(`expected ${type} ${width}x${height}, got ${info.type} ${info.width}x${info.height}`);
    if (!png) {
      if (info.metadata) throw new Error('JPEG APP1/APP13 metadata');
      if (bytes.length > MAX_CARD_BYTES) throw new Error(`${bytes.length} bytes exceeds ${MAX_CARD_BYTES}`);
      const name = path.basename(file);
      if (!name.endsWith(`.${sha.slice(0, 10)}.jpg`)) throw new Error('filename SHA-256 prefix');
    }
  } catch (error) { issues.push(`V7a ${id}: ${error.message}`); }
  if (!digest.test(image.sha256) || sha !== image.sha256 || (image.bytes !== undefined && bytes.length !== image.bytes)) issues.push(`V7b ${id}: sha256 or byte size`);
  return issues;
}

const defaultHome = new URL('./share-home-baseline.json', import.meta.url);

export async function checkHome(dir, baseline, run = () => true) {
  const issues = [];
  if (run('V9')) {
    try {
      const html = await readFile(path.join(dir, 'index.html'), 'utf8');
      const { entries, jsonLd } = parseHead(html);
      for (const key of new Set([...Object.keys(baseline.meta), ...entries.keys()])) {
        const actual = entries.get(key);
        if (actual?.length !== 1 || actual[0].value !== baseline.meta[key]) issues.push(`V9 home: ${key}`);
      }
      if (jsonLd.length !== 1 || !equals(JSON.parse(jsonLd[0]), baseline.graph)) issues.push('V9 home: JSON-LD');
    } catch (error) { issues.push(`V9 home: ${error.message}`); }
  }
  if (run('V7a') || run('V7b')) {
    issues.push(...checkImage(await readFile(path.join(dir, baseline.image.file)).catch(missing), baseline.image));
  }
  return issues;
}

async function cardInventory(dir, inputs, release) {
  const { cards: record, catalog } = inputs;
  const { fallback, cards = {}, fallbackCard = {} } = record;
  const ids = new Set(catalog.map(({ id }) => id));
  const issues = [], images = new Map();
  const partition = { render: [], recorded: [], unrecorded: [] };
  if (!fallback || !fallbackFile.test(fallback.file) || fallback.alt !== FALLBACK_ALT || !fallback.basis?.trim()) {
    issues.push('V8 fallback: not recorded');
  } else {
    images.set(fallback.file, { ...fallback, id: 'fallback', width: 1200, height: 630, type: 'image/jpeg' });
    const keys = new Set(Object.keys(fallback.inputs ?? {}));
    if (keys.size !== FALLBACK_INPUTS.length || FALLBACK_INPUTS.some((file) => !keys.has(file))) issues.push('V8 fallback: exact inputs not recorded');
    if (fallback.generator !== 'scripts/make-og-demo.mjs --fallback') issues.push('V8 fallback: generator not recorded');
    for (const input of FALLBACK_INPUTS) {
      const bytes = await readFile(path.join(root, input)).catch(missing);
      if (!bytes || sha256(bytes) !== fallback.inputs?.[input]) issues.push(`V8 fallback: input changed ${input}`);
    }
    if (release && (!/^\d{4}-\d{2}-\d{2}$/.test(fallback.approved ?? '') || fallback.approval === 'pending')) issues.push('V8 fallback: owner approval pending');
  }
  for (const name of await readdir(dir)) {
    if (name.startsWith('og-fallback.') && name !== fallback?.file) issues.push(`V8 fallback: unexpected file ${name}`);
  }
  const og = path.join(dir, 'og');
  const published = new Set();
  for (const name of await readdir(og).catch(missing) ?? []) {
    const match = cardFile.exec(name);
    const id = match?.[1];
    if (!ids.has(id) || !Object.hasOwn(cards, id)) issues.push(`V8 ${id ?? name}: card without clearance`);
    else if (published.has(id) || cards[id].file !== name) issues.push(`V8 ${id}: unexpected or duplicate card ${name}`);
    else published.add(id);
  }
  for (const [id, card] of Object.entries(cards)) {
    if (!ids.has(id) || !idPattern.test(id) || !card.basis?.trim()) issues.push(`V8 ${id}: card without clearance`);
    if (Object.hasOwn(fallbackCard, id)) issues.push(`V8 ${id}: in both lists`);
    if (card.file === undefined && card.sha256 === undefined) continue;
    const match = cardFile.exec(card.file);
    if (match?.[1] !== id || !digest.test(card.sha256) || !card.approved) issues.push(`V8 ${id}: invalid card record`);
    else {
      const file = `og/${card.file}`;
      images.set(file, { ...card, file, id, width: 1200, height: 630, type: 'image/jpeg' });
    }
  }
  for (const [id, reason] of Object.entries(fallbackCard)) {
    if (!ids.has(id) || typeof reason !== 'string' || !reason.trim()) issues.push(`V8 ${id}: invalid fallback record`);
  }
  for (const id of ids) {
    if (published.has(id)) partition.render.push(id);
    else if (Object.hasOwn(fallbackCard, id)) partition.recorded.push(id);
    else {
      partition.unrecorded.push(id);
      if (release) issues.push(`V8 ${id}: not recorded`);
    }
  }
  return { issues, images, partition };
}

export function sitemapLocations(xml) {
  return Array.from(xml.matchAll(/<loc>([^<]*)<\/loc>/g), ([, raw]) => decodeHtml(raw));
}

export async function checkSharePages(dir, { only, release = false, baseline, ...options } = {}) {
  const run = (rule) => !only || only === rule;
  const issues = [], empty = { render: [], recorded: [], unrecorded: [] };
  if (run('V9') || run('V7a') || run('V7b')) {
    baseline ??= JSON.parse(await readFile(defaultHome, 'utf8'));
    issues.push(...await checkHome(dir, baseline, run));
  }
  if (only === 'V9') return { issues: issues.filter((issue) => issue.startsWith('V9 ')), partition: empty };
  const inputs = await loadShareInputs(dir, options);
  const { catalog, site, home, sitemap } = inputs;
  const catalogIssues = catalogDiagnostics(catalog, home.description);
  if (catalogIssues.length) return { issues: catalogIssues, partition: empty };
  const inventory = await cardInventory(dir, inputs, release);
  if (run('V8')) issues.push(...inventory.issues);
  const dest = path.join(dir, 'demo');
  if (run('V1')) {
    const ids = new Set(catalog.map(({ id }) => id));
    for (const name of await readdir(dest).catch(missing) ?? []) if (!ids.has(name)) issues.push(`V1 ${name}: extra page`);
    for (const id of ids) {
      const children = await readdir(path.join(dest, id), { withFileTypes: true }).catch((error) => error.code === 'ENOTDIR' ? undefined : missing(error));
      if (!children?.some((item) => item.name === 'index.html' && item.isFile())) issues.push(`V1 ${id}: missing page`);
      else if (children.length !== 1) issues.push(`V1 ${id}: unexpected file`);
    }
  }
  if (!only || ['V2', 'V3', 'V4', 'V5', 'V6'].includes(only)) {
    for (const entry of catalog) {
      const html = await readFile(path.join(dest, entry.id, 'index.html'), 'utf8').catch(missing);
      if (!html) continue;
      try { issues.push(...checkDemoHtml(html, expectedDemo(entry, inputs))); }
      catch (error) { if (!issues.includes(error.message)) issues.push(error.message); }
    }
  }
  if (run('V7a') || run('V7b')) {
    for (const [file, image] of inventory.images) issues.push(...checkImage(await readFile(path.join(dir, file)).catch(missing), image));
  }
  if (run('V10')) {
    const actual = sitemapLocations(await readFile(path.join(dir, 'sitemap.xml'), 'utf8').catch(missing) ?? '');
    const expected = [...sitemapLocations(sitemap), ...catalog.map(({ id }) => `${site}demo/${id}/`)];
    if (!equals(actual.sort(), expected.sort())) issues.push('V10 sitemap: loc set differs');
  }
  if (run('V11')) {
    try {
      const data = JSON.parse(await readFile(path.join(dir, 'demos.json'), 'utf8'));
      if (data.schema !== 1 || !Array.isArray(data.demos)) throw new Error('schema 1 and demos array required');
      const ids = new Set(catalog.filter(({ catalog }) => catalog === 'three').map(({ id }) => id));
      for (const entry of data.demos) {
        if (!ids.delete(entry.id)) issues.push(`V11 ${entry.id}: extra or duplicate id`);
        if (entry.url !== `${site}#/demo/${entry.id}`) issues.push(`V11 ${entry.id}: url`);
        if (entry.shareUrl !== new URL(demoPath(entry.id, '/'), site).href) {
          issues.push(`V11 ${entry.id}: shareUrl${entry.shareUrl === undefined ? ' missing' : ''}`);
        }
      }
      for (const id of ids) issues.push(`V11 ${id}: missing id`);
    } catch (error) { issues.push(`V11 demos.json: ${error.message}`); }
  }
  return { issues: only ? issues.filter((issue) => issue.startsWith(only + ' ')) : issues, partition: inventory.partition };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const [dir = 'dist', ...args] = process.argv.slice(2);
    const at = args.indexOf('--only');
    const only = at === -1 ? undefined : args[at + 1];
    if (at !== -1 && !/^V(?:[1-689]|7[ab]|1[01])$/.test(only ?? '')) throw new Error('unknown validation rule');
    const { issues, partition } = await checkSharePages(path.resolve(root, dir), { only, release: args.includes('--release') });
    if (!only) for (const [label, ids] of [
      ['render card', partition.render], ['fallback card, recorded', partition.recorded], ['fallback card, not recorded', partition.unrecorded],
    ]) console.log(`${label}: ${ids.length} ${ids.join(' ')}`);
    for (const issue of issues) console.error(issue);
    if (issues.length) process.exitCode = 1;
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
