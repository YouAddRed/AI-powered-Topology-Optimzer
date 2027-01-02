# Rebuild and verify Forma 3D

Run `node tests/check.cjs` and `node tests/check.cjs --wasm` for both solver paths. The suite covers independent load cases, coarse transfer and three projected shapes. Run `node tests/layers.cjs` and `node tests/inspect.cjs` for the support gradients and mesh probes. Run `node tests/twogrid.cjs` separately for the experimental preconditioner.

After `node build.cjs`, run `python tests/options.py` in the Windows Chrome environment described below. Then run `python tests/export.py` before `python tests/slicer.py` so Bambu Studio reads the new trimmed files.

Run these commands in the project folder. Opening the finished HTML requires no build.

## Rebuild

Use a current Node.js runtime. No npm packages are required.

```text
node build.cjs
```

The build embeds the solver, [Manifold](src/MANIFOLD.md), its license and the saved example in Forma3D.html and public/index.html. It also copies src/robots.txt to public/robots.txt. The supplied cantilever uses the stiffness-per-volume goal. To regenerate the saved example, its STL and the JSON report, run `node tests/sample.cjs` before rebuilding. Run `node tests/inspection.cjs` to compare the new STL bytes to the reconstructed result and check the ranking, volume and residuals.

### Rebuild the optional solver kernel

The regular build embeds [block.wasm](src/block.wasm) and works offline. To rebuild that file after editing [block.c](src/block.c), use Zig 0.13.0. The second argument is optional when `zig` is on your path.

```text
node build-block.cjs path/to/zig
node tests/block.cjs
node build.cjs
```

Independent solvers have separate workspaces. A mirror search reuses the full solver’s matrix and WebAssembly buffers. Every switch must reassemble the matrix and restore the right row and column indices. Each grid keeps its previous displacements for the next solve. The symmetry test alternates full, compact and mirrored solves. The worker clears the product buffer before calling the kernel and masks constrained directions afterward. Keep the arithmetic order in sync with `BlockSolver.multiply` in [solid.js](src/solid.js). Changing how the terms are grouped can change later iterations. The kernel test compares solution bytes, residuals, step counts and progress with JavaScript. It also exercises changing layouts, two solvers in one worker and the fallback when WebAssembly is unavailable.

See the [browser comparison](tests/SOLVER-SPEED.md) for the paired benchmark, test inputs and limits.

## Fine-grid release

Rebuild before measuring. Run `node tests/multigrid.cjs`, `node tests/spans.cjs` and `node tests/surface-memory.cjs`. The memory comparison reads 6ca172f from Git and launches fresh Node processes. It includes surface generation and validation.

For paired timings, run `node tests/solver-grid.cjs 48 3` and `node tests/solver-grid.cjs 64 5` without other tests running. For capacity, run `node tests/solver-grid.cjs 128 1 slender multigrid` and `node tests/solver-grid.cjs 80 1 cube multigrid`. The cube can take gigabytes of RAM.

Run `python tests/fine-grid.py` for the browser checks. Add `--solve` to solve and export the full 80³ cube, reopen the large STL and verify the study coordinates. Use `python tests/fine-grid.py --size 84 --solve` to test the 592,704-cell limit. Both runs print the temporary output folder.

### Measuring memory

Build first. Save the baseline HTML from `a515c95` outside the working directory. Run each command in a fresh process, once with that file and once with the new build. For a browser comparison, repeat five times per version, alternate versions and keep other heavy tasks idle.

```sh
node tests/solver-memory.cjs Forma3D.html 80
node tests/solver-memory.cjs Forma3D.html 48 offset
node tests/solver-memory.cjs Forma3D.html 48 loads
node tests/solver-memory.cjs Forma3D.html 48 search
node tests/solver-memory.cjs Forma3D.html 48 bracket
node tests/solver-memory.cjs Forma3D.html 48 braced
python tests/browser-memory.py --html Forma3D.html --size 80
```

Compare the Node `result` objects, including the digest of geometry, fill, density, history, solved fields and replay frames. Node reports peak resident memory so far at each stage. The browser test uses Windows with Chrome and Python 3.10+. Compare the STL hash and solved values on every run. Report the median and range of the peak summed private commit for the isolated Chrome process tree. Sampling can miss short spikes. Keep the browser and Node measurements separate.

Run `python tests/browser-memory.py --size 84` on the new build alone. This measures one high-memory example. It cannot predict how much memory another part, machine or browser will need.

### Check recovery and disconnected shells

Run `python tests/split.py` and `python tests/study-recovery.py` after building. The split test uses Braced.stl at 48 cells, ten iterations, cubic B-spline, a 200 N load and a separate 70 N side case. It checks the split at 40%, the 60% trial, acceptance and undo. The recovery test checks a 524,288-triangle import, cancellation, a failed solve, reload, saved contact coordinates, map recovery, storage failure and deletion.

### Repeat the capacity checks

For five diagnostic runs, give each `python tests/browser-memory.py --size 80 --trace run1.json` a different output path. The instrumented worker records the start and end of assembly, solving, surface generation, validation, print checks and field recovery. Use the raw timestamps to match the worker events to browser memory samples. Short steps can fall between samples.

For a performance comparison, run five pairs **without** `--trace`. Use `--html previous.html` with the released HTML at `3080193` for the baseline and the rebuilt HTML for the candidate. Reverse the order after each pair. See [the new results](tests/WORKSPACE-RESULTS.json) and the [earlier multigrid comparison](tests/MEMORY-RESULTS.json).

For capacity, use `python tests/browser-memory.py --size 84 --reopen --trace cube.json`. Use fresh trace paths and repeat with `--side`, `--auto`, both options, then `--part bracket` alone. The side load is 25% of the main force. The test reopens the study, solves, scrubs the replay and checks the binary STL download. Use `--size 88` or `--size 96` for offline cube and bracket comparisons. Both change the grid limit only in a temporary HTML copy.

Run `node tests/stock-grid.cjs` to compare the original bracket and bore at 84, 88, 96 and 128 cells. The left end is fixed. A 200 N downward load acts over the same 12 mm square on the opposite face. Compare movement with the 128-cell solution. The bracket check measures end thickness and the bore check measures the minimum centerline opening through the part.

## Curved walls and wall recovery

After rebuilding, run these checks from the repository root.

```sh
python tests/mating.py --curved
python tests/print-fit.py --replay --kit coupons.zip
python tests/wall-trial.py
python tests/progress-maps.py
node tests/check.cjs walls printing
node tests/spans.cjs
node tests/detail.cjs --extended
node tests/stress-grid.cjs
```

The [fit measurements](tests/PRINT-FIT.md) compare both formats. Add `--slice` to the curved mating test for a local Bambu Studio check. The wall trial requires 6 mm throughout two changes in material allowance, acceptance and undo. The UI test covers shared units, active masks, time estimates, restarts and cancellation at widths between 320 and 1440 px. [Local stress measurements](tests/DETAIL-RESULTS.md) compare the two fixed-budget experiments and the high-detail and bending checks with the standard check and a uniform reference.

Run `node tests/mating-features.cjs` for detection of cylindrical and conical faces, flat pads, ambiguous fillets and dense input. Run `python tests/gridcheck.py` to check all four grid results, both peak markers, a stress crossing the entered yield strength, the mobile view, saved reports and cache invalidation. Run `python tests/confidence.py` for missing inputs, grid deltas and saved design exports, including a canceled preview and a blocked save. Run `python tests/mating.py --countersink` to export a countersunk washer through the preview and compare 361 bore and seat measurements. Add `--slice` for the local Bambu Studio check.

## Mating faces, loads and material directions

Run `node tests/check.cjs --wasm transverse surface-loads weight mirror filter` and repeat without `--wasm`. Run `node tests/clip.cjs` to check backing, overlap, holes and the source boundary.

After building, run `python tests/mating.py` to pick all four walls of the example opening, save and restore the selections and check matching STL and 3MF exports. Repeat with `python tests/mating.py --combined` to apply all three extra loads, directional stiffness and a mirror plane to the same part. Run `python tests/engineering.py` for pressure, torque, self-weight, material inputs, cancellation, print-axis comparisons, symmetry and study reload.

## Run numerical checks

```text
node tests/check.cjs
node tests/check.cjs --wasm
node tests/block.cjs
node tests/check.cjs refine
node tests/check.cjs presets
node tests/check.cjs fine
node tests/check.cjs build walls printing
node tests/check.cjs reactions ribs voids clearance guides
node tests/inspection.cjs
```

The default suite checks a stretched bar against its analytical solution, load scaling, an off-axis compliance derivative, five reconstructed volumes, STL round trips, simultaneous forces, cancellation and a separate side case. It also compares the automatic choice with the recorded scores, exercises a movement limit that can be met and one that cannot, verifies fixed volume, and checks the contact-dependent lower bound, smoothing radius and surface replay. The refinement suite checks the accepted volume and compliance against the original winner, verifies that the signed work of the individual forces sums to the combined compliance, and reproduces the final surface from the saved field. The preset checks also test a deliberately disconnected coarse import. The fine case runs a 64 × 16 × 20 bridge grid.

Run `node tests/check.cjs paint` to check partial-face weights, overlapping strokes, total force and moment, shared nodes, work, the separate side case, invalid contacts and grid changes in all six face directions. Refining and restoring a patch must preserve its area and centroid on a matching grid. A missing recess must block the load.

## One-click setup fixes

Run `node tests/check.cjs repair recovery` and `python tests/fix.py` after building. The browser test uses the offline app, including its real workers. It checks a combined correction, a 320 px viewport, a click that starts a solve, Undo across a failed run, stale suggestions, and a fixed point that needs manual placement. A second fixture repairs a grid and percentage on the imported bore.

The movement test first rejects the requested limit. It then checks the offered result against the trial values, energy, residuals, geometry, contact paths and both sets of maps. The wall test keeps the required check enabled and runs a fresh solve at the proposed thickness. A filament profile must never get a smaller manual target.

## Study integrity checks

```text
node tests/check.cjs bending paths regions inputs clearance settle
node tests/clip.cjs
```

Compare the full-stock bar, loose island, narrow bore and early-stop results with the [audit](AUDIT.md). The beam bypasses the optimization budget. The clearance test needs a feasible rib inside the hole when permission is explicit. A better unbraced result may still win.

## Bracket study

Run `node tests/check.cjs reactions ribs`. The reaction tests cover partial stiffness in a stretched bar, touching supports, duplicate faces, a pure couple and a separate lateral load. The rib tests compare against a run with ribs off. They check volume accounting, protected faces, invalid guides, required movement, rejection of a less efficient rib and reconstruction of the alternative.

To reproduce the two-support case, import [Bracket.stl](examples/Bracket.stl). Set 16 cells across the longest side, 15 iterations, 40% fixed volume and 12% point diameter. Use the default aluminum properties, Auto, mounted, and no side load. Coordinates below are millimeters from the grid origin.

1. Select the +X face at (160, 25, 105) in **Cells** mode. Set F1 to (0, 0, −200) N.
2. Fix (65, 25, 120) on +Z and (15, 35, 0) on −Z. Run with ribs off.
3. Select **Generate curves** and **Bridge open gaps** under **Curved ribs**. Run again. Compare with **Without ribs**.

| Movement along F1 | Unbraced | Generated rib |
| --- | ---: | ---: |
| Design grid, 10 mm | 0.009048 mm | 0.002677 mm |
| Full check, 5 mm | 0.009904 mm | 0.003056 mm |
| Adaptive check, 5 and 10 mm | 0.009750 mm | 0.003017 mm |

In this calculation, the second support’s reaction share rose from 27.80% to 42.29%. The rib used 58.77 cm³ of previously empty grid space. Both designs kept about 230.4 cm³ of the original 576 cm³. These are simulations on one bracket. A different mesh, clamp or physical part can give different results.

## Hole clearance and guide checks

Import [Bore.stl](examples/Bore.stl) with a 16 × 8 × 8 grid. The 40 × 40 mm hole runs through 80 mm of material. With 10 mm cells, its 128 cells must stay empty under **Bridge open gaps**. The clearance test runs generated and imported paths. It measures the selected mesh again on the 5 mm grid and rejects any material in the hole. It checks that **Allow filling holes** permits a rib in the same region. The browser test verifies both choices and their reports.

The guide regression uses two supports and a transverse load. The best rib attaches to a different support than the default two-point guide. Reopening the four-point version must reproduce its path and movement. Moved contacts must invalidate the saved path.

## Finer grid and wall checks

Run `node tests/check.cjs refined adaptive verify build printing`. The tests recombine child volumes, check signed mesh volume and connectivity, preserve partial loads and their centroids, verify strain energy and reject missing supports. They cover a raised bridge foot, a change in layer height, wall reinforcement and an impossible wall rule. The grid browser check runs the saved cantilever, stops and restarts the worker, checks the maps and JSON and edits a force to invalidate results.

## Where to refine a finished part

Run these checks in PowerShell with Node 24. The full [study](AUDIT.md#adaptive-cell-placement) takes several minutes. Keep the machine awake and avoid other heavy jobs while it runs.

```powershell
node tests/check.cjs refined adaptive verify
node tests/check.cjs --wasm refined adaptive verify
node tests/rib-fixture.cjs
node tests/graded-beam.cjs
node tests/mesh-study.cjs | Out-File -Encoding ascii "$env:TEMP/forma-mesh.jsonl"
node tests/mesh-report.cjs "$env:TEMP/forma-mesh.jsonl"
```

The study builds each fixture once. Each measurement starts a new process with a copy of that fixture. The script runs each method once to warm up the machine, then rotates the order over five trials. It checks the contact forces, fixed nodes, occupied fractions and repeated numerical results before it writes each line. The first trial also stores each split mask as one byte per parent in base64, with X changing fastest.

The report compares movement and compliance with the full grid. It checks each proposed rule against the current adaptive method at the same element budget. A failed accuracy target means the candidate stays experimental. A failed equilibrium or repeatability check stops the test.


## Adaptive grid benchmark

Use a separate process for each case. The benchmark times geometry integration and verification. It excludes reconstructing the example or optimizing the bridge. Process peak memory includes setup.

```text
node tests/grid-benchmark.cjs beam uniform
node tests/grid-benchmark.cjs beam adaptive
node tests/grid-benchmark.cjs bridge uniform
node tests/grid-benchmark.cjs bridge adaptive
```

On Windows with Node 24.22.3, the beam times and peak working sets below are medians of three runs per method. The bridge has one run per method. Times vary with other work on the machine.

| Shape and method | Elements | Independent nodes | Movement (mm) | Time (s) | Process peak (MiB) |
|---|---:|---:|---:|---:|---:|
| Beam, full | 29,596 | 38,273 | 0.01277700 | 41.27 | 134.8 |
| Beam, adaptive | 18,378 | 21,656 | 0.01276548 | 17.16 | 104.3 |
| Bridge, full | 61,332 | 69,012 | 0.000738562 | 36.40 | 203.2 |
| Bridge, adaptive | 37,511 | 40,173 | 0.000738509 | 15.58 | 138.5 |

The adaptive movement differs from the full grid by 0.0901% on the beam and 0.0071% on the bridge. These are observations on two fixtures. They do not bound the error on a new part or apply to stress peaks. The bridge uses 20,480 design cells and 163,840 samples. Only the offline benchmark bypasses the browser’s full-grid size limit for this reference.

The operator tests compare projected forces component by component with the full matrix, including mixed cells, fixed nodes and sparse tips. Other checks cover force and moment balance, two load cases, total energy, missing contacts and the 64,000-cell sampling boundary. The browser tests cancel and switch workers, rotate the maps and check both summaries survive JSON export.

## Manufacturing checks

The default suite includes `build`, `walls` and `printing`. Run those three alone to test the signed balance margin on an asymmetric bracket, a bridge with separate feet, a wedge at the cutoff angle, a part resting on an edge, six rotations and thin panels. The solve tests compare fixed nodes with and without a protected base, check the first occupied layer in both directions, and require a mounted beam that risks tipping upright to retain a different stable print position. They enforce the 0.1% allowance, fixed volume tolerance and movement limit.

With the 16-cell cantilever, 12 iterations and a 0.0255 mm movement limit, the mounted candidate kept 29.999% and moved 0.02151 mm. Its upright margin was −24.82 mm. With Freestanding selected, the lightest initial pass used about 55%. Searching between targets reduced that to 53.374% with movement of 0.01667 mm and an upright margin of +13.59 mm. Each study has its own set of eligible shapes.

`tests/inspection.cjs` reconstructs the saved surface, checks all print metrics against the study and times seven runs after two warmups. On the earlier 116,500-triangle example at `37441dc` with Node 24.22.3 on Windows, median times were 26.02 ms for the six directions (22.05 to 41.15), 38.55 ms for the wall scan (33.50 to 66.27) and 12.04 ms for one rotation and face classification (9.55 to 13.87). These timings exclude reconstruction, solving, canvas rendering and download.

## Cross-check a trimmed part

Run `python tests/export.py` on Windows with Chrome. The check moves each side of the 40 mm square opening out by 2 mm, disables network access and compares both downloaded meshes. It saves Trimmed.stl, Trimmed.json and Trimmed.3mf in the temporary FormaTests directory. Then run the following in PowerShell with Bambu Studio and Blender installed. Set BAMBU_STUDIO if needed. The test uses the installed A1 profile data and never submits a print job.

```powershell
python tests/slicer.py
blender.exe -b --factory-startup --python-exit-code 1 --python tests/mesh.py -- "$env:TEMP/FormaTests/Trimmed.stl"
```

Blender checks edges, vertex fans, areas, signed volume and nonadjacent triangle intersections independently. The slicer check reads both exports and slices the part with two walls and 15% infill. See the [recorded dimensions](AUDIT.md#export-check).

## Slicing the cantilever

These are historical measurements from the example at [37441dc](https://github.com/YouAddRed/forma-topology/tree/37441dc/examples). The updated example has different geometry. This comparison used the original-coordinate STL and the browser’s **Save print STL** download in Bambu Studio 02.07.01.62 through its [command-line interface](https://github.com/bambulab/BambuStudio/wiki/Command-Line-Usage). Both files contained 116,500 triangles. To repeat, open the HTML from that revision and export both files. Use **+X up** for the print copy. Place each file on its own plate without automatic orientation.

Use the Bambu Lab A1 with a 0.4 mm nozzle, Generic PLA, 0.20 mm Standard, two walls, 15% infill and automatic tree supports at 45°. Both slices completed without a reported warning. The generated toolpaths confirmed the settings, heights and layer counts.

| Measurement | Original (+Z up) | Suggested (+X up) |
| --- | ---: | ---: |
| Overhang area in Forma | 4,453.84 mm² | 415.19 mm² |
| Layers | 330 | 720 |
| Total filament estimate | 63.65 g | 50.03 g |
| Time estimate | 3 h 34 min | 2 h 32 min |

The suggested orientation used 21.4% less estimated filament and took 29.0% less estimated time. Both toolpaths included supports. The surface percentage in Forma cannot predict those savings on another model. These were slicer estimates. There was no physical print or load test.

## Fine-grid timing

Run `node tests/fine-benchmark.cjs` in a checkout with commit `f94a435`. Five alternating runs per version on an i7-1165G7 with Node 24.22.3 measured the complete numerical study, including mesh, maps and print checks, without browser rendering. The 48 × 12 × 15 bridge used 12 iterations and a single cubic B-spline at 34% volume. CPU load was 67% before the run. Times vary with background work.

| Solver | Time per run in ms | Median |
| --- | --- | --- |
| f94a435 | 8254, 9699, 8818, 8957, 9140 | 8957 ms |
| With symmetry | 3912, 3996, 4176, 3916, 4570 | 3996 ms |

All ten runs passed. The density search used 2,160 of 8,640 cells. Both returned 57,844 triangles and compliance within 0.001% on the first pair. A separate CPU profile put about half the original samples in stiffness multiplication. Final checks still use the full matrix. Asymmetric studies can see no reduction.

## Efficiency search comparison

Run `node tests/search-benchmark.cjs` from a Git checkout with the history of [0aa534a](https://github.com/YouAddRed/forma-topology/tree/0aa534a). It tests both code versions on a bridge, a freestanding beam, the imported bracket without ribs and a beam starting at 80% volume. All use 16 cells along the longest axis. The bracket uses 15 iterations, the freestanding beam 12 and the other studies 14.

The script checks that the density histories match across versions and each version reproduces its results three times. For each run it checks residuals, measured volume and the Auto band, then solves the same selected shape on a full half-pitch grid. The timer covers optimization only. It excludes import, grid checks, drawing and export. See the [measured results](AUDIT.md).

## Curve selection and solver benchmark

The original selection suite runs with print preferences disabled. It includes a 16-cell beam with 12 iterations and a 0.0255 mm movement limit. The previous search kept 41.97% of the material. Checking all five curves finds a passing Bézier contour at 30.00%. A second study with two simultaneous forces and a separate side case checks that a movement improvement can qualify even when total compliance rises. The suite also compares the exported surface with every valid score inside the 0.1% allowance and checks energy conservation.

To time the linear solver change, use a Git checkout containing the previous release and run `node tests/benchmark.cjs`. It loads the earlier elasticity code from `ebde6a3` and holds the rest of the current search fixed. It alternates five runs per version in one Node process. Each time covers constructing and solving a 24-cell, 24-iteration beam study, all 29 trials and the result maps. It excludes startup and rendering. Every result must match exactly, including the displacement-derived fields, STL geometry, solver steps and history.

The earlier 27-trial benchmark ran on a Core i7-1165G7 using Node 24.22.3 on Windows. The baseline solver took 5,362 ms at the median (5,274–5,438 ms). The updated solver then took 4,346 ms (4,260–4,484 ms). The ten studies returned the same 25,380 triangles and 2.086895 N·mm compliance with zero failures. In a separate instrumented run the main cost was sparse matrix multiplication. Packing away empty stiffness blocks reduces the work in each equilibrium iteration. This comparison keeps the expanded search on both sides. A full study can take longer than the previous release because Auto now tests every curve.

## Check the app and the example files

On Windows with Python 3.10 or later and Chrome installed, run the browser test. Set the CHROME environment variable if Chrome is outside its default installation folder.

```text
python tests/imports.py
python tests/studies.py
python tests/regions.py
python tests/export.py
python tests/workspace.py
python tests/gridcheck.py
python tests/ui.py
python tests/placement.py
python tests/arrows.py
python tests/source.py
python tests/brush.py
python tests/cells.py
python tests/bracing.py
python tests/replay.py
python tests/manufacture.py
python tests/filament.py
python tests/compare.py
```

The workspace test checks six viewport sizes, offline fonts, reduced motion, full-width model inspection and restoration of Compare. The UI test opens a temporary profile, checks the example download against the supplied binary, imports it, cancels a run, solves a bridge, and confirms that an edit invalidates export. It checks the chosen row in the report, the narrow layout, the manual volume range, and export behavior when a movement limit succeeds or fails. The placement test drags force handles, adds and removes a second force, changes its X component, solves, and checks both the exported STL and JSON report. It also checks for accidental placements during rotation, tests overlap and undo, solves with two picked supports, then repeats placement on a narrow screen and an imported STL. Screenshots go under FormaTests in the system temporary directory.

The brush test drives mouse and touch events on the example and an imported STL. It checks coverage across cell boundaries, a circle of known area, hidden faces, cancellation, erasing, undo, grid changes and conversion back to a round contact. It solves a two-force study, checks both masks and measured areas in the downloaded JSON, and verifies the triangle count in the STL. It also opens the brush directly at `#paint` and backs out without editing. To check the downloaded shape in Blender, append `-- "%TEMP%/FormaTests/Painted.stl"` to the mesh command below in Command Prompt.

The cells test checks the visible face mask, reversing a drag, removal, touch, cancellation, undo, regridding and two 200 N loads. The bracing test imports the bracket, picks both supports, checks the reaction shares, solves with and without ribs, checks the material change map, and round-trips a CSV guide. It stores the exported STL and report in the temporary FormaTests folder as `Braced.stl` and `Braced.json`. Append `-- "%TEMP%/FormaTests/Braced.stl"` to the Blender command to check that mesh.

The input checks distinguish separate bodies across a sub-cell gap from a hollow part and translate a distant ASCII input back to the origin without changing the grid. They reject open and duplicate triangles, test supports on half-cell boundaries and prevent force patches from crossing slots. They distinguish roundoff from a small real force. The field tests cover tension, shear, uniform expansion, rigid rotation, a separate load case, voids, strain energy and a failed leading curve.

The replay test cancels force placement during playback and checks that the timeline remains usable. It also checks distinct intermediate shapes, pause, scrubbing, skip, full playback and the three shared color scales. It stops a run after several iterations, then solves a real imported STL, checks that playback begins on its source triangles and ends on its selected mesh, edits the load, and repeats a run with reduced motion.

The comparison test switches between alternatives, checks both sets of solved fields against the shared color scale and downloads an independent STL. It also checks named designs and verifies matching trimmed STL and 3MF triangles, including refusal when the trimmed movement exceeds the limit. The filament test switches wall modes, reloads stored settings, checks invalid inputs and sends the derived thickness through the optimizer. It checks layer height and the solid mass estimate after solving.

The manufacturing test opens `#print-check`, compares the two footprint diagrams, changes direction without starting a solver, checks the 320 and 390 pixel layouts and reads the binary download. It checks an off-axis export against the preview bounds, a single-point contact and the return to an axial print position. It also solves a freestanding study, switches direction over thin spots and checks that an edit clears the result. To validate the downloaded copy independently, append `-- "%TEMP%/FormaTests/Oriented.stl"` to the Blender command below in Command Prompt.

The energy checks compare the original field against a separate full-solid solve. The browser test checks both canvases for heatmap colors, switches back to solid shading, checks the divider position and opens the `#energy-compare` example. The placement test exports a two-force study while both heatmaps are visible.

To compare drag responsiveness, use the same saved example for both builds, save the earlier build as `before.html`, and run the following command.

```text
python tests/orbit.py before.html Forma3D.html --output orbit.json
```

The recorded measurements alternated five runs per build using the earlier 116,500-triangle example in headless Chrome at 1440 × 920 with GPU acceleration disabled. Each run warms up four frames, measures 20 pointer moves through the next animation frame, and checks for visible motion. The report gives the median and range of the five run medians. Use `--profile` separately to sample the first build. The test excludes solver time.

Run Blender in background mode to import the actual example files and check the triangles, edge orientation, vertex manifoldness, signed volumes, and nonadjacent triangle intersections.

```text
blender -b --factory-startup --python-exit-code 1 --python tests/mesh.py
```

The Cloudflare build uses the same HTML as the local app. Compare the two files after building.

```text
git diff --no-index -- Forma3D.html public/index.html
```
