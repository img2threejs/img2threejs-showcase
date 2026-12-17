// Finite selected-demo graph: one exact ID lookup, a literal import/asset walk, and the host
// projection. Everything here reads through an `io` object so the same rules run against a pinned
// Git tree (before the first checkout byte) and against the author's working files (sync/build).
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const here = path.dirname(fileURLToPath(import.meta.url));
export const toolRoot = path.resolve(here, '../..');
export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const posix = path.posix;

export class LightError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
export const fail = (code, message) => { throw new LightError(code, message); };

/** TypeScript is the only parser. Search explicit roots; never install implicitly. */
export function loadTypeScript(roots) {
  for (const root of roots.filter(Boolean)) {
    const manifest = path.join(root, 'package.json');
    if (!existsSync(manifest)) continue;
    try { return createRequire(manifest)('typescript'); } catch { /* next root */ }
  }
  fail('prerequisite-typescript', `TypeScript is required to read the pinned catalog. Run npm ci in ${roots[0]} or omit --no-install.`);
}

const literalPath = /^[A-Za-z0-9_.@-]+(?:\/[A-Za-z0-9_.@-]+)*$/;
export function assertLiteralPath(name) {
  if (!literalPath.test(name) || name.split('/').some((part) => part === '.' || part === '..' || part === '.git' || part.toLowerCase() === '.git')) {
    fail('invalid-path', `not a literal repository path: ${JSON.stringify(name)}`);
  }
  return name;
}

export function readJson(name) { return JSON.parse(readFileSync(path.join(here, name), 'utf8')); }

/** io over a checked-out tree: only regular, non-aliased files count. */
export function diskIO(root) {
  const real = realpathSync(root);
  return {
    root: real,
    isFile(name) {
      const full = path.join(real, name);
      try { return lstatSync(full).isFile() && realpathSync(full) === full; } catch { return false; }
    },
    read(name) { return this.isFile(name) ? readFileSync(path.join(real, name)) : null; },
  };
}

/** io over a fixed map of path -> bytes (pinned Git tree reads use this after a batch read). */
export function mapIO(files) {
  return { isFile: (name) => files.has(name), read: (name) => files.get(name) ?? null };
}

// ---------------------------------------------------------------- catalog

const registryPath = 'src/demos/registry.ts';

/** Parse the literal `authored` array. Throws on anything not literal enough to select exactly. */
export function parseCatalog(ts, text) {
  const file = ts.createSourceFile('registry.ts', text, ts.ScriptTarget.Latest, true);
  const declarations = file.statements.filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .filter((item) => item.name.getText(file) === 'authored');
  if (declarations.length !== 1) fail('catalog-shape', 'expected exactly one authored catalog declaration');
  const array = declarations[0].initializer;
  if (!array || !ts.isArrayLiteralExpression(array)) fail('catalog-shape', 'authored catalog must be a literal array');
  const entries = array.elements.map((node) => {
    if (!ts.isObjectLiteralExpression(node)) fail('catalog-shape', 'catalog entries must be object literals');
    const prop = (name) => node.properties.find((item) => item.name?.getText(file) === name);
    const id = prop('id')?.initializer;
    if (!id || !ts.isStringLiteral(id)) fail('catalog-shape', 'catalog id must be a string literal');
    const title = prop('title')?.initializer;
    const runtimeImports = [];
    let computedImport = false;
    const loader = prop('loadRuntime');
    const visit = (child) => {
      if (ts.isCallExpression(child) && child.expression.kind === ts.SyntaxKind.ImportKeyword) {
        const arg = child.arguments[0];
        if (child.arguments.length === 1 && ts.isStringLiteral(arg)) runtimeImports.push(arg.text);
        else computedImport = true;
      }
      ts.forEachChild(child, visit);
    };
    if (loader) visit(loader);
    let reference = null;
    const ref = prop('referenceImage')?.initializer;
    if (ref) reference = baseRelative(ts, file, ref);
    return {
      id: id.text,
      title: title && ts.isStringLiteral(title) ? title.text : null,
      runtimeImports, computedImport,
      reference,
      start: node.getStart(file), end: node.end, text: node.getText(file),
    };
  });
  const seen = new Set();
  for (const entry of entries) {
    if (seen.has(entry.id)) fail('catalog-duplicate', `duplicate catalog id ${entry.id}`);
    seen.add(entry.id);
  }
  return { entries, arrayStart: array.getStart(file), arrayEnd: array.end, text };
}

/** `BASE + 'x'` or `${BASE}x` -> 'x'; anything else -> { unsupported } */
function baseRelative(ts, file, node) {
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken
    && node.left.getText(file) === 'BASE' && ts.isStringLiteral(node.right)) return { path: node.right.text };
  if (ts.isTemplateExpression(node) && node.head.text === '' && node.templateSpans.length === 1
    && node.templateSpans[0].expression.getText(file) === 'BASE') return { path: node.templateSpans[0].literal.text };
  if (ts.isStringLiteral(node) && node.text === '') return { path: null };
  return { unsupported: node.getText(file) };
}

// ---------------------------------------------------------------- graph

const codeFile = /\.(?:ts|js|mjs)$/;

/** Literal module graph from roots. Returns files, bare specifiers and module-URL/`?url` assets. */
export function resolveGraph(ts, io, roots, { stopAt = new Set(), skipDynamicIn = new Set() } = {}) {
  const files = new Set();
  const bare = new Set();
  const edges = [];
  const pending = [...roots];
  const violations = [];
  const resolveRelative = (importer, spec) => {
    const raw = posix.normalize(posix.join(posix.dirname(importer), spec.split('?')[0]));
    if (raw.startsWith('../') || raw === '..') { violations.push(`${importer}: ${spec} leaves the repository`); return null; }
    const candidates = [raw, `${raw}.ts`, `${raw}.js`, posix.join(raw, 'index.ts')];
    if (raw.endsWith('.js')) candidates.push(raw.slice(0, -3) + '.ts');
    const found = candidates.find((candidate) => io.isFile(candidate));
    if (!found) violations.push(`${importer}: unresolved ${spec}`);
    return found ?? null;
  };
  while (pending.length) {
    const name = pending.pop();
    if (files.has(name)) continue;
    if (!io.isFile(name)) { violations.push(`missing ${name}`); continue; }
    files.add(name);
    if (!codeFile.test(name) || name.endsWith('.d.ts') || stopAt.has(name)) continue;
    const source = io.read(name).toString('utf8');
    const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
    const add = (spec, kind) => {
      if (spec.startsWith('.')) {
        if (spec.includes('?') && !spec.endsWith('?url') && !spec.endsWith('?raw')) { violations.push(`${name}: unsupported query ${spec}`); return; }
        const target = resolveRelative(name, spec);
        if (target) { edges.push([name, target, kind]); pending.push(target); }
      } else if (spec.startsWith('/') || /^[a-z]+:/i.test(spec)) violations.push(`${name}: absolute or URL import ${spec}`);
      else bare.add(spec);
    };
    const visit = (node) => {
      if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier) {
        if (!(ts.isImportDeclaration(node) && node.importClause?.isTypeOnly)) add(node.moduleSpecifier.text, 'static');
        else add(node.moduleSpecifier.text, 'type');
      }
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && !skipDynamicIn.has(name)) {
        const arg = node.arguments[0];
        if (node.arguments.length === 1 && ts.isStringLiteral(arg)) add(arg.text, 'dynamic');
        else violations.push(`${name}: computed dynamic import`);
      }
      if (ts.isNewExpression(node) && node.expression.getText(file) === 'URL'
        && node.arguments?.length === 2 && node.arguments[1].getText(file) === 'import.meta.url') {
        const arg = node.arguments[0];
        if (ts.isStringLiteral(arg) && arg.text.startsWith('.')) add(arg.text, 'url');
        else violations.push(`${name}: non-literal module URL`);
      }
      if (ts.isPropertyAccessExpression(node) && node.expression.getText(file) === 'import.meta' && node.name.text === 'glob') {
        violations.push(`${name}: import.meta.glob is not finite`);
      }
      if (ts.isImportTypeNode?.(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
        add(node.argument.literal.text, 'type');
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  return { files, bare, edges, violations };
}

/** Collect `import.meta.env.BASE_URL` use in demo-owned code: unknown public data is not served. */
export function publicDataUses(ts, io, names) {
  const uses = [];
  for (const name of names) {
    if (!codeFile.test(name)) continue;
    const source = io.read(name).toString('utf8');
    if (!source.includes('BASE_URL')) continue;
    const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true);
    const visit = (node) => {
      if (ts.isPropertyAccessExpression(node) && node.getText(file) === 'import.meta.env.BASE_URL') uses.push(name);
      ts.forEachChild(node, visit);
    };
    visit(file);
  }
  return uses;
}

// ---------------------------------------------------------------- eligibility

export const families = ['three:ordinary', 'three:shared', 'three:generated', 'three:robot', 'pixi', 'lens-studio', 'standalone', 'workspace'];

/** The pinned descriptor inventory. Status is evidence, not a guess from an id prefix. */
export function eligibilityTable() { return readJson('eligibility.json'); }

/**
 * Exact descriptor for one id. A brand-new scaffold (id in catalog, not in pinned table, factory
 * produced by the pinned scaffold) is `three:ordinary` only if its graph stays in its own folder.
 */
export function describe(ts, io, id, framework = readJson('framework.json')) {
  const table = eligibilityTable();
  const pinned = table.entries[id];
  if (pinned && pinned.status !== 'eligible') {
    return { status: 'ineligible', id, kind: pinned.kind, reasonCode: pinned.reasonCode, diagnostic: pinned.diagnostic, supportedActions: [] };
  }
  const registry = io.read(registryPath);
  if (!registry) fail('catalog-missing', `${registryPath} is not present`);
  const catalog = parseCatalog(ts, registry.toString('utf8'));
  const entry = catalog.entries.find((item) => item.id === id);
  const reject = (kind, reasonCode, diagnostic) => ({ status: 'ineligible', id, kind, reasonCode, diagnostic, supportedActions: [] });
  if (!entry) {
    if (pinned) return reject(pinned.kind, 'catalog-mismatch', `${id} is pinned but absent from the catalog`);
    return reject('unknown', 'unknown-id', `no catalog entry or family descriptor named ${id}`);
  }
  if (entry.computedImport || entry.runtimeImports.length === 0) return reject('three:generated', 'computed-runtime', 'runtime loader has no literal import');
  const demoDir = `src/demos/${id}/`;
  const runtimeBare = entry.runtimeImports.filter((spec) => !spec.startsWith('.'));
  const roots = entry.runtimeImports.filter((spec) => spec.startsWith('.')).map((spec) => {
    const raw = posix.normalize(posix.join('src/demos', spec));
    return [raw, `${raw}.ts`, `${raw}.js`, posix.join(raw, 'index.ts')].find((candidate) => io.isFile(candidate)) ?? raw;
  });
  const hostFiles = new Set(framework.host['three:ordinary']);
  const graph = resolveGraph(ts, io, roots, { stopAt: hostFiles });
  for (const spec of runtimeBare) graph.bare.add(spec);
  if (graph.violations.length) return reject('three:generated', 'graph-not-finite', graph.violations.join('; '));
  const foreign = [...graph.files].filter((name) => !name.startsWith(demoDir) && !hostFiles.has(name));
  if (foreign.length) return reject('three:shared', 'adapter-unverified', `imports outside ${demoDir}: ${foreign.join(', ')}`);
  const allowedBare = new Set(framework.packageImports);
  const strayBare = [...graph.bare].filter((spec) => !allowedBare.has(spec));
  if (strayBare.length) return reject('three:generated', 'package-unverified', `package imports not in framework allow-set: ${strayBare.join(', ')}`);
  const demoOwned = [...graph.files].filter((name) => name.startsWith(demoDir));
  const publicUses = publicDataUses(ts, io, demoOwned);
  if (publicUses.length) return reject('three:generated', 'public-data-unverified', `BASE_URL public data in ${[...new Set(publicUses)].join(', ')}`);
  if (entry.reference?.unsupported) return reject('three:ordinary', 'reference-not-literal', `referenceImage ${entry.reference.unsupported}`);
  const referencePath = entry.reference?.path ? `public/${assertLiteralPath(entry.reference.path)}` : null;
  const runtimeAssets = referencePath && io.isFile(referencePath) ? [referencePath] : [];
  const demoFiles = demoOwned.sort();
  return {
    status: 'eligible', kind: 'three:ordinary', id,
    title: entry.title,
    canonicalRoute: `/demo/${id}/`,
    entry: 'src/light/entry.ts',
    editableInputs: demoFiles,
    runtimeFiles: [...framework.host['three:ordinary'], ...demoFiles].sort(),
    typeRoots: ['src/vite-env.d.ts'],
    runtimeAssets,
    referenceMissing: Boolean(referencePath) && runtimeAssets.length === 0,
    sharedEdges: [],
    packageImports: [...graph.bare].sort(),
    exportStrategy: 'portable-three-source',
    offlinePrerequisites: ['npm dependencies installed by `npm run light -- open|new` (or explicit install)'],
    evidence: pinned?.evidence ?? 'new scaffold: graph confined to its own folder by the pinned scaffold',
  };
}

/** Paths to materialize: tooling + host + selected demo + selected public assets. Literal files only. */
export function sparsePaths(descriptor, framework = readJson('framework.json'), extra = []) {
  const set = new Set([...framework.tooling, ...descriptor.runtimeFiles, ...descriptor.runtimeAssets, ...extra]);
  for (const name of set) assertLiteralPath(name);
  return [...set].sort();
}

// ---------------------------------------------------------------- projection of host files

/** Single-entry registry: prefix + `[entry]` + suffix; empty reference becomes ''. */
export function projectRegistry(ts, text, id, { referenceMissing }) {
  const catalog = parseCatalog(ts, text);
  const entry = catalog.entries.find((item) => item.id === id);
  if (!entry) fail('catalog-mismatch', `${id} not in catalog`);
  let entryText = entry.text;
  if (referenceMissing) {
    const ts2 = ts.createSourceFile('e.ts', `(${entryText})`, ts.ScriptTarget.Latest, true);
    let node = null;
    const visit = (child) => {
      if (ts.isPropertyAssignment(child) && child.name.getText(ts2) === 'referenceImage') node = child.initializer;
      if (!node) ts.forEachChild(child, visit);
    };
    visit(ts2);
    if (!node) fail('catalog-shape', 'referenceImage missing');
    const start = node.getStart(ts2) - 1;
    entryText = entryText.slice(0, start) + "''" + entryText.slice(node.end - 1);
  }
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  let out = text.slice(0, catalog.arrayStart) + `[${eol}  ${entryText},${eol}]` + text.slice(catalog.arrayEnd);
  // BASE / REPO stay declared; if the single entry no longer reads BASE the strict compiler flags it.
  if (!/\bBASE\b/.test(entryText)) out = out.replace(`const BASE = import.meta.env.BASE_URL;${eol}`, `const BASE = import.meta.env.BASE_URL;${eol}void BASE;${eol}`);
  if (!/\bREPO\b/.test(entryText)) out = out.replace(/(const REPO = '[^']*';)(\r?\n)/, `$1$2void REPO;$2`);
  return out;
}

const robotCondition = "demo.id === 'man-robot-studio'";
const thumbLine = '<img class="demo-ref-thumb" src="${demo.referenceImage}"';

/** Remove the robot branch (exact AST match) and scope the empty-reference state to light mode. */
export function projectHost(ts, text) {
  const file = ts.createSourceFile('demo.ts', text, ts.ScriptTarget.Latest, true);
  const matches = [];
  const visit = (node) => {
    if (ts.isIfStatement(node) && node.expression.getText(file) === robotCondition) matches.push(node);
    ts.forEachChild(node, visit);
  };
  visit(file);
  if (matches.length !== 1) fail('host-anchor', `expected one robot branch in src/pages/demo.ts, found ${matches.length}`);
  const block = matches[0];
  const body = block.thenStatement.getText(file);
  if (!body.includes("import('./robotStudio')") || !body.includes("import('./robotStudioExports')") || block.elseStatement) {
    fail('host-anchor', 'robot branch no longer matches the pinned shape');
  }
  // Remove the statement and its leading indentation/newline only.
  let start = block.getStart(file);
  while (start > 0 && (text[start - 1] === ' ' || text[start - 1] === '\t')) start -= 1;
  let end = block.end;
  if (text[end] === '\r') end += 1;
  if (text[end] === '\n') end += 1;
  let out = text.slice(0, start) + text.slice(end);
  const lines = out.split('\n');
  const hits = lines.filter((line) => line.includes(thumbLine));
  if (hits.length !== 1) fail('host-anchor', `expected one reference thumbnail line, found ${hits.length}`);
  const index = lines.indexOf(hits[0]);
  const indent = hits[0].match(/^\s*/)[0];
  const cr = hits[0].endsWith('\r') ? '\r' : '';
  const element = hits[0].trim().replace(/\r$/, '');
  lines[index] = `${indent}\${demo.referenceImage ? \`${element}\` : '<p class="light-empty-reference" data-light-empty-reference>No reference image yet. Add public/references/' + demo.id + '.png (or .jpg/.webp), then run npm run light:sync.</p>'}${cr}`;
  out = lines.join('\n');
  return out;
}

export { registryPath };
