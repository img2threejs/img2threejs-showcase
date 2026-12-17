// Root-bound typecheck of exactly the projected entry: no `include: src`, no raw registry.
import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fail } from './selection.mjs';

export function typecheck(ctx, worktreeTsconfig) {
  const { ts } = ctx.tools;
  const config = JSON.parse(readFileSync(worktreeTsconfig, 'utf8'));
  const { options, errors } = ts.convertCompilerOptionsFromJson(config.compilerOptions, ctx.root);
  if (errors.length) fail('tsconfig', 'tsconfig.json compilerOptions are invalid');
  options.typeRoots = [path.join(ctx.root, 'node_modules/@types')];
  const host = ts.createCompilerHost(options);
  host.getCurrentDirectory = () => ctx.root;
  const roots = [path.join(ctx.root, 'src/light/entry.ts'), path.join(ctx.root, 'src/vite-env.d.ts')];
  const program = ts.createProgram(roots, options, host);
  const diagnostics = ts.getPreEmitDiagnostics(program);
  if (diagnostics.length) {
    fail('typecheck', ts.formatDiagnostics(diagnostics, { getCanonicalFileName: (x) => x, getCurrentDirectory: () => ctx.root, getNewLine: () => '\n' }));
  }
  const project = []; const declarations = [];
  for (const file of program.getSourceFiles()) {
    const real = realpathSync(file.fileName);
    if (ctx.files.has(real)) project.push(path.relative(ctx.root, real));
    else if (real.startsWith(ctx.tools.nm + path.sep) && real.endsWith('.d.ts')) declarations.push(path.relative(ctx.tools.nm, real));
    else fail('typecheck-graph', `compiler resolved a file outside the selection: ${real}`);
  }
  return { project: project.sort(), declarations: declarations.length };
}
