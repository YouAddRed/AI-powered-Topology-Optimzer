# Forma release checkpoint

## Fine-grid memory and next priorities

[The browser measurements](AUDIT.md#memory-on-fine-grids) cover solving, replay and STL export. The high-memory option now fits an 84³ cube. The default budget and verification limits are unchanged. [Repeat the tests](TESTING.md#measuring-memory) before raising the limit again.

1. Find the cause of the occasional large peak during the solve. Separate matrix assembly, surface generation and the original-part analysis. Repeat the 84³ test with several load cases, an imported part and Auto curves. The highest observed 80³ peak still exceeded 1,900 MiB.
2. Time full and adaptive verification on Bracket.stl and Braced.stl with one and two load cases. Compare movement, reaction balance and contact stresses before changing the 2,048-cell threshold. Keep the material, loads and supports fixed between checks.
3. Test thin ribs, holes and tapered walls against finer grids and sliced paths. Flag changes in connectivity or lost holes before recommending a smaller cell size.

## Grid check update

[Automatic selection, midpoint contact tests and WebAssembly timings](AUDIT.md#choosing-and-accelerating-grid-checks) cover the three priorities below. The memory measurements and remaining comparisons are recorded above.


## After the adaptive mesh study

Keep the existing adaptive check. [The new comparison](AUDIT.md#adaptive-cell-placement) found that the trial weights reduced sensitivity to grid alignment. The worst movement error fell by 10.83%, below the 20% target. The [reproduction steps](TESTING.md#where-to-refine-a-finished-part) cover both rib positions and the separate graded beam.

Next, measure when a full check costs less than adaptive setup and solving. The full grid was quicker on both small ribs. Test how much of the remaining adaptive error comes from constraining midpoints on thin, partly filled cells. Hold the loads and the shape fixed. Compare with the full grid before changing the number of allowed elements. An extra layer of priority changes none of the selected rib cells.


## After the fine-grid release

The [23-item audit](AUDIT.md) records the new limits, residuals and timing. #20 is in the production solver. #1 fits an 80³ cube on the high-memory setting. #13 now catches short spans between opposing faces and lets users account for measured wall loss. The remaining work is to compare curved, tapered and angled test pieces against sliced paths and physical coupons. Keep that work separate from the existing density projections.

At that release, the design-cell budget was 512,000. Adaptive verification still starts from at most 64,000 cells.

## Earlier mating-face and load checks

Start with the [current 23-item audit](AUDIT.md). The new options cover planar mating faces (#11), direction-dependent stiffness (#15) and pressure, torque, self-weight and mirror symmetry (#18). For #11, curved seats still need a separate check. For #15, compare with measured coupon data before trusting a material profile.

For #13, calibrate the thinner and thicker test surfaces in millimeters. Measure sections and slicer toolpaths on narrow ribs, curved walls and tapers before treating a sampled wall check as a bound.

The earlier [two-level test](tests/twogrid.cjs) reduced iterations on a small beam, but its dense coarse solve cost more overall. The new sparse hierarchy replaces that experiment in production.

## Earlier checkpoints

The notes below describe previous versions. Use the table in AUDIT.md for current coverage.

### Faster uniform-grid solves

The [browser benchmark](tests/SOLVER-SPEED.md) compares the 64-cell cantilever, a 54-cell cube and an 80-cell block with a through-hole against 1b2d581. The repeated cantilever test took 39.1% less time at the median. Both new grid choices stay inside the existing budget. Auto Fix can propose them when 64 or 96 would exceed the limit. The [kernel tests](TESTING.md#rebuild-the-optional-solver-kernel) cover exact agreement and fallback.

## Force placement and the beam audit

Paint now uses the original grid pitch to transfer a stroke in millimeters. The regression in `node tests/check.cjs paint` covers a 9 × 9 mm patch on the 144 × 36 × 66 mm beam. Its area stays at 81 mm² on 16, 32 and 48 cells. At 32 cells the old transfer produced 86.0625 mm². The same test rejects a patch outside the rounded grid boundary.

For each force, check the grid area in **Supports & contacts** or the JSON report’s `loadAreas`. Curved walls, noninteger pitch ratios and coarsening can still change sampled coverage. Round contacts and Cells still use whole faces. The report keeps `paintedAreas` for existing readers.

**Item 7** · On an imported part, Move F1 and Fix points pick a triangle on the original surface. Each pick keeps its position in millimeters, its triangle and the outward normal. The solver still works on exposed grid faces. Check the mapped patch before running, especially on a small hole. Cells, Paint and the combined + Force tool use the grid.

The force ring shows the center of the applied load. The arrow follows the view while the signed axes and force stay tied to the part. The viewer tests face direction and samples the rendered depth at each contact face center. It can miss partial occlusion near an edge. Run `python tests/arrows.py` and `python tests/placement.py` after a build.

The [beam sweep](tests/SHAPE-AUDIT.md#beam-resolution-and-contact-diameter) repeated the two previously rejected curves. Both passed at 24 and 32 cells. The four rejections at 16 cells remain blocked. A percentage diameter can produce different contact areas on different grids. Compare the actual area and span before interpreting movement differences.

## Setup assistant

The [setup assistant](README.md#fix-a-rejected-study) checks proposed settings with the same grid, contact, rib and region rules as a study. A missed movement limit stays rejected until the user accepts the measured alternative. [Recheck the assistant](TESTING.md#one-click-setup-fixes) after changing setup fields, worker messages or ranking.

## Work on the 23-item review

The baseline for this pass is [c353047](https://github.com/YouAddRed/forma-topology/tree/c353047). See [the audit](AUDIT.md) for tests and limits. Continue from main after a verified release.

- **2 and 10** · Picked supports and loads retain face direction and an original location in millimeters. The region editor reserves whole cells for pads, gaps and bores. An empty region overrides automatic rib expansion. A conflict with a load or support blocks the change.
- **11 and 19** · Export now previews STL and 3MF and can intersect with source triangles. Both formats are checked after converting to single precision. Intersection only removes material. It cannot restore rounded edges. Analyze the trimmed file separately.
- **12** · Bending enhanced uses nine additional local modes on regular cubes. Standard stays the default. Run `node tests/check.cjs bending`.
- **4 and 5** · Studies holds the last four solved runs in the current tab. Save study includes original coordinates for a new solve. Reports have no input geometry. Import that STL first to restore its settings.
- **3, 17 and 22** · The solver removes floating material, checks load paths and reports movement. The yield calculation needs a user-supplied strength. Early stop is optional. The benchmark settled after 36 of 140 iterations.
- **6, 9, 16 and 23** · Units, mesh diagnostics, orientation correction, a text robots file, solid-material warnings and a first walkthrough are included. Open boundaries require repair outside Forma.

The live site is [Forma 3D](https://forma-topology.pages.dev/). Preserve the [design rules](DESIGN.md), the 0.1% Auto score band, fixed volume tolerance, movement limits and required wall rules.

## What works

1. **Grid check** offers full and adaptive solves up to 20,000 starting cells. Above that it uses adaptive refinement up to 64,000 starting cells, subject to matrix limits. The refined-region map shows where the solver added independent nodes. See [the model](MODEL.md#finer-grid-check) and [the benchmarks](TESTING.md#adaptive-grid-benchmark).
2. **Print & balance → Wall target → Filament lines** derives thickness from line width and count. One saved setup can reuse the settings and material on another part. **Print check** also takes custom X and Y tilt, updates contact, overhang, balance and possible islands, and exports the preview orientation.
3. **Why this shape? → Compare designs in 3D** reconstructs and solves up to two other feasible trials. Compare the fields on a shared scale and save the complete alternative STL. The original Auto selection stays fixed.
4. [Cells](https://forma-topology.pages.dev/#cells) selects whole exposed faces by click or rectangle, alongside paint and round contacts. Each force keeps its own total.
5. **Curved ribs** compares generated or imported paths with the unbraced study. Saved four-point guides retain contact cells. **Bridge open gaps** protects detected bores. The [bracket study](TESTING.md#bracket-study) checks the improvement on two finer grids.
6. **Best stiffness per volume** with Auto probes nearby material amounts. The wall estimator now accounts for curvature. Run the [comparison](TESTING.md#efficiency-search-comparison) before changing search quality.

## Earlier priorities

1. **7 and 11** · Test partial face weights for round contacts and measure paint loss on coarser grids. Re-solve a trimmed output and compare its contact paths, mass and movement with the design before cutting. Test the 44 mm bore in [the export check](AUDIT.md#export-check).
2. **1, 20 and 21** · Measure peak worker memory on mobile hardware before raising the 160,000-cell cap. Compare multigrid and a coarse-to-fine search separately against the accelerated solver. Record solver steps, residuals, movement and elapsed time. Recheck the winning volume, contacts and smallest wall.
3. **13 and 14** · Test eroded, nominal and dilated shapes. Verify gradients of a layer-wise overhang filter at multiple angles and directions. Compare the wall and bridge estimates with slicer toolpaths. No physical part has been printed or loaded.
4. **15, 17 and 18** · Use measured directional data for an opt-in layer check. Verify rotated bars, shear and the isotropic limit. Keep simultaneous forces distinct from independent cases. Add pressure, torque and weight with force and moment balance tests.
5. **6 and 8** · Consider bounded hole repair with a before-and-after preview. Keep the public name and URLs stable until a new name is chosen.

Run the [numerical and browser checks](TESTING.md) before publishing. The app builds with `node build.cjs`. The public and offline copies should match byte for byte.
