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
| Generations | `scripts/light/projection.mjs` | Content-addressed serve/authored/asset copies from one input snapshot; no shared pointer file, each command uses the G it planned; previous generations kept. |
| Build | `scripts/light/vite.mjs` | Build only: `configFile:false`, `envFile:false`, `publicDir:false`, private cache, no source maps, load/resolve guards; verifies WebP, URL assets (NOTICE) by digest and hashed name, both stylesheets, ZIP. No Vite dev server or optimizer. |
| Serving | `scripts/light/static.mjs` | One verified build sealed in memory; loopback listener, 503 until a nonce self-check passes, exact GET/HEAD routes, readiness tuple. Dev and preview share it. |
| Export | `scripts/light/export.mjs` | Unchanged `createSourceArchive` over the generation's authored inputs. |
| Browser | `src/light/*` | Entry reading `data-light-id`, local `/source/<id>.zip` provider, typed contract. |
| Tests | `tests/light/*` | Synthetic remote-less donors; git lifecycle, selection, delivery. |

## Lifecycle phases

`reserved → registered → materialized → scaffolded → ready → retiring → retired` (and
`retired → restoring → ready`). Before the first write, the root and its private layout, every
donor-owned path (main checkout, common dir, every registered worktree parsed from NUL-terminated
records, and its per-tree admin dir), the canonical target (custom or the planned default), the
branch (case-folded against existing refs) and the pinned selection are validated read-only;
`list` never writes. The same read-only preflight also checks donor support (configuration
readable, no partial/promisor/alternates, SHA-1), the root's device against the donor objects,
ref-hierarchy conflicts of the branch (`a` vs `a/b`), and an explicit `--deps` root against the
pinned lockfile read from the donor's objects — all before the namespace exists. A cold root is
assembled with its marker in a pending sibling; publication claims the name with an exclusive
`mkdir` (fails on anything present, even an empty directory) and renames the assembled root over
that just-claimed empty directory; a creator that loses the claim validates and adopts the
winner's marked root and never adopts or replaces an unmarked directory. Each
operation gets its UUID before any reservation, then takes the slug lease (whose owner record
carries the full request as *intent*) and, in a fixed order,
case-folded canonical **target** and **branch** leases bound to that UUID. The `reserved` record is
journaled before the store snapshot. Each phase is written
atomically and fsynced before the next side effect. Crash points are injected only by the test
harness (`tests/light/harness.mjs`); production reads no test switch from the environment.
`--resume <operationId>` continues only an identical request (fingerprint of the full normalized
options, including install choice and dependency root, plus recorded base/branch/target),
re-checks the exact per-tree registration (recorded gitdir, back-pointer, private store, branch
tip) and the selected index OIDs and pristine tree (for `new` after scaffolding: exactly the two
scaffold outputs, compared with the digests recorded when the scaffold ran), validates an absent
`reserved` target again before creating it, adopts a registration that landed without its
journal record only if it is exactly the pointer-only tree on the branch at the base, and
otherwise refuses without changing anything. `ready` is journaled only after the same checks;
resuming a `ready` record verifies its identity (registration, selected index OIDs) and accepts
later author edits. An operation interrupted before its first record is listed from its slug
lease intent and resumed with the same `--resume` command.

**Leases (append-only claim logs and checked recovery, e9273 S3).** Each resource `<name>` is a
log directory `locks/<name>.log` of slots `00000000.json`, `00000001.json`, … A record is written
complete and fsynced to a private temp file, published with an exclusive `link(2)` to the next
number (of two publishers computing the same successor of the same predecessor exactly one wins;
the other re-reads and never applies its stale decision), then the directory is fsynced. A
published slot is never overwritten, renamed or unlinked. Each record carries `v`, `seq`, `key`,
the root's namespace UUID, `prev` (SHA-256 of the predecessor's bytes or `genesis`) and `sum`
(SHA-256 of its own body). Kinds: `claim` (fresh token, operation UUID, PID, boot id, uid, start,
and for slug claims the request intent) only after genesis or a finish; `child-start`/`child-end`
only by the holder's token around every mutating child (`git worktree add`, `git config
--worktree`, `git read-tree`, `git worktree move`, `npm ci`, the pinned scaffold) with label,
write region and a PID file the child writes itself (`/bin/sh` `printf $$` before `exec`); and
`finish` naming the latest claim's seq, token and slot digest, `by: release` (holder; outcome
`done` or `refused`) or `by: recover`. A gap, checksum/chain/key/namespace mismatch, foreign entry
or impossible transition makes the log invalid: claim and recovery are refused unchanged and `list`
reports it. A failure before the link leaves no slot (the temp file is removed); once the slot may
be visible, any failure (link outcome unknown with our bytes present, directory fsync error) is
`claim-uncertain` and the record is treated as published, never as untaken. There is no automatic
takeover: an acquire that meets a held claim waits only while its owner is running, otherwise
refuses with the owner and, when proven gone, the exact `npm run light -- recover <name> --token
<token>`. Proven gone means the recorded boot id (macOS `kern.bootsessionuuid`, Linux
`/proc/sys/kernel/random/boot_id`, validated as a UUID) is a different boot, or the same boot and
`kill(pid, 0)` reports `ESRCH`; an existing PID (reused or not), `EPERM`, a missing/invalid boot id,
an unreadable current boot or a malformed record is never gone, and the hostname is not consulted
(same-host semantics: the slot lives on the clone's local volume). Recovery is a checked finish,
not an acquisition: the token must be the latest claim, its owner gone, every child without a
`child-end` gone by its own PID file (an absent PID file is refused unless its id is passed with
`--child-absent` after an operator check), the log unchanged at a re-read immediately before the
exclusive link; the finish records the proofs and the operation journal's phase and digest, and
is refused if the journal bytes changed meanwhile. An existing but unreadable child PID file or
slot is ambiguous, never absence. A create request's slug intent keeps its slug and branch
reserved from publication — while its claim is held (running or interrupted), after recovery, and
while its journal is pre-ready — until a claim of the same operation finishes `done` or the
journal shows that operation ready or later; `--resume` finds the intent in the log. Any other
operation on the same slug, or on a branch equal after case folding or a ref-hierarchy
ancestor/descendant of it, is refused with `intent-unresolved` before it publishes anything:
checking pending requests and publishing an intent happen under one short per-root `admit` claim.
A checkout of a tool-owned private store (a light tree, retired tree or legacy root) is never a
donor (`donor-private`, naming the owning clone); ordinary linked worktrees of the clone share its
slot. The preflight enumerates the donor's object directory exactly as the snapshot later links it
(known directories, regular loose/pack files with complete pack/index pairs, same owner and device)
and reads its effective configuration, so a known-unsupported donor leaves no root or journal. A
`registered` operation is one endpoint of index *and* working tree. Its per-tree admin must have
exactly the shape this operation's steps produce (HEAD on its branch, `commondir`, back-pointing
`gitdir`, `logs/HEAD`, `config.worktree` absent/empty or byte-exactly step 1/2 of the ordered sparse
settings, `info/sparse-checkout` with the literal patterns, the index, an `index.lock` and this
operation's private index); Git's `locked` marker, any other entry, non-regular leaf or a private
store `info/attributes` is refused unchanged. The `reserved` registration-gap adoption applies the
same proof (fresh step 0, no index) **before** its journal record. The first checkout is one
exclusive Git writer transaction: after the read-only proof the tool link(2)s a sealed record naming
the operation and claim token into `<admin>/index.lock` (create-if-absent, exactly Git's writer
lock; an existing lock is never adopted), re-proves the pointer-only initial endpoint while holding
it, writes the sparse settings, runs `read-tree -mu HEAD` into the private
`light-index-<operation>` (the child never opens the held lock), verifies it, publishes it by
link(2) to the absent canonical index (EEXIST never replaces an index), and only then removes its own
lock. An author's ordinary staging either completed before the lock (refused, kept) or is refused by
Git. After a crash, checked recovery of the claim (owner and bound children proven gone) lets the
resume remove its own stale lock when nothing was checked out, publish a verified private index, or
finish an interrupted publication; any other lock/index combination is refused unchanged. A
completed checkout advances to `materialized` by journal only after the tree verifies as exactly
the completed selection (admin shape at step 3, whole index = base OIDs/modes/stage 0 with exactly
`H` on selected and `S` on every other entry, on-disk entry flags parsed from the index file:
skip-worktree only on unselected, no intent-to-add/assume-valid/unknown extended flag, only
TREE/EOIE/IEOT extensions; stat data ignored), exact inventory, executable bits, and each file's
bytes equal to its supported *checkout representation*). Supported representations: no
conversion, and an explicit `text eol=crlf` / `eol=crlf` rule (each LF not preceded by CR becomes
CRLF), with attributes read from the verified index only: every Git child runs with
`core.attributesFile=/dev/null` (no XDG user attributes, for checkout and verification alike) and
the private store has no `info/attributes`. `text=auto`, the legacy `crlf` attribute, `ident`,
any `filter`, `working-tree-encoding` and autocrlf/`core.eol=crlf` defaults fail closed; no filter
or `git status` runs, and the index is never rewritten. Any dirty, partial or foreign state is
refused unchanged. Scope: cooperating Git writers that honour `index.lock`; a non-Git program
writing the index file directly is not excluded. Pending directories of
interrupted store/deps/gen holders stay in place, never adopted. Logs grow by two slots per
acquisition (no compaction in this slice).
In-workspace commands hold `gen-<slug>` for their whole run and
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
listed as paused and continued only by `remove <slug> --resume <operation>` (the exact id `list`
prints; a missing or other id is refused before any write); `restore <slug>` moves the retained
tree back, and an interrupted restore likewise continues only with `--resume <operation>`. Every restore pass holds the slug lease and the original path's canonical target
reservation, and before any mutation verifies the retained registration (gitdir, back-pointer,
branch, registered) and the destination (absent, real parent, no overlap); a pass that finds the
tree already moved verifies it in place and never moves it again; any other combination changes
nothing. The owned `gen/<slug>` tree is likewise moved to a journaled
retained path. A finished record is archived under `ops/history/` when the slug is reused; `list`
shows where its workspace is retained but does not offer a slug command for it.

## Generations and outputs

A generation is immutable and content-addressed: its token covers served, asset and authored
bytes, the descriptor, and the identity of the pinned base, selection, running tool, dependency
store (real path, selected closure versions, lock digest) and the base's `tsconfig.json` (the
compiler reads that pinned config, not the live file). A different store or tool is therefore a
different token, never a replacement at the same path; a corrupt token that may be live is
refused rather than quarantined underneath its server. Commands hold the token returned by their
own sync; there is no `current.json`, `serving.json` or reader lease (superseded by e9273: a
server holds its sealed bytes in memory, so moving a generation or build aside cannot change it).
Each generation is planned from one snapshot of its inputs (every file read once; descriptor,
served view and authored archive inputs derive from the same bytes), compared with the disk again
before materialization (retried, then refused). The archiver, its templates and package metadata
come from the pinned base's objects, not the editable tree. The generated tree `gen/<slug>` must be
a private directory carrying this operation's owner marker before anything is written; an unmarked
existing directory is refused, never marked. An existing generation or build output is reused only after every
file and the exact file set match (otherwise quarantined, never deleted, and rebuilt). Builds run
in private staging, record Rollup's emitted set plus the selected public assets and ZIP, verify
the staging tree equals that set, rename into place, then write separate evidence
(`<out>.evidence.json`: manifest and ZIP digests for the token). Reuse requires that evidence, the
manifest's id/route, and a ZIP equal to one regenerated from the generation's authored inputs.

**Manual-restart serving (e9273; supersedes the live dev transaction).** `light:dev` takes the
slug's serve claim (tried once), then the generation guard; plans G from the current author bytes,
typechecks, builds or reuses a verified build of G, reads each emitted response once and checks
those buffers against the manifest, then releases the guard. Preview does the same but only
accepts an existing verified build of the current G (otherwise "run light:build"). The listener
binds `127.0.0.1` directly (port 0 or one exact port, no retry), answers 503 until a self-check
with a startup-only nonce has fetched every route through the same handler (bytes, MIME, G/R
headers, readiness tuple, denials), then exposes the map and prints
`light: <role> <origin>/demo/<id>/ generation <G> run <R> zip <sha256>`. `GET /__light/ready`
returns `{id, role, generation, run, manifestSha256, zipSha256}`; the run id is fresh per start
and is not a credential. Exact GET/HEAD paths only (no query, percent-encoding, dot or empty
segments), Host `127.0.0.1:<port>` or `localhost:<port>` (else 421), `/demo/<id>` without slash is
404, upgrades and CONNECT are dropped, every response is `no-store`. INT, TERM and HUP close the
listener (all connections) before releasing the claim. Nothing reads the disk after sealing, so a
B′ sync/build/export while A runs cannot change A; after edits the author stops and restarts.
The watcher, candidate child, front proxy, switch/rollback/drain, HMR probes, optimizer,
`serving.json`, `current.json` and reader leases are removed.

**Placement (e9273 S2).** One private root per clone: `<OS-record account home>/.img2threejs-light-<inode
of the common dir>`, same volume as the clone. Schema-2 `namespace.json` binds the common-dir path,
device, inode, birth time (ns), owner uid, root path and a namespace UUID. A moved clone is refused
(no rebind); schema-1 roots are legacy and refused; another exact-name slot (`^\.img2threejs-light-[0-9]+$`)
recording this clone's path, or an unreadable one, blocks allocation. `--root`, `--path` and
`IMG2_LIGHT_ROOT` are refused even when equal; `trees/<slug>` is the only destination. The donor
preflight (promisor pack marker, shallow file, grafts, owner, object volume, base connectivity
against the donor itself) completes before the root is opened. Tests inject a disposable home
through `tests/light/harness.mjs` only. The benchmark's light side is a documented boundary (exit
4, nothing written) until its dedicated gate.

Export destinations are validated before any write and again at the write, against the donor's
and the private store's registrations as well as the root and workspace; a donor that is no
longer the recorded clone (device/inode) or whose ownership cannot be resolved is a refusal.
Browser and benchmark evidence directories are created exclusively (never an existing one, even
empty) outside the workspace, tool checkout, light root, donor and all registrations. Dependency stores are used only when `node_modules` is not aliased and the selected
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
