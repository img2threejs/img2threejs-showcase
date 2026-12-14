# Canon EOS M6 · Lens Studio

Open [Lens Studio](http://127.0.0.1:5173/#/demo/eos-m6-lens-studio) after starting the showcase with `npm run dev -- --host 127.0.0.1`. The gallery lists the study in **Archive → Objects** and **Find a Study**. The Canon mark returns to the gallery. See [credits and measurement sources](CREDITS.md) before sharing the artwork.

## How it fits into the showcase

- [exhibit.ts](exhibit.ts) supplies a single catalog entry to [the workbench](../pages/workbench.ts) and [the existing hash router](../main.ts). Browsing the gallery loads a rendered WebP thumbnail. The Three.js viewer, surface data and two finish maps load on demand when the visitor enters the study.
- [index.ts](index.ts) installs a disposable view under `#app`. [dom.ts](dom.ts) scopes the controls and CSS to a shadow root. Back, Forward, the brand link and a failed load all use the same teardown path. There is no separate document, remote model service or nested frame.
- The viewer has its own camera, inspector and interaction model like the other dedicated experiences. The generic model factory, asset export and factory-only `demos.json` keep their existing scope.

## Handling the camera

Drag to orbit and pinch or scroll to zoom. Use two fingers or Shift-drag to pan. Double-click, press Home or use **Fit view** to recenter. Use the sliders button for **All parts**, including a removed finder, a covered sensor and the current lens hood. Select a part for its controls and a second, independently zoomable view. **Compare** and the simulated viewfinder return to the previous stage when closed.

Mount a lens and tilt the rear screen to wake the simulated settings display. Its focal length, focus distance, aperture, mode and exposure compensation follow the controls. ISO, shutter speed and the battery icon are illustrative.

Tab through controls. The canvas accepts the arrow keys for orbit and + or − for zoom. I opens the list, M toggles markers, T plays or stops the 24-second tour, O toggles orbit, F toggles fullscreen and R resets. Escape closes the current view or interrupts playback. The camera is fully visible on entry. In Studio tools, Dissolve fades the whole product evenly. Choose Restore or close the panel to show it again. The scene honors reduced motion, including a change while a transition is running.

## Editing the study

| File | Owns |
| --- | --- |
| [parts.ts](parts.ts), [catalogue.ts](catalogue.ts) | Physical dimensions, joints, numeric surface keys, labels and part-specific viewing angles |
| [machining.ts](machining.ts) | Procedural grip receiver, mount hardware, sensor, dials, lettering, hoods, turned sections and 22mm lens |
| [archive.ts](archive.ts), [surfaces.ts](surfaces.ts) | Measured exterior and optic surfaces, palette, abortable local loading, indexing and picking trees |
| [rig.ts](rig.ts), [motion.ts](motion.ts) | Shared flange, mechanical pivots, accessory state, swaps and cancellable animation |
| [stage.ts](stage.ts), [composition.ts](composition.ts) | Screen fit, portrait roll, markers, shadows, thumbnails and magnifier |
| [light.ts](light.ts), [display.ts](display.ts), [shaders](shaders/) | Material response, glass, simulated shooting settings on the raised LCD, depth prepass and material shading |
| [studio.ts](studio.ts), [controls.ts](controls.ts), [interface.ts](interface.ts) | Input priority, inspector, panel layout and accessibility |
| [extras.ts](extras.ts), [viewfinder.ts](viewfinder.ts) | Two-lens comparison and simulated focus and aperture |

All scene distances are in millimetres. The EF-M flange is at Z = 0. Lens motion follows the positive Z axis away from the sensor. The 180mm barrel is 186.6 mm long. Its EF–EOS M adapter adds 26 mm. The 15–45mm zoom is shown extended. Modelled travel and hidden features are estimates. The assembly combines hand-tuned measurements and procedural geometry. Its silhouette checks use the same reference views that informed the model.

### Edit an individual measured surface

Use the [offline editor](../../pipelines/eos-m6-lens-studio/edit.ts) from the repository root. Choose a new directory outside the source tree. The example performs a round trip before any editing. Keep key 0 and finish 2 together on the rolled grip. The other finishes in that key form the adjacent shell.

```sh
id=eos-m6-lens-studio
work=$(mktemp -d)
node --import tsx pipelines/$id/edit.ts unpack "$work/pieces"
node --import tsx pipelines/$id/edit.ts pack "$work/pieces" "$work/roundtrip.bin"
cmp "src/$id/assets/surfaces.bin" "$work/roundtrip.bin"
```

`index.json` lists the palette and each named piece with its joint key and finish. Each piece file contains XYZ positions in millimetres, unit normals, optional UV pairs, zero-based triangle indices and one occlusion byte per vertex. The palette stores red, green and blue in 0–255 followed by roughness and metalness in 0–1. Keep the piece keys for their mapping in `editorial()`. A piece can have up to 65,535 vertices. To change a machined detail or pivot, edit the TypeScript directly.

Pack edited pieces to a **new** path, inspect the changes, then replace `src/eos-m6-lens-studio/assets/surfaces.bin` in your working branch and rerun the tests. The tool refuses to overwrite files. Both the viewer and editor read the same delta-coded data. The editor uses double precision for unchanged bounds. Compression can differ across zlib implementations. Compare the decompressed buffers if the compressed files differ across machines.

## Checks from the repository root

```sh
id=eos-m6-lens-studio
node --import tsx --test tests/$id/*.test.ts
npm run build
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
```

Run the following from a second shell. The browser checks use a local Chrome installation and optional Playwright Core, installed outside the repo. Set `CHROME` to select another Chromium executable. The production check exercises gallery entry, navigation and teardown, touch, the inspector, accessories, swapping, tour interruption, aborted transfers and retry at 1440 × 900, 1280 × 800 and 390 × 844. The geometry check needs the development server on port 5173 to import the source modules in a fresh browser context.

```sh
id=eos-m6-lens-studio
qa=$(mktemp -d)
npm install --prefix "$qa" --no-audit --no-fund playwright-core@1.57.0
export NODE_PATH="$qa/node_modules"
node tests/$id/browser.cjs http://127.0.0.1:4173/
node tests/$id/geometry.cjs http://127.0.0.1:5173/
```

To check WebKit with the same scripts, run `"$qa/node_modules/.bin/playwright-core" install webkit` and set `ENGINE=webkit`. On older branches without tsx, install `tsx@4.23.15` under the same temporary prefix and replace `--import tsx` with `--import "$qa/node_modules/tsx/dist/loader.mjs"`.

[The numerical fixtures](../../tests/eos-m6-lens-studio/projections.json) record source URLs and hashes, camera poses, silhouette masks and earlier fit scores. The frontal outline comes from the silver Canon Store body. The two angled CameraLabs views include the 22mm lens and omit the EVF. The test renders the assembly without the controls or ground at twice the reference resolution, compares silhouette intersection over union and checks the actual transformed lens vertices. These measurements cover outline and scale only. They cannot establish finish fidelity or predict unseen geometry.
