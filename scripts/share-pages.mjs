import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { demoPath, shareDescription } from '../src/share.ts';

export const root = fileURLToPath(new URL('..', import.meta.url));
export const idPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const descriptionTag = /<meta\s+name="description"\s+content="([^"]*)"\s*\/?>/g;
const titleTag = /<title>[^<]*<\/title>/g;
const jsonLdTag = /<script\s+type="application\/ld\+json">([^]*?)<\/script>/g;
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };

export function escapeHtml(value) {
  return value.replace(/[&<>"]/g, (char) => entities[char]);
}

function escapeJson(value) {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

function singleMatch(source, pattern, label) {
  const matches = [...source.matchAll(pattern)];
  if (matches.length !== 1) throw new Error(`share shell: expected exactly one ${label}, got ${matches.length}`);
  return matches[0];
}

function replaceOne(source, pattern, label, replacement) {
  const match = singleMatch(source, pattern, label);
  return source.slice(0, match.index) + replacement + source.slice(match.index + match[0].length);
}

function replaceRegion(source, region, replacement) {
  const start = `<!-- share:${region}:start -->`;
  const end = `<!-- share:${region}:end -->`;
  const a = singleMatch(source, new RegExp(start, 'g'), start);
  const b = singleMatch(source, new RegExp(end, 'g'), end);
  if (b.index < a.index) throw new Error(`share shell: reversed ${region} markers`);
  return source.slice(0, a.index + start.length) + '\n' + replacement + '\n    ' + source.slice(b.index);
}

export async function loadShareCatalog(directory = root, mode = 'production') {
  const vite = await createServer({ root: directory, configFile: false, logLevel: 'silent',
    mode, server: { middlewareMode: true, hmr: false }, define: { 'import.meta.env.DEV': 'false' },
  });
  try {
    const { shareCatalog: catalog } = await vite.ssrLoadModule('/src/share-catalog.ts');
    const { SITE_URL: site } = await vite.ssrLoadModule('/src/site-data.ts');
    return { catalog, site };
  } finally {
    await vite.close();
  }
}

export async function loadShareInputs(dir, options = {}) {
  const [shell, sitemap, cards, metadata] = await Promise.all([
    readFile(path.join(dir, 'index.html'), 'utf8'),
    options.sitemap ?? readFile(path.join(root, 'public/sitemap.xml'), 'utf8'),
    options.cards ?? readFile(path.join(root, 'scripts/share-cards.json'), 'utf8').then(JSON.parse),
    options.catalog && options.site ? options : loadShareCatalog(),
  ]);
  return {
    shell, sitemap, cards, catalog: options.catalog ?? metadata.catalog, site: options.site ?? metadata.site,
    home: {
      description: singleMatch(shell, descriptionTag, 'description')[1],
      graph: JSON.parse(singleMatch(shell, jsonLdTag, 'JSON-LD')[1]),
    },
  };
}

export function effectiveDescription(entry, homeDescription) {
  if (entry.shareDescription === undefined && entry.status === 'placeholder' && /^TODO:/.test(entry.blurb)) return homeDescription;
  return typeof entry.blurb === 'string' || entry.shareDescription !== undefined ? shareDescription(entry) : '';
}

export function catalogDiagnostics(catalog, homeDescription) {
  const diagnostics = [], seen = new Set();
  for (const entry of catalog) {
    const { id, title, updatedAt } = entry;
    if (typeof id !== 'string' || !idPattern.test(id)) diagnostics.push(`C1 ${id}: unsafe id`);
    if (seen.has(id)) diagnostics.push(`C1 ${id}: duplicate id`);
    seen.add(id);
    if (typeof title !== 'string' || !title.trim() || title.length > 70 || /\bTODO\b/i.test(title)) diagnostics.push(`C2 ${id}: title`);
    const description = effectiveDescription(entry, homeDescription);
    if (typeof description !== 'string' || description.trim().length < 50 || description.length > 200 || /\bTODO\b/i.test(description)) {
      diagnostics.push(`C3 ${id}: ${entry.shareDescription === undefined ? 'description' : 'shareDescription'}`);
    }
    const date = new Date(`${updatedAt}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(updatedAt) || !Number.isFinite(+date) || date.toISOString().slice(0, 10) !== updatedAt) diagnostics.push(`C4 ${id}: updatedAt`);
  }
  return diagnostics;
}

export function expectedDemo(entry, { cards, site, home }) {
  const { id, title, author } = entry;
  const description = effectiveDescription(entry, home.description);
  const canonical = new URL(demoPath(id, '/'), site).href;
  const render = Object.hasOwn(cards.cards, id) ? cards.cards[id] : undefined;
  const authored = Boolean(render?.file && render.sha256);
  const record = authored ? render : cards.fallback;
  if (!record?.file) throw new Error('V8 fallback: not recorded');
  if (authored && !author) throw new Error(`V8 ${id}: render credit missing`);
  const image = {
    file: authored ? `og/${record.file}` : record.file,
    id: authored ? id : 'fallback',
    width: 1200, height: 630, type: 'image/jpeg', sha256: record.sha256,
    alt: authored ? `Rendered view of ${title} from the img2threejs showcase. Model by ${author}.` : record.alt,
  };
  const url = new URL(image.file, site).href;
  const meta = {
    '<title>': entry.documentTitle ?? `${title} — img2threejs`, description, canonical,
    'hreflang en': canonical, 'hreflang x-default': canonical,
    'og:type': 'website', 'og:site_name': 'img2threejs', 'og:url': canonical, 'og:title': title,
    'og:description': description, 'og:locale': 'en_US', 'og:image': url, 'og:image:secure_url': url,
    'og:image:type': image.type, 'og:image:width': String(image.width), 'og:image:height': String(image.height), 'og:image:alt': image.alt,
    'twitter:card': 'summary_large_image', 'twitter:site': '@NickDevFE', 'twitter:creator': '@NickDevFE',
  };
  const graph = {
    ...home.graph,
    '@graph': home.graph['@graph'].map((node) => node['@type'] === 'CollectionPage'
      ? { '@type': 'WebPage', '@id': `${canonical}#webpage`, url: canonical, name: title, description,
          isPartOf: node.isPartOf, about: node.about, inLanguage: 'en' } : node),
  };
  return { id, title, description, canonical, meta, graph, image, credit: authored ? `Model by ${author}.` : undefined };
}

function demoHtml(shell, page) {
  const meta = (key, value, property = 'name') => `<meta ${property}="${key}" content="${escapeHtml(value)}" />`;
  const tags = [];
  for (const [key, value] of Object.entries(page.meta)) {
    if (key === 'canonical') tags.push(`<link rel="canonical" href="${escapeHtml(value)}" />`);
    else if (key.startsWith('hreflang ')) tags.push(`<link rel="alternate" hreflang="${key.slice(9)}" href="${escapeHtml(value)}" />`);
    else if (key.startsWith('og:')) tags.push(meta(key, value, 'property'));
    else if (key.startsWith('twitter:')) tags.push(meta(key, value));
  }
  tags.push(`<script type="application/ld+json">${escapeJson(page.graph)}</script>`);
  let html = replaceOne(shell, titleTag, '<title>', `<title>${escapeHtml(page.meta['<title>'])}</title>`);
  html = replaceOne(html, descriptionTag, 'description', meta('description', page.description));
  html = replaceRegion(html, 'head', '    ' + tags.join('\n    '));
  return replaceRegion(html, 'fallback', `      <main class="seo-fallback-main">
        <h1>${escapeHtml(page.title)}</h1>
        <p>${escapeHtml(page.description)}</p>${page.credit ? `\n        <p>${escapeHtml(page.credit)}</p>` : ''}
        <a href="/">Back to the showcase</a>
      </main>`);
}

export async function writeSharePages(dir, options) {
  const inputs = await loadShareInputs(dir, options);
  const { shell, catalog, sitemap, home } = inputs;
  const diagnostics = catalogDiagnostics(catalog, home.description);
  if (diagnostics.length) throw new Error(diagnostics.join('\n'));
  // Validate every input/anchor before creating or removing any output, even on a partial rebuild.
  const pages = catalog.map((entry) => ({ entry, page: expectedDemo(entry, inputs) }));
  const files = pages.map(({ page }) => [page.id, demoHtml(shell, page)]);
  const xml = replaceOne(sitemap, /<\/urlset>/g, '</urlset>', pages.map(({ entry, page }) =>
    `  <url>\n    <loc>${escapeHtml(page.canonical)}</loc>\n    <lastmod>${entry.updatedAt}</lastmod>\n  </url>\n`).join('') + '</urlset>');
  const dest = path.join(dir, 'demo');
  await rm(dest, { recursive: true, force: true });
  await Promise.all(files.map(async ([id, html]) => {
    const subdir = path.join(dest, id);
    await mkdir(subdir, { recursive: true });
    await writeFile(path.join(subdir, 'index.html'), html);
  }));
  await writeFile(path.join(dir, 'sitemap.xml'), xml);
  return files.length;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = path.resolve(root, process.argv[2] ?? 'dist');
  try { console.log(`Share pages: ${await writeSharePages(dir)} demo documents and sitemap`); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
