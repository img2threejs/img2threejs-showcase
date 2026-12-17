// Test-only driver: runs the light CLI in-process with injected hooks. Production code never reads
// test switches or paths from the environment; this file is the only place hooks are installed.
//   node tests/light/harness.mjs '<scenario json>' <light CLI args...>
// Scenario keys (all optional):
//   exitAfterPhase: "<phase>"        exit 75 right after that phase is journaled (simulated crash)
//   exitAt: "<point>"                exit 75 at a named hook point (e.g. worktree-added, retire-after-move)
//   holdOpen: ["<rel file>", ...]    open these files of the tree at retire-before-move ...
//   lateWrite: "<text>"              ... and append <text> through those old handles at retire-after-move
//   runAt: { point, args, cwd, log } run the CLI to completion in a child at that point (a barrier)
//   failAt: { point, skip }          throw an injected failure at that point after <skip> passes
//   mkdirAt: { point, path }         create an (empty, foreign) directory at that point
//   corruptAt: { point, file, skip } append bytes to <file> below the hook's data.dir (a tool-owned
//                                    generation) after <skip> passes
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, closeSync, fstatSync, mkdirSync, openSync, writeSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const cli = path.join(here, '../../scripts/light/workspace.mjs');
const [scenarioText, ...argv] = process.argv.slice(2);
const scenario = JSON.parse(scenarioText);
const store = await import('../../scripts/light/git-store.mjs');
const handles = [];
let passes = 0;
let corruptPasses = 0;
const crash = (why) => { process.stderr.write(`harness: simulated crash ${why}\n`); process.exit(75); };
if (store.testHooks) {
  store.testHooks.at = (point, data) => {
    if (scenario.exitAfterPhase && point === 'journaled' && data.phase === scenario.exitAfterPhase) crash(`after ${data.phase}`);
    if (scenario.holdOpen && point === 'retire-before-move') for (const name of scenario.holdOpen) handles.push(openSync(path.join(data.from, name), 'r+'));
    if (scenario.lateWrite && point === 'retire-after-move') {
      for (const fd of handles) { writeSync(fd, scenario.lateWrite, fstatSync(fd).size); closeSync(fd); }
    }
    if (scenario.runAt?.point === point) {
      const child = spawnSync(process.execPath, [cli, ...scenario.runAt.args], { cwd: scenario.runAt.cwd, encoding: 'utf8' });
      if (scenario.runAt.log) appendFileSync(scenario.runAt.log, `status ${child.status}\n${child.stdout}${child.stderr}`);
    }
    if (scenario.mkdirAt?.point === point) mkdirSync(scenario.mkdirAt.path);
    if (scenario.corruptAt?.point === point && data?.dir && ++corruptPasses > (scenario.corruptAt.skip ?? 0)) {
      appendFileSync(path.join(data.dir, scenario.corruptAt.file), 'corrupted-by-test-379');
    }
    if (scenario.failAt?.point === point && ++passes > (scenario.failAt.skip ?? 0)) {
      throw Object.assign(new Error(`injected failure at ${point}`), { code: 'injected' });
    }
    if (scenario.exitAt === point) crash(`at ${point}`);
  };
}
const { run } = await import('../../scripts/light/workspace.mjs');
// Older code without run(): fall back to its main so red runs exercise the same CLI contract.
if (run) await run(argv);
else {
  const child = spawn(process.execPath, [cli, ...argv], { stdio: 'inherit' });
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
  child.on('exit', (code) => process.exit(code ?? 1));
}
