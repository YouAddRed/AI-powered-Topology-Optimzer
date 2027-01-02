# Forma release checkpoint

## Current checkpoint

### Shipped and measured

- [x] Protect flat faces, curved bores and seats. [Measured STL and 3MF fit](tests/PRINT-FIT.md#protecting-the-curved-walls) matched the source at every probe. Both Chrome downloads sliced without repair warnings in Bambu Studio.
- [x] Fix thin-wall reinforcement at the grid boundaries and include all flagged pairs. Test more material after a required-wall failure, with explicit acceptance and undo.
- [x] Compare peak stress, peak strain and total strain energy on shared scales. Reuse computed limits. Show elapsed time and estimate each phase once enough steps finish.
- [x] Reduce solver memory. [Five paired 80³ trials](AUDIT.md#fit-material-trials-and-solver-memory) showed a 4.6% drop in median peak memory and identical downloads. A separate trace of the complete release matched too.
- [x] Run [96 cells offline](AUDIT.md#offline-96-cell-studies) and compare the two original parts with 128-cell references. Keep the high-memory budget at 84³ cells.
- [x] Repeat [80 pairs on four imports](tests/GRID-TRIALS.md#four-imported-parts) without other test jobs. Keep the cutoff at 2,048. Two [stress-based priorities](tests/DETAIL-RESULTS.md) improved some regions and worsened others.

### This pass

- [x] **Locate stress peaks.** On the saved beam, the 3 mm and 1.5 mm peak cells are 79.64 mm apart. The [1 mm check](tests/DETAIL-RESULTS.md#why-the-peak-moved) shows that peak stress still rises at the clamp. Switch between the two peak markers in Grid check. The report and JSON compare the same region on both grids. A regional mean never overrides a yield warning.
- [x] **Optional bending check.** Compare movement with a full grid and inspect either stress peak. Across [13 cases](tests/DETAIL-RESULTS.md#fixed-shape-comparison) the worst movement difference was 0.0710% and the worst stress difference over the hottest cells was 0.3158%. The check used 17.73–26.05% fewer independent nodes. It can take longer than high detail.
- [x] **Reuse the preliminary solution.** Each adaptive method starts the final solve with its own preliminary displacements for each load case when available. On the saved beam the median bending check went from 18.193 to 15.860 seconds in [five pairs](tests/DETAIL-RESULTS.md#timing-the-starting-displacement). The automatic choice and optimization settings are unchanged.

- [x] **Optional high detail.** Run Grid check, then Check high detail. All six [fixed-shape tests](tests/DETAIL-RESULTS.md) differed from full-grid movement by less than 0.1%. Bracket19 was the hardest at 0.0711%. It used 5,871 of 6,136 elements. The faster default and the 2,048-cell crossover stay in place.
- [x] **Manufacturing features.** Preview a bore, countersink or pad before changing the design. Keep manual picking for blended edges and meshes above the 50,000-triangle scan limit. The curved-wall test still matched sampled dimensions in STL and 3MF. On the 32-cell [countersunk washer](tests/PRINT-FIT.md#countersunk-washer), all 361 probes matched the source within 0.0001 mm in both formats. Bambu Studio sliced both without repair warnings.
- [x] **Solver workspace experiment.** The [five paired trials](AUDIT.md#element-work-buffers) ruled out reusing the stiffness array for element work. All exports matched, but peak memory rose in all five single-load pairs. Keep the existing allocation and the 84³ cap.
- [x] **Results.** Why this shape? now separates the design grid, each grid check and the last saved design export. Missing inputs stay explicit. A new mesh can cross the entered yield strength even when design-grid stress is lower.
- [x] **Alternatives.** Compare the lightest, stiffest, balanced and print-friendly shapes found among passing trials. The labels can share a shape. Save STL or 3MF. A trim to the original part triggers another load check.

### Next session

1. **Compare a flat clamp with the rounded beam.** The [0.75 mm diagnostic](tests/DETAIL-RESULTS.md#why-the-peak-moved) found all 135 empty cells on two edges of the clamp. The finished surface begins 0.018 mm inside the fixed plane. A failed grid check now gives the number of unusable faces, the first location in mm and the reason. Next, preview those locations on the part and measure an explicitly preserved flat end against the same volume, load, force balance and moment balance. Keep the original supports fixed.
2. **Measure the bending check on larger parts.** Profile matrix assembly, nonzero blocks per row, solve time and peak memory separately. Compare all three adaptive methods on the same imported parts with multiple load cases. Keep the 0.1% movement and 0.5% hot-region targets against the uniform reference. Check timing separately from numerical agreement.
3. **Check real fit.** Compare measured pin, seat and rib dimensions on physical coupons with [the sliced paths](tests/PRINT-FIT.md). Record printer, material and orientation. Continue to reject exports that exceed the material budget after restoring faces.
4. **Profile larger studies separately.** Look for the intermittent 1,916 MiB spike with long multi-load runs. Measure a worker or WebGPU prototype against the same inputs before changing the default solver. Keep 96³ offline.

### Overall status

The [23-item review](AUDIT.md#current-status) lists 18 available capabilities, four with limits and one partial. Grid size, repair, protected surfaces and final inspection still have limits. Minimum wall thickness remains partial. No physical print has been verified.

Auto’s 0.1% allowance compares candidate design scores. The high-detail test compares predicted movement between grids on the same geometry. Neither figure sets a bound on real-world error.

## Previous to-do list

The [ten tasks from the previous release](https://github.com/YouAddRed/forma-topology/blob/d92f04f/CHECKPOINT.md#next-to-do-list) led to the checks below. Keep the 84³ design limit and the current mesh rules.

### Earlier priorities

- [ ] Capture an unusually large solve in a trace. Five new traces peaked between 1,515 and 1,552 MiB. None reproduced the earlier 1,916 MiB peak. Save the raw trace and compare it with a normal run on the same input.
- [ ] Preserve the curved seat and bore against the source geometry. The worst sampled changes reached 0.729 mm at the seat and 1.636 mm in local diameter. Check the pin clearance and rerun the loads after each geometry change.
- [ ] Repeat the sparse grid timings on an idle machine. Test more imported parts on both sides of the 2,048-cell cutoff before changing it.
- [ ] Check the sliced rib fixtures against physical coupons. Record the printer, nozzle, filament, line width, and measured gaps. The current tests stop at the slicer.

### Completed checks

1. [x] Recorded five Chrome traces with solver stage markers. Four peaked in the search and one during the wall check. The rare higher peak remains unexplained.
2. [x] Shared multigrid work arrays. Across five matched pairs, median memory fell from 1,533 to 1,459 MiB. All STL hashes and solved movement values matched.
3. [x] Tested the larger grid with one or two loads, a fixed curve or Auto, and an imported bracket. See [browser results](AUDIT.md#fine-grid-follow-up).
4. [x] Compared ten Bambu Studio slices against the wall checks. Added a warning when a manual target falls below one filament line.
5. [x] Measured [bore, pin, plane, and seat fit](tests/PRINT-FIT.md) on STL and 3MF exports. Both formats agreed.
6. [x] Marked split shells and tested a higher material target. Braced.stl failed at 40% and passed at 60% and 70%. The user can accept or undo the new target.
7. [x] Ran [40 paired checks](tests/GRID-TRIALS.md) on two sparse parts with one and two load cases. Kept the current cutoff because the timing runs shared the machine.
8. [x] Rejected the three proposed growth ratios for this layout. Each increased the worst movement error across the shifted rib and bore.
9. [x] Compared 84 with 88 cells offline. The finer grid reduced the bracket's movement error and increased the bore's. Both resolved the measured 40 mm features.
10. [x] Recovered the last completed result and the interrupted setup after reload. The [recovery test](tests/study-recovery.py) preserved contact coordinates on a 524,288-triangle import.

See the [23-item audit](AUDIT.md#current-status) for the original review. Earlier checkpoints follow.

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
