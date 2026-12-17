# Showcase light workspace

Implementation notes for Nick #379 / Nho #378. The controlling contract is the revised
implementation contract reviewed cross-vendor before this work; this file records what the code
does and what it does not yet prove.

## Shape

| Piece | File | Role |
|---|---|---|
| CLI | `scripts/light/workspace.mjs` | `new/open/list/remove` from a clone; `install/sync/dev/build/preview/export/typecheck` inside a workspace. Built-in modules until deps exist. |
| Private Git | `scripts/light/git-store.mjs` | Sandboxed Git env, clone identity (common-dir device+inode), hardlink-only object snapshot, locks, fsynced journal, no-checkout worktree + literal per-worktree sparse patterns, guarded removal. |
| Selection | `scripts/light/selection.mjs`, `framework.json`, `eligibility.json` | Literal catalog AST, finite import/URL graph, typed descriptor per id, host/registry projection by exact AST anchors. |
| Generations | `scripts/light/projection.mjs` | Content-addressed serve/authored/asset copies; atomic `current.json`; previous good generation kept. |
| Serving | `scripts/light/vite.mjs` | `configFile:false`, `publicDir:false`, private cache, prewarmed optimizer, exact dev allow gate, emitted preview allow-set, load/resolve guards. |
| Export | `scripts/light/export.mjs` | Unchanged `createSourceArchive` over the generation's authored inputs. |
| Browser | `src/light/*` | Entry reading `data-light-id`, local `/source/<id>.zip` provider, typed contract. |
| Tests | `tests/light/*` | Synthetic remote-less donors; git lifecycle, selection, delivery. |

## Lifecycle phases

`reserved → registered → materialized → scaffolded → ready → removing → removed`. Before the
first write, the root, every donor-owned path (main checkout, common dir, every registered
worktree and its per-tree admin dir), the canonical target and the pinned selection are
validated read-only; `list` never writes. Each operation then takes the slug lock and, in a
fixed order, case-folded canonical **target** and **branch** locks (the same keys for default and
explicit values), so a loser leaves no record, branch or directory. Each phase is written
atomically and fsynced before the next side effect. `IMG2_LIGHT_STOP_AFTER=<phase>` and
`IMG2_LIGHT_CRASH_AT=worktree-added` simulate crashes for tests. `--resume <operationId>`
continues only an identical request (argument fingerprint and recorded base/branch/target),
re-checks the exact per-tree registration (recorded gitdir, back-pointer, private store, branch
tip), adopts a registration that landed without its journal record only if it is exactly the
pointer-only tree on the branch at the base, and otherwise refuses without changing anything.

Removal re-validates under the slug, generation and serve locks, journals `removing`, moves the
worktree to `<root>/retired/` with `git worktree move`, re-checks there, and only then lets Git
delete it; a late write restores the workspace in place. Generated data is never recursively
deleted: the owned `gen/<slug>` tree is moved to `<root>/retired/` and reported.

## Generations and outputs

A generation is immutable and content-addressed. Commands hold the token returned by their own
sync rather than re-reading `current.json`. An existing generation or build output is reused only
after every file and the exact file set match its manifest (otherwise quarantined, never
deleted, and rebuilt). Builds run in private staging, record Rollup's emitted set plus the
selected public assets and ZIP, verify the staging tree equals that set, then rename into place.
Dev re-runs the full validated sync on edits and restarts on the new token; on failure it keeps
serving the last good generation and prints the error. Export destinations are validated before
any write. Dependency stores are used only when `node_modules` is not aliased and the selected
closure (vite, typescript, @types/three, esbuild, rollup, three) matches the pinned lockfile.

## Eligibility matrix (pinned inventory, 40 rows)

| Kind | Status / reason | Rows |
|---|---|---:|
| `three:ordinary` | eligible (zoom-lens; fixture evidence) | 1 |
| `three:ordinary` | ineligible `adapter-unverified` (statically ordinary-shaped, **not** verified) | 16 |
| `three:generated` | ineligible `package-unverified` / `public-data-unverified` / `graph-not-finite` | 7 / 4 / 1 |
| `three:shared` | ineligible `adapter-unverified` | 1 |
| `three:robot`, `pixi`, `lens-studio` | ineligible `adapter-unimplemented` | 1 / 1 / 1 |
| `standalone` | ineligible `adapter-unimplemented` | 3 |
| `workspace` | ineligible `adapter-unimplemented` | 4 |

Only zoom-lens has a pinned pre-install selection (finite files + SHA-256) so `open --no-install`
works in a clean clone without `node_modules`; `tests/light/selection.test.mjs` proves it equals
the AST-derived descriptor. No row is promoted without its own evidence.

## Benchmark: foundation now, final gate later

`scripts/light/benchmark.mjs` is a **foundation** run: it re-enables the `file` transport only for
its own disposable baseline clone (`--no-local`, no alternates), hard-fails on an unknown SHA,
a recorded base that differs from `--sha`, or the `--max-bytes` bound (exit 2/3), and reports
`verdict: foundation-only`; `--final` exits 4 because the instrumentation below is missing.
Production `gitEnv()` still refuses every transport.

Design for the final same-commit measurement (not implemented here):

1. One exact implementation SHA, one complete dispatch-owned donor fixture (restored disk image
   or verified clone), same Git/Node/mount for both sides; 5 alternating full/light pairs, first
   (cold private store) and warm runs reported separately.
2. Run each side on a dedicated quota volume (APFS volume with quota, or a sized disk image) whose
   usable bytes are calibrated: a full checkout must hit ENOSPC under the cap while light
   succeeds; record the volume high-water mark, not polled `du`.
3. Phase observer outside the worker: Trace2 to an explicit file passed after env scrubbing, and
   an all-process file-write monitor (FSEvents/fs_usage on macOS, fanotify on Linux) with a
   known tiny-file canary that a full checkout writes and light must not.
4. Buckets, apparent (`st_size`) and allocated (`st_blocks × 512`) with `(dev,ino)` counted once:
   framework (including concurrent serve/authored copies), selected source, public assets,
   generated/build/ZIP, per-tree admin, private store admin, linked objects (shared, no new data),
   dependencies, caches, temp. First write through ready separately from install/build/export.
5. Fail on mismatched fixture/SHA, missing instrumentation, a surviving canary, or the framework
   peak ≥ 20,000,000 bytes. Inability to instrument is **unverified**, never zero.

## Evidence status

- Proven by `npm run test:light` (synthetic remote-less donors): first-byte selection, donor
  admin digest unchanged, write-free list and root validation, linked-worktree overlap refusal,
  uncatalogued slug refusal before reservation, branch and target reservation losers leave
  nothing, per-tree registration and journal-gap resume, retained (never deleted) generated data,
  late-write removal restore, clean-clone `--no-install`, documented bootstrap block, generation
  and build verify-or-quarantine, dev edit adoption and last-good retention, guarded export,
  dependency-store refusal, benchmark transport/SHA/bound behaviour, plus the earlier selection,
  dev/preview 404 matrix and ZIP equality.
- Not yet proven: adapters other than `three:ordinary`; final browser/video evidence for the final
  SHA; quota-volume peak and first-write gate; mutation run; power-loss ordering; selected-only
  dependency installation (install still uses the root dependency set with a private npm env).
