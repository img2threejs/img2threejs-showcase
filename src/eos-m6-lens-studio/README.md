# Canon EOS M6 · Lens Studio

Open [Lens Studio](http://127.0.0.1:5173/#/demo/eos-m6-lens-studio) after starting the showcase with `npm run dev -- --host 127.0.0.1`. The gallery lists the study in **Archive → Objects** and **Find a Study**. The Canon mark returns to the gallery. See [credits and measurement sources](CREDITS.md) before sharing the artwork.

## How it fits into the showcase

- [exhibit.ts](exhibit.ts) supplies a single catalog entry to [the workbench](../pages/workbench.ts) and [the existing hash router](../main.ts). Browsing the gallery loads a rendered WebP thumbnail. The Three.js viewer, surface data and two finish maps load on demand when the visitor enters the study.
- [index.ts](index.ts) installs a disposable view under `#app`. [dom.ts](dom.ts) scopes the controls and CSS to a shadow root. Back, Forward, the brand link and a failed load all use the same teardown path. There is no separate document, remote model service or nested frame.
- The viewer has its own camera, inspector and interaction model like the other dedicated experiences. The generic model factory, asset export and factory-only `demos.json` keep their existing scope.

## Handling the camera

Drag to orbit and pinch or scroll to zoom. Use two fingers or Shift-drag to pan. Double-click, press Home or use **Fit view** to recenter. Use the sliders button for **All parts**, including a removed finder, a covered sensor and the current lens hood. Select a part for its controls and a second, independently zoomable view. **Compare** and the simulated viewfinder return to the previous stage when closed.

Use **All parts → Battery & card** to see the underside. Drag the lock toward OPEN on the camera or in the magnifier. The slider and **Open hatch** offer the same action by keyboard. Eject the LP-E17 pack or the SD card. Closing a loaded hatch returns both items before the hinge swings shut. **Mic & USB** and **HDMI & remote** operate the separate terminal doors. Press a visible physical control or use its inspector. Try the flash, power lever, rear buttons, dials, tilting display and finder. Use **Mount lens** for the whole optical train. The 180mm adapter also has a separate EF catch.

Fully mount a lens and switch the camera on with its hatch closed. For the 180mm, seat the lens on the adapter too. Choose **Viewfinder** in Studio tools, adjust manual focus and aperture, then press the shutter. **Last photo** shows the frozen exposure, with zoom and an optional **Save JPEG**. The LCD can also show the result. The 3:2 preview at 1× shows the full 1440 × 960 capture. Magnifying it for inspection leaves the saved crop unchanged. Each simulation is drawn locally from five depth layers. The scene never requests camera access. No file is written until the visitor chooses to save. Reloading clears the last frame. Shutter speed, ISO and the battery icon are illustrative.

### Assemble, disassemble and replay

- **Play tour** runs for 83 seconds. It begins with the selected equipment laid out on a table. After the board, chassis and optics come together, it shows mounting and release, access doors, flash, switches and controls, a simulated exposure and close-ups. Pause and scrub or select a chapter. Stop to return to the previous lens and accessories. Completing the sequence leaves the selected lens mounted. The 24-second **Quick tour** in Studio tools restores your camera settings, covers and original lens at the end. Stop early to keep the current angle and lens. The lens settles into the nearest mount position.
- **Assembly table** opens a separate practice view for the selected lens. Use **All loose**, **Assembled**, forward or reverse playback, the timeline or individual steps. Select a visible piece, or open **Find a component** to search by name. Try “Base screw 6”, “Logic board” or “Iris leaf”. Rotate and magnify the isolated piece. Use **Install** or **Remove** to move it, and **View socket** to inspect a screw seat. Removing a carrier unwinds its fasteners. Installing an individual screw seats its support first. Close the table to resume handling the showroom model.
- For a shortcut to the underside, choose **All parts → Base & fasteners → Inspect base screws**. The enlarged seat and the working plate use the same geometry. Scrub through 20–22 seconds of the full tour for the last turns.
- The table includes the hood and finder. It contains 433 pieces with the 22mm, 459 with the 15–45mm and 505 with the 180mm and adapter. The film follows the selected accessories. A piece is one independently movable modelled part. Its plating, printing and individual machined features stay attached. The totals describe this study. Internal electronics, optical spacing, sealing, pivots and disassembly order are illustrative. See [reference notes](CREDITS.md) for the distinction between observed and inferred details.

Tab through controls. The canvas accepts the arrow keys for orbit and + or − for zoom. I opens the list, B opens the table, M toggles markers, T plays or stops the full tour, O toggles orbit, F toggles fullscreen and R resets. Space toggles lens mounting on the stage or playback on the table. Enter on the table canvas opens its directory. Escape closes the current view or interrupts playback. The camera is fully visible on entry. In Studio tools, Dissolve fades the whole product evenly. Choose Restore or close the panel to show it again. The scene honors reduced motion, including a change while a transition is running.

## Editing the study

| File | Owns |
| --- | --- |
| [parts.ts](parts.ts), [catalogue.ts](catalogue.ts) | Physical dimensions, joints, numeric surface keys, labels and part-specific viewing angles |
| [machining.ts](machining.ts) | Procedural grip receiver, mount hardware, sensor, dials, lettering, hoods, turned sections and 22mm lens |
| [archive.ts](archive.ts), [surfaces.ts](surfaces.ts) | Measured exterior and optic surfaces, palette, abortable local loading, indexing and picking trees |
| [inventory.ts](inventory.ts), [fasteners.ts](fasteners.ts), [cutouts.ts](cutouts.ts) | Stable article names, screw axes, threaded heads, recesses and receiver openings |
| [flash-profile.ts](flash-profile.ts), [popup.ts](popup.ts), [accessory-shoe.ts](accessory-shoe.ts), [deck.ts](deck.ts) | Shared lid and pocket contour, folding links, finder rails, microphones and surface prints |
| [sole.ts](sole.ts), [mechanisms.ts](mechanisms.ts), [electronics.ts](electronics.ts), [optical-stack.ts](optical-stack.ts) | Battery bay, ports, controls, boards, contacts, optical elements and iris blades |
| [assembly-plan.ts](assembly-plan.ts), [bench-layout.ts](bench-layout.ts), [workbench.ts](workbench.ts), [work-surface.ts](work-surface.ts) | Assembly order, tray packing, trajectories, shared vertex buffers, shadows and part picking |
| [story.ts](story.ts), [timeline.ts](timeline.ts), [assembly.css](assembly.css) | Tour shots, chapter navigation, playback, isolated parts and manual assembly controls |
| [rig.ts](rig.ts), [motion.ts](motion.ts) | Shared flange, mechanical pivots, accessory state, swaps and cancellable animation |
| [stage.ts](stage.ts), [composition.ts](composition.ts) | Screen fit, portrait roll, markers, shadows, thumbnails and magnifier |
| [light.ts](light.ts), [display.ts](display.ts), [shaders](shaders/) | Material response, glass, simulated shooting settings on the raised LCD, depth prepass and material shading |
| [studio.ts](studio.ts), [controls.ts](controls.ts), [interface.ts](interface.ts) | Input priority, inspector, panel layout and accessibility |
| [extras.ts](extras.ts), [viewfinder.ts](viewfinder.ts) | Two-lens comparison, simulated focus and aperture, exposure and JPEG output |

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
node tests/$id/workshop.cjs http://127.0.0.1:4173/
node tests/$id/geometry.cjs http://127.0.0.1:5173/
node tests/$id/assembly.cjs http://127.0.0.1:5173/
```

The development-only assembly test measures 47 different screw and socket pairs across all configurations. It recovers both circles from the generated vertices, checks for a real recess along the axis, tests the final drive in five poses and compares every reassembled transform. It also checks the flush fit of the asymmetric flash lid, all three hinge axes at 61 positions, the height of the finder rails, table clearance, timing and element counts. The acceptance threshold of 0.001 mm applies to numerical agreement in the scene. It says nothing about the manufacturer's tolerances. The workshop test exercises the production UI without module imports or test hooks.

To check WebKit with the same scripts, run `"$qa/node_modules/.bin/playwright-core" install webkit` and set `ENGINE=webkit`. On older branches without tsx, install `tsx@4.23.15` under the same temporary prefix and replace `--import tsx` with `--import "$qa/node_modules/tsx/dist/loader.mjs"`.

[The numerical fixtures](../../tests/eos-m6-lens-studio/projections.json) record source URLs and hashes, camera poses, silhouette masks and earlier fit scores. The frontal outline comes from the silver Canon Store body. The two angled CameraLabs views include the 22mm lens and omit the EVF. The test renders the assembly without the controls or ground at twice the reference resolution, compares silhouette intersection over union and checks the actual transformed lens vertices. These measurements cover outline and scale only. They cannot establish finish fidelity or predict unseen geometry.

The geometry test also compares the printed body and finder names to the original vector contour from three directions. It projects a fixed-size grid onto each print and requires more than 93% intersection over union. The silver area around the letters is checked against the local brightness of the alloy to detect old shadows. This is a print registration test. The photo silhouette measurements above remain independent.
