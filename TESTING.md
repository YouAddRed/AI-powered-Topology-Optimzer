# Rebuild and verify Forma 3D

Run these commands in the project folder. Opening the finished HTML requires no build.

## Rebuild

Use a current Node.js runtime. No npm packages are required.

```text
node build.cjs
```

The build embeds all source files and the saved example in Forma3D.html and public/index.html. The supplied cantilever uses the stiffness-per-volume goal. To regenerate the saved example, its STL and the JSON report, run `node tests/sample.cjs` before rebuilding. Check the triangle count in the orbit benchmark if the geometry changes.

## Run numerical checks

```text
node tests/check.cjs
node tests/check.cjs refine
node tests/check.cjs presets
node tests/check.cjs fine
```

The default suite checks a stretched bar against its analytical solution, load scaling, an off-axis compliance derivative, five reconstructed volumes, STL round trips, simultaneous forces, cancellation and a separate side case. It also compares the automatic choice with the recorded scores, exercises a movement limit that can be met and one that cannot, verifies fixed volume, and checks the contact-dependent lower bound, smoothing radius and surface replay. The refinement suite checks the accepted volume and compliance against the original winner, verifies that the signed work of the individual forces sums to the combined compliance, and reproduces the final surface from the saved field. The preset checks also test a deliberately disconnected coarse import. The fine case runs a 64 × 16 × 20 bridge grid.

## Check the app and the example files

On Windows with Python 3.10 or later and Chrome installed, run the browser test. Set the CHROME environment variable if Chrome is outside its default installation folder.

```text
python tests/ui.py
python tests/placement.py
python tests/replay.py
```

The UI test opens a temporary profile, checks the example download against the supplied binary, imports it, cancels a run, solves a bridge, and confirms that an edit invalidates export. It checks the chosen row in the report, the narrow layout, the manual volume range, and export behavior when a movement limit succeeds or fails. The placement test drags force handles, adds and removes a second force, changes its X component, solves, and checks both the exported STL and JSON report. It also checks for accidental placements during rotation, tests overlap and undo, solves with two picked supports, then repeats placement on a narrow screen and an imported STL. Screenshots go under FormaTests in the system temporary directory.

The input checks reject open and duplicate triangles, test supports on half-cell boundaries and prevent force patches from crossing slots. They distinguish roundoff from a small real force. The field tests cover tension, shear, uniform expansion, rigid rotation, a separate load case, voids, strain energy and a failed leading curve.

The replay test checks distinct intermediate shapes, pause, scrubbing, skip, full playback and the three shared color scales. It stops a run after several iterations, then solves a real imported STL, checks that playback begins on its source triangles and ends on its selected mesh, edits the load, and repeats a run with reduced motion.

The energy checks compare the original field against a separate full-solid solve. The browser test checks both canvases for heatmap colors, switches back to solid shading, checks the divider position and opens the `#energy-compare` example. The placement test exports a two-force study while both heatmaps are visible.

To compare drag responsiveness, use the same saved example for both builds, save the earlier build as `before.html`, and run the following command.

```text
python tests/orbit.py before.html Forma3D.html --output orbit.json
```

The test alternates five runs per build using the 116,808-triangle example in headless Chrome at 1440 × 920 with GPU acceleration disabled. Each run warms up four frames, measures 20 pointer moves through the next animation frame, and checks for visible motion. The report gives the median and range of the five run medians. Use `--profile` separately to sample the first build. The test excludes solver time.

Run Blender in background mode to import the actual example files and check the triangles, edge orientation, vertex manifoldness, signed volumes, and nonadjacent triangle intersections.

```text
blender -b --factory-startup --python-exit-code 1 --python tests/mesh.py
```

The Cloudflare build uses the same HTML as the local app. Compare the two files after building.

```text
git diff --no-index -- Forma3D.html public/index.html
```
