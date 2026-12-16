# Mosaic Cloud Tree

A procedural reconstruction of a cloud-pruned street tree and its tiled planter. Nick’s one photograph is the only visual reference. The catalog shows an AI-isolated cutout of that photograph; no street background, original photo or camera recording is embedded in the factory. The back, root system below the soil and actual material properties are not recoverable from one view.

## Edit the model

- The factory exposes `DESIGN` for the faceted vessel profile, trunk and asymmetric foliage pads.
- Folded leaf geometry, small twig sprays and seeded variants give each pad a distinct silhouette without imported meshes.
- The fissured bark, mosaic colors and grout are procedural. The reference is not projected onto the geometry.
- In the gallery, use **Motion → Garden breeze** to play a loop. The connected branch and twig pivots carry the leaves; the planter stays still. **Stop and Return to Idle** returns to the inspection pose. The model includes a glTF-compatible quaternion animation clip.

The cutout passed intake and was studied with the pinned img2threejs 2.5.0 procedural guidance (release tag `v2.5`, commit `79a683f`). The editable factory is authored in Three.js, rather than emitted by a full Forge build or scanned from video. No metered model provider was used.
