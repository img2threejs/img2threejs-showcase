// Test-only driver: runs the light CLI in-process with injected hooks. Production code never reads
// test switches or paths from the environment; this file is the only place hooks are installed.
//   node tests/light/harness.mjs '<scenario json>' <light CLI args...>
// Scenario keys (all optional):
//   home: "<dir>"                    disposable account home (tests never use the real one)
//   cli: "<.../scripts/light/workspace.mjs>"  run that tool copy (e.g. a staged bootstrap) instead
//   exitAfterPhase: "<phase>"        exit 75 right after that phase is journaled (simulated crash)
//   exitAt: "<point>"                exit 75 at a named hook point (e.g. worktree-added, retire-after-move)
//   holdOpen: ["<rel file>", ...]    open these files of the tree at retire-before-move ...
//   lateWrite: "<text>"              ... and append <text> through those old handles at retire-after-move
//   runAt: { point, args, cwd, log } run the CLI to completion in a child at that point (a barrier)
//   failAt: { point, skip }          throw an injected failure at that point after <skip> passes
//   holdChild: { label, ready }      the bound child with that label (e.g. "git worktree") writes its
//                                    PID, touches <ready> and waits until killed (kill mid-child)
//   killAt: { point, label, requireIndex }  SIGKILL this process at that point (or the first of a
//                                    list of points; only for hook data whose label starts with
//                                    <label>, when given; with requireIndex only once the tree in
//                                    data.region has a canonical per-tree index file)
//   gitAt: { point, label, args, cwd, log, index }  run a real, ordinary `git <args>` in <cwd> once
//                                    at that point (a barrier for a concurrent author command) and
//                                    append {status, stderr, indexSha256} (of <index>) as JSON to <log>
//   mkdirAt: { point, path }      create an (empty, foreign) directory at that point
//   corruptAt: { point, file, skip } append bytes to <file> below the hook's data.dir (a tool-owned
//                                    generation) after <skip> passes
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, writeSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const self = fileURLToPath(import.meta.url);
const [scenarioText, ...argv] = process.argv.slice(2);
const scenario = JSON.parse(scenarioText);
const cli = scenario.cli ?? path.join(here, '../../scripts/light/workspace.mjs');
const store = await import(pathToFileURL(path.join(path.dirname(cli), 'git-store.mjs')).href);
if (scenario.home && store.testHooks) store.testHooks.home = scenario.home;
const handles = [];
let passes = 0;
let corruptPasses = 0;
let gitDone = false;
const matches = (spec, point, data) => spec && [spec.point].flat().includes(point) && (!spec.label || String(data?.label ?? '').startsWith(spec.label));
const hasIndex = (region) => {
  try {
    const pointer = readFileSync(path.join(region, '.git'), 'utf8').trim();
    return existsSync(path.join(pointer.replace(/^gitdir: /, ''), 'index'));
  } catch { return false; }
};
const crash = (why) => { process.stderr.write(`harness: simulated crash ${why}\n`); process.exit(75); };
if (store.testHooks) {
  store.testHooks.at = (point, data) => {
    if (scenario.exitAfterPhase && point === 'journaled' && data.phase === scenario.exitAfterPhase) crash(`after ${data.phase}`);
    if (scenario.holdOpen && point === 'retire-before-move') for (const name of scenario.holdOpen) handles.push(openSync(path.join(data.from, name), 'r+'));
    if (scenario.lateWrite && point === 'retire-after-move') {
      for (const fd of handles) { writeSync(fd, scenario.lateWrite, fstatSync(fd).size); closeSync(fd); }
    }
    if (scenario.runAt?.point === point) {
      // The barrier child runs under the same disposable home (and tool copy).
      const child = spawnSync(process.execPath, [self, JSON.stringify({ home: scenario.home, cli: scenario.cli }), ...scenario.runAt.args], { cwd: scenario.runAt.cwd, encoding: 'utf8' });
      if (scenario.runAt.log) appendFileSync(scenario.runAt.log, `status ${child.status}\n${child.stdout}${child.stderr}`);
    }
    if (scenario.holdChild && point === 'child-launching' && data.label === scenario.holdChild.label) {
      // The bound child writes its own PID (as the real launcher does), signals readiness, then
      // stays "mid-mutation" until the test kills it.
      data.argv = ['/bin/sh', '-c', 'printf %s "$$" > "$0" && : > "$1" && while :; do sleep 1; done', data.pidFile, scenario.holdChild.ready];
    }
    if (!gitDone && matches(scenario.gitAt, point, data)) {
      gitDone = true;
      const g = spawnSync('git', scenario.gitAt.args, { cwd: scenario.gitAt.cwd, encoding: 'utf8' });
      const idx = scenario.gitAt.index && existsSync(scenario.gitAt.index) ? createHash('sha256').update(readFileSync(scenario.gitAt.index)).digest('hex') : null;
      appendFileSync(scenario.gitAt.log, JSON.stringify({ point, status: g.status, stderr: g.stderr, indexSha256: idx }) + '\n');
    }
    if (scenario.mkdirAt?.point === point) mkdirSync(scenario.mkdirAt.path);
    if (scenario.corruptAt?.point === point && data?.dir && ++corruptPasses > (scenario.corruptAt.skip ?? 0)) {
      appendFileSync(path.join(data.dir, scenario.corruptAt.file), 'corrupted-by-test-379');
    }
    if (scenario.failAt?.point === point && ++passes > (scenario.failAt.skip ?? 0)) {
      throw Object.assign(new Error(`injected failure at ${point}`), { code: 'injected' });
    }
    if (scenario.exitAt === point) crash(`at ${point}`);
    // SIGKILL (no exit handlers, no further writes) at a point, optionally only for one bound child
    // label prefix: e.g. right after a real `git read-tree` returned, before its journal record.
    if (matches(scenario.killAt, point, data) && (!scenario.killAt.requireIndex || hasIndex(data.region))) {
      process.stderr.write(`harness: SIGKILL at ${point} ${data?.label ?? ''}\n`);
      process.kill(process.pid, 'SIGKILL');
    }
  };
}
const { run } = await import(pathToFileURL(cli).href);
// Older code without run(): fall back to its main so red runs exercise the same CLI contract.
if (run) await run(argv);
else {
  const child = spawn(process.execPath, [cli, ...argv], { stdio: 'inherit' });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
  child.on('exit', (code) => process.exit(code ?? 1));
}
