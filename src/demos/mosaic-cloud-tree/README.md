# Mosaic Cloud Tree

An editable miniature of a cloud-pruned street tree and the ceramic planter beneath it. Nick's single photograph guided the silhouette, foliage layers, taper, plinth, and medallions. This is a procedural interpretation, not a photogrammetric scan. Rear branches and hidden surfaces are inferred.

- `DESIGN.vessel` is the height/radius profile of the six-sided planter, rim and pedestal.
- `DESIGN.trunk` gives each control point an XYZ position and radius.
- `DESIGN.pads` gives each foliage cluster a center and its three radii.
- Seeded leaf and soil instances keep the result reproducible. The ceramic pattern is synthesized in code; no photo pixels or imported models are used by the factory.

Built with the img2threejs 2.5.0 single-photo procedural guidance (release tag `v2.5`, commit `79a683f`). Intake, local design search, and pre-assessment ran on the pinned installation; the Three.js factory was authored and verified separately, not emitted by a complete Forge build run. No metered provider was used. The catalog shows a privacy-matted copy of the reference. The original photo and screen recording are not included.
