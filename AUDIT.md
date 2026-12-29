# Efficiency, rib clearance and curved walls

This audit compares the new solver with [0aa534a](https://github.com/YouAddRed/AI-powered-Topology-Optimzer/tree/0aa534a). The checks target the search, imported geometry, rib paths and manufacturing estimates. They use simulated loads and do not establish safe loads for physical parts.

## Where the extra trials helped

The efficiency search skipped useful volumes between starting targets. Near 80%, several steps could collapse into one trial. Auto now checks neighboring midpoints with all five curves. When an upward step repeats the cap, the efficiency search tries that step below the starting amount. The movement and fixed-volume rules are unchanged.

Lower cost means better stiffness per volume for the same load and starting part. The cost is compliance times the fraction of material kept. Each pair below shows the previous result followed by the current result. Movement and cost come from a fresh solve on a grid with half the design cell width.

| Study | Volume kept | Movement (mm) | Efficiency cost (N·mm) | Cost reduction | Median solve (s) |
| --- | --- | --- | --- | ---: | --- |
| Bridge | 28% to 20% | 0.000567 to 0.000759 | 0.03178 to 0.03035 | 4.5% | 1.61 to 1.96 |
| Freestanding beam | 55% to 67.5% | 0.01812 to 0.00774 | 1.99325 to 1.04551 | 47.5% | 2.03 to 2.84 |
| Imported bracket without ribs | 40% to 26% | 0.00990 to 0.01450 | 0.79233 to 0.75400 | 4.8% | 3.69 to 4.27 |
| Beam starting at 80% | 80% to 67% | 0.00495 to 0.00564 | 0.79162 to 0.75526 | 4.6% | 1.24 to 2.56 |

The bracket used 35% less material and moved 46% farther. Choose **Limit movement** when a fit or clearance depends on a deflection limit. The freestanding beam used more material and eliminated five wall warnings at 10 mm. The saved 48-cell cantilever kept the same STL after 41 trials. Extra trials can cost time without changing the design.

[Reproduce the comparison](TESTING.md#efficiency-search-comparison) using Node 24.24.0. Times are medians of three runs per version on this machine. The 16-cell fixtures cover specific tradeoffs. They cannot predict how much another model will improve.

## Three reproducible defects

1. **Clearance.** Opening the grid to ribs could fill mounting holes. On [this block](examples/Bore.stl), the selected rib used 16,535 mm³ inside the through-hole. **Bridge open gaps** kept all 128 sampled cells empty. Checking the final mesh with 5 mm cells found zero material there. Open slots and sub-cell features still need inspection.
2. **Saved paths.** Two saved control points could reconnect a rib to the wrong fixed point. The transverse bracket trial moved 0.015714 mm before saving and 0.017806 mm after reloading. Four-point guides restored the original path and 0.015714 mm result. Two-row files still let the solver choose contacts.
3. **Curved walls.** Averaging two projections understated thickness on concentric surfaces. A 512-sided tube with a nominal 1.24 mm wall triggered 136 warnings in 980 samples at a 1.2 mm target. Accounting for the angle between normals gave a minimum near 1.236 mm and no warnings. The 1.16 mm tubes still triggered warnings. A taper can still give a biased estimate.

## Earlier wall thickness audit at 21c0054

A 10 × 8 × 1 mm plate failed a 1.2 mm wall limit when flat. Rotating the same plate by 45° made the old scan report 1.414 mm and zero thin samples. The check measured the path along a grid ray. This could let a thin diagonal wall pass the required wall check and skip reinforcement.

That release projected each sampled path onto both facing normals and averaged their magnitudes. Its saved beam reported 3.006 mm at the thinnest sample. The current angle correction above retains the parallel-panel fix and gives 3.156 mm on the saved beam.

Run `node tests/check.cjs walls` to verify plate thicknesses of 0.8, 1, 1.2 and 1.5 mm at three oblique orientations. Each case checks thickness, the pass decision and the highlighted faces. Sampling can miss small features or misestimate curved walls. Check the final layers in a slicer.

# Solver audit for the 0.1% selection rule

The comparison starts from [37441dc](https://github.com/YouAddRed/AI-powered-Topology-Optimzer/tree/37441dc). Forma runs a finite search on a grid. The score gap compares valid shapes from that study. Grid resolution, load placement and the material model still affect the result.

## Where quality was lost

- **Ranking.** The previous 1% allowance could favor a smoother but weaker design. Auto now admits a print or smoothness preference only up to 1.001 times the lowest passing cost. The report shows the measured gap. For a movement limit the cost is volume, and exceeding the limit always disqualifies the shape.
- **Volume.** The contour fitter previously accepted a 0.6% relative miss. Each adjustment also cut its budget by another 0.05%. Adaptive fitting now targets the leader’s measured volume, checks integrated cells and the finished triangle mesh separately, and rejects any excess or more than 0.02% shortfall. Low-contrast fields and reserved material have regression tests.
- **Missed designs.** Five or six widely spaced budgets could skip lighter shapes. Auto now checks up to ten intermediate budgets for the movement goal. It also tests a half step alongside each energy and smoothing adjustment. Passing earlier designs stay in the comparison. The search can miss a separate feasible interval.
- **Final checks.** The equilibrium solver now targets a relative residual of 0.000001, ten times tighter than before. It recomputes the residual before accepting the result. Overhang shares now compare to the nearest hundredth of a percentage point. Finite sampling still misses some thin features.

## Reproducible checks

Use [the numerical and browser suites](TESTING.md) and regenerate the default example with `node tests/sample.cjs`. Inspect the ranking, saved STL, print orientation and volume with `node tests/inspection.cjs`.

| Saved 48-cell cantilever | Previous release | Current search |
| --- | ---: | ---: |
| Compliance times volume fraction, lower is better | 0.581251 | 0.580005 |
| Gap from that study’s best score | 0.2120% | 0% |
| Volume kept | 22.97585% | 22.99931% |
| Movement at the load | 0.012649 mm | 0.012609 mm |
| Flagged overhang with +X up | 415.19 mm² | 415.08 mm² |

The selected design had the lowest cost of 29 valid shapes from 31 attempts. A half-strength smoothing trial missed the best cost by 0.10504%, just above the cutoff. For a different check, a 16-cell freestanding study tried 76 shapes instead of 34 and met its 0.0255 mm limit with 53.374% material. The extra work is most noticeable when a movement limit triggers midpoint trials.

# Solver audit at 209d356

The page reads an STL or a preset, samples it on a grid and puts forces on the grid. A local worker solves the equations, fits curved shapes and ranks them. The page draws the result and writes the STL and report. Cloudflare serves one static HTML file. There is no server database or login. The build uses Node's own file tools. There are no runtime packages.

The findings below describe the version reviewed, before fixes. Line numbers refer to [that revision](https://github.com/YouAddRed/AI-powered-Topology-Optimzer/tree/209d35691182f8ecc43ee618f4ae72400f606315).

## Must fix

1. **A missing wall can become solid material** (`src/geometry.js:229–279`)
   - **What this is**. The importer counts where lines through the part cross triangles to decide which cells are inside.
   - **Problem**. A 10 mm cube with its top removed gives the same 4,096 solid cells as a closed cube on a 16-cell grid. Even two opposite X faces pass.
   - **Fix**. Check that each triangle edge has exactly one matching edge before filling the grid. Keep the crossing check.
   - **If we skip it**. An open part can produce a plausible result for material the file never enclosed.

2. **Forces that cancel can produce a winner** (`src/optimize.js:141–163`)
   - **What this is**. Each load spreads across the attachment before the solver adds the forces.
   - **Problem**. On a 16-cell beam, put +1, +2 and −3 N along Z on the same +X cell [15, 2, 3] with a 50% contact. Rounding leaves a force of about 5.55 × 10⁻¹⁷ N at a node.
   - **Fix**. Compare each node's remaining force with rounding error in its own contributions. Keep equal and opposite forces at different locations.
   - **If we skip it**. Reordering the same three inputs can change which shape wins a study with no actual load.

3. **One force can land on both sides of a gap** (`src/optimize.js:126–139`)
   - **What this is**. The position sliders search for a nearby face.
   - **Problem**. Cut a two-cell slot down the middle of the right half of a 16 × 8 × 8 block. A centered 5% contact on +X loads both lips and puts the arrow in empty space.
   - **Fix**. Start at the nearest exposed face and keep only the connected part of its contact. Give mouse picks and projected loads the same rule about gaps.
   - **If we skip it**. The solver distributes force to an unintended member.

4. **The right support can vanish on a closed STL** (`src/geometry.js:251–275`, `src/optimize.js:113–124`)
   - **What this is**. The right support attaches to the last grid column.
   - **Problem**. A 10.25 × 16 × 8 mm cuboid at 32 cells rounds up to 21 columns. The last center lies on the outer boundary and the importer leaves the column empty.
   - **Fix**. Place face presets at the occupied limits of the grid. Test the same solid on each axis.
   - **If we skip it**. A valid setup loses all fixed nodes when you change resolution.

## Should fix

5. **A stopped run can show a discarded shape** (`src/app.js:341–349,576–585,606–614`)
   - **What this is**. The worker sends rough density previews while it solves.
   - **Problem**. Stop a 24-cell beam at iteration 6, then click Solid. The display swaps the original 1,896 triangles for a stale 1,828-triangle preview.
   - **Fix**. Keep progress separate from playback. Only a completed study can own a replay.
   - **If we skip it**. A stopped or failed run can look like a design you can use.

6. **The first preview drops almost the entire beam** (`src/optimize.js:267–302`, `src/app.js:347–349`)
   - **What this is**. Early densities describe a distribution of material. They are fractional.
   - **Problem**. The first threshold keeps only 276 of the example's 12,672 cells. The original triangles of an uploaded STL also disappear behind a block model.
   - **Fix**. Keep the original part visible during the solve. Use a smooth contour for the replay and end on the exact exported mesh.
   - **If we skip it**. The first step looks like a broken part.

7. **A failed curve hides another usable shape** (`src/optimize.js:320–348`)
   - **What this is**. At later material levels the automatic search tries only the leading curve.
   - **Problem**. A 16-cell beam with 15 iterations and a 1 mm limit skips 30% as disconnected. Catmull-Rom at that same target passes with about 0.01655 mm movement.
   - **Fix**. If that curve fails, try the remaining curves until one passes. Keep the faster single trial when it works.
   - **If we skip it**. A usable option disappears from the tested designs.

8. **Large runs copy geometry and discard the history** (`src/app.js:64–73,606–614,745–750`, `src/optimize.js:294–312`)
   - **What this is**. The browser copies the worker's messages, including large numeric arrays.
   - **Problem**. At 300 iterations and 160,000 cells the old progress messages send 101 arrays, 64,640,000 bytes in all. Only the latest preview survives.
   - **Fix**. Send small progress messages. Keep bounded snapshots in the worker and transfer the finished arrays once. Omit dense fields from JSON.
   - **If we skip it**. A long study spends time moving data it throws away.

9. **Relative energy can be mistaken for stress** (`src/solid.js:160–174`, `src/optimize.js:274–290,305–312`, `src/viewer.js:90–119`)
   - **What this is**. The old color field stores twice the strain energy. Its relative colors are valid.
   - **Problem**. Uniform expansion and a pull along one axis can store the same energy. Uniform expansion has zero von Mises stress, while the pull does not.
   - **Fix**. Recover stress and strain from displacement gradients for each load case. Use half the existing work for energy in N·mm and exclude voids when sampling material stress.
   - **If we skip it**. Relabeling the existing colors would give wrong physical values.

## Verification after the fixes

- [Input tests](tests/inputs.js) reproduce findings 1–4. They also preserve small real forces and valid closed solids.
- [Browser replay checks](tests/replay.py) cover findings 5 and 6 through Stop, Solid, playback and an imported part. [Placement checks](tests/placement.py) confirm that a replay stays out of the report.
- [Field tests](tests/fields.js) cover findings 7–9, including the alternative 30% geometry, bounded snapshots and four known deformation patterns. [The pulled bar](tests/solid.js) checks stress, strain and stored energy against an analytical solution.
- [The model guide](MODEL.md) explains how to interpret the results. The maps estimate response on the same grid used for the search. The animated surfaces have no physical field values.

Verdict: The release fixes the reproduced input, load and playback failures. Recheck local stress and strain on a finer model before relying on their peaks.

Not checked: Production account permissions, every possible imported mesh, long-term material behavior and physical tests of manufactured parts. The review covered the source, build, deployment instructions and test paths. It did not inspect every byte of the generated examples or minutely review visual styling.
