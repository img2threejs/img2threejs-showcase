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

`reserved → registered → materialized → scaffolded → ready → removed`. Each phase is written
atomically and fsynced before the next side effect. `IMG2_LIGHT_STOP_AFTER=<phase>` simulates a
crash for tests. `--resume <operationId>` continues only an identical request (argument
fingerprint), takes over a slug lock only when its recorded owner process is gone on this host,
and refuses when the target contains anything but the expected entries.

## Evidence status

- Proven by `npm run test:light`: first-byte selection, donor admin digest unchanged, prior
  worktree + private file preserved, hardlinked objects, no remotes/alternates, refusal matrix,
  four crash points + resume, same/distinct slug races, removal refusals (untracked, staged,
  ignored), selected build/dev/preview 404 matrix, ZIP byte-equality with the full gallery archive,
  dirty sync and fail-closed deletion.
- Not yet proven: adapters other than `three:ordinary`; browser render/video evidence for the
  final SHA; mounted-volume peak/quota benchmark; mutation run; power-loss ordering.
