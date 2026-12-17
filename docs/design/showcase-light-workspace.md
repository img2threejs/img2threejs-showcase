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

`reserved → registered → materialized → scaffolded → ready → retiring → retired` (and
`retired → restoring → ready`). Before the first write, the root and its private layout, every
donor-owned path (main checkout, common dir, every registered worktree parsed from NUL-terminated
records, and its per-tree admin dir), the canonical target (custom or the planned default), the
branch (case-folded against existing refs) and the pinned selection are validated read-only;
`list` never writes. A cold root is assembled with its marker in a pending sibling and published
by one atomic rename; a creator that loses that rename validates and adopts the winner. Each
operation gets its UUID before any reservation, then takes the slug lease and, in a fixed order,
case-folded canonical **target** and **branch** leases bound to that UUID. Each phase is written
atomically and fsynced before the next side effect. Crash points are injected only by the test
harness (`tests/light/harness.mjs`); production reads no test switch from the environment.
`--resume <operationId>` continues only an identical request (fingerprint of the full normalized
options, including install choice and dependency root, plus recorded base/branch/target),
re-checks the exact per-tree registration (recorded gitdir, back-pointer, private store, branch
tip) and the selected index OIDs and pristine tree, adopts a registration that landed without its
journal record only if it is exactly the pointer-only tree on the branch at the base, and
otherwise refuses without changing anything. `ready` is journaled only after the same checks.

**Leases.** A lease directory is assembled with its owner record (random token, operation UUID,
PID, OS process start time, host) and published by an atomic rename; release checks the token.
A lease is recovered only for an explicit resume (or retirement/restore) of the *same* operation
and only when its owner is proven gone: no process has the PID, or the process holding it has a
different start time. Anything else (live owner, different operation, unobservable process) is
refused with nothing changed. In-workspace commands hold `gen-<slug>` for their whole run and
re-read the operation (same UUID, target, `ready`, exact registration) under it; `install` does
the same under the slug lease, so a delayed install cannot resurrect a retired operation. Leases
are per slug; unrelated demos never wait on each other.

**Retirement retains; it never deletes.** `remove` takes the slug, gen and serve leases,
re-reads the record, runs the read-only refusal checks (NUL-safe staged/unstaged/untracked/ignored
status and the exact filesystem tree), then journals `retiring` with the unique destination
`<root>/retired/<slug>-tree-<operation>`, branch, tip and recovery command *before* any move.
`git worktree move` keeps every byte (including writes through handles opened before the move),
the per-tree admin dir and the branch. `retired` is journaled only after the retained
registration verifies at the destination (same gitdir, back-pointer, branch, original path
absent); absence of the original path alone is never completion. An interrupted retirement is
listed as paused and resumed by running `remove` again; `restore <slug>` moves the retained tree
back after the same verification. The owned `gen/<slug>` tree is likewise moved to a journaled
retained path. A finished record is archived under `ops/history/` when the slug is reused.

## Generations and outputs

A generation is immutable and content-addressed: its token covers served, asset and authored
bytes, the descriptor, and the identity of the pinned base, selection, running tool, dependency
store (real path, selected closure versions, lock digest) and the base's `tsconfig.json` (the
compiler reads that pinned config, not the live file). A different store or tool is therefore a
different token, never a replacement at the same path; a corrupt token that may be live is
refused rather than quarantined underneath its server. Commands hold the token returned by their
own sync and publish `current.json` only after their own gates pass (sync; typecheck + build;
export; preview listening). An existing generation or build output is reused only after every
file and the exact file set match (otherwise quarantined, never deleted, and rebuilt). Builds run
in private staging, record Rollup's emitted set plus the selected public assets and ZIP, verify
the staging tree equals that set, rename into place, then write separate evidence
(`<out>.evidence.json`: manifest and ZIP digests for the token). Reuse requires that evidence, the
manifest's id/route, and a ZIP equal to one regenerated from the generation's authored inputs.

**Dev serving transaction.** One stable public loopback listener forwards HTTP and WebSocket
upgrades to the live backend. For each change a candidate generation is materialized under the
gen lease, then gated: pinned-config typecheck, a fresh Vite backend on its own loopback port
with the verified optimizer graph prewarmed, the exact route, every selected module compiled
through the candidate's transform pipeline, and the generation's ZIP. Only then is the listener
switched, `current.json` published and the old backend closed; the watch set is refreshed from the
adopted descriptor. Any failure closes the candidate; the old backend, pointer and ZIP stay live.
Export destinations are validated before any write, against the donor's and the private store's
registrations as well as the root and workspace; unresolvable donor ownership is a refusal. Dependency stores are used only when `node_modules` is not aliased and the selected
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
