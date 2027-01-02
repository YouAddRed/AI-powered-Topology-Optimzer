# Forma 3D review of 23 issues

## Current status

Of the 23 requests, 18 are available, 4 have specific limits and 1 remains partial. The checks cover numerical results and exported geometry. No physical part was tested.

| # | Status | What to check |
|---|---|---|
| 1 | Available within limits | Up to 128 cells on the longest side and [592,704 cells in the bounding box](#memory-on-fine-grids) with the high-memory setting. A 100 mm cube fits at 84³ and about 1.19 mm per cell. Features smaller than a cell may be missed in structural analysis. |
| 2 | Available | Change resolution and confirm that forces and supports stay anchored in millimeters. |
| 3 | Available | Each load and support needs a face-connected path. The solver removes floating material and flags edge or corner contacts. For split shells, review the markers and test a higher volume before accepting it. |
| 4 | Available | Studies keeps four recent results in this tab. Optional browser recovery saves the interrupted setup and last completed result across reloads. |
| 5 | Available | Save and reopen a study including its STL. |
| 6 | Available within limits | Inspect dimensions, units and bad faces. Review a winding repair or a single missing exterior triangle. Larger gaps and separate bodies still need a modeler. |
| 7 | Available | Pick points on original triangles, including bore walls. The solve transfers them to grid faces. |
| 8 | Available | The GitHub repository uses forma-topology. The site and product name stay the same. |
| 9 | Available | Static HTML and a separate plain-text robots.txt ship together. |
| 10 | Available | Reserve solid and empty regions, pads and bore clearances on the grid. |
| 11 | Available within limits | Pick flat faces or connected curved walls on the original STL. Export restores their backing, checks coverage plane by plane and solves the cut part. [Bore and seat measurements](tests/PRINT-FIT.md#protecting-the-curved-walls) cover one fixture. |
| 12 | Available | Bending-enhanced bricks use nine incompatible modes. See the beam test below. |
| 13 | Partial | Continuous checks over near-opposite triangle pairs, a measured wall loss in mm, sample rays and three-surface checks. No guarantee for arbitrary geometry, sharp tips or a printed part. |
| 14 | Available | Pick an axis and angle to cap the search density layer by layer. Check the smoothed result separately. |
| 15 | Available | Use measured layer and through-thickness stiffness, then solve the same design along X, Y and Z. Opening and shear checks are separate. |
| 16 | Available | Setup and report warn about sparse infill. |
| 17 | Available | Movement in mm, peak stress and first-yield ratio with supplied ductile yield strength. |
| 18 | Available | Up to eight force patches, simultaneous or separate loads, side and off-angle checks, pressure, torque, self-weight and a mirror plane. The last three load types run independently. |
| 19 | Available within limits | STL and 3MF downloads check shell, winding, edge and vertex topology, crossings between faces without shared vertices, and thin spots. Local thinning can fall between probes. |
| 20 | Available | Solver Auto uses sparse geometric multigrid at resolution 48 and above. Standard remains selectable and serves as a fallback. Adaptive verification uses its own solver. |
| 21 | Available | Optional coarse start followed by full-grid optimization and verification. |
| 22 | Available | Mass with density, movement, iteration time estimates and early stopping. |
| 23 | Available | The example and guide explain the metrics and limitations. |

### Element work buffers

The proposed change reused the cell stiffness buffer for the energy of each load after assembly. Five pairs of Chrome runs compared `7442b3a` with the candidate including this change. The 80³ cube had 512,000 cells, one load, 10 iterations and a fixed curve. Run `python tests/browser-memory.py --size 80 --html <build>` once per build, reverse the order each pair and keep other test jobs idle. Peak is private memory of the Chrome process tree over solve, replay and export.

| Pair | Previous s | Candidate s | Previous MiB | Candidate MiB |
|---|---:|---:|---:|---:|
| 1 | 50.77 | 51.22 | 1390.3 | 1419.8 |
| 2 | 50.27 | 51.06 | 1400.5 | 1403.3 |
| 3 | 49.92 | 48.84 | 1375.1 | 1397.0 |
| 4 | 49.28 | 49.23 | 1382.8 | 1405.9 |
| 5 | 49.50 | 49.88 | 1371.4 | 1407.3 |
| Median | 49.92 | 49.88 | 1382.8 | 1405.9 |

All ten STLs were byte-identical at 1,066,388 triangles. Movement, residual and volume fraction matched exactly. Peak rose in every pair. The candidate included other feature changes, so this comparison cannot attribute the increase to one allocation. With no measurable speed benefit, we dropped the reuse change.

One diagnostic pair added `--side --reopen --trace trace.json`. Both peaks occurred during the original-part solve, at 1430.4 and 1386.7 MiB. Validation peaked at 1269.5 and 1366.8 MiB. A 395 s gap in sampling makes the second trace unsuitable for speed comparisons and could have hidden a peak. Both two-load exports matched at 1,100,048 triangles with the same movement and residual. The earlier 1916 MiB spike remains unexplained.

### Fit, material trials and solver memory

A selected flat face used to cover only two triangles on the test bore. **Curved wall** follows shared edges with up to 30° between consecutive normals. Check the highlighted extent, especially around fillets. A wall can include up to 512 planes and 50,000 triangles. Each plane gets backing before intersection with the source. Each must regain its projected contact area to within one part per million before export can proceed. The existing checks for clearance, volume, connectivity, loading and movement still apply. [STL and 3MF measurements](tests/PRINT-FIT.md#protecting-the-curved-walls) compare like-for-like meshes at two pitches and a separate browser study.

The wall repair used to round a triangle on the high X boundary into the first cell of the next row. All three axes now stop at their last valid cell. When detailed inspection detects short spans, the reinforcement step now marks every flagged pair, including the exit face of a short ray. The shortest pair remains in the report. A fixed-budget study that fails a required wall can try up to two larger material targets. In the [24-cell test](tests/wall-trial.py), 40% and 60% failed, then 70% passed the same 6 mm check. Only explicit acceptance changed the target.

The solver now stores block positions as offsets within a row. The largest is 117 doubles. A signed byte can store each offset and a missing-block marker. Full and mirrored solves reuse work vectors while keeping independent displacement histories. During multigrid correction the previous matrix product can serve as scratch space. The switching tests and the [adaptive study](tests/DETAIL-RESULTS.md) cover separate concerns. The new stress-based cell priorities remain experimental because neither improved all six cases.

Five additional 80³ traces of `3080193` peaked between 1,450.6 and 1,457.1 MiB in the search. They did not reproduce the 1,916 MiB outlier. One trace had a 669 s gap in its samples. We excluded all diagnostic runs from the timing comparison.

The [five uninstrumented pairs](tests/WORKSPACE-RESULTS.json) used fresh Chrome processes with alternating order, a 144 mm cube, 80³ cells, one load, a cubic B-spline, ten iterations and a 40% target. We compared `3080193` with the packed solver and progress changes before the curved-wall work. All ten runs matched on movement, residual, volume fraction, triangle count and SHA-256 of the downloaded STL.

| 80³ measurement | Previous | New |
| --- | ---: | ---: |
| Median peak private memory | 1,451.0 MiB | 1,384.4 MiB |
| Largest observed peak | 1,463.8 MiB | 1,389.2 MiB |
| Median solve | 67.23 s | 61.92 s |
| Range | 62.45–70.03 s | 60.44–71.67 s |

Median peak memory fell 4.6%. The 7.9% difference in median solve time needs a repeat on a quiet machine. Other tasks shared this host. In particular, one new solve took longer than any previous solve in this batch. The assembled release also matched all baseline fields in a separate 80³ trace, which peaked at 1,408.5 MiB during assembly. We kept the production cell budget and the 0.1% design comparison band.

#### Offline 96-cell studies

Both Chrome studies reopened the setup, ran ten iterations, scrubbed the replay and exported one STL. The cube took 102.41 s and peaked at 2,148.1 MiB during design validation. It used 884,736 cells and produced 1,539,140 triangles. The imported bracket took 43.25 s, peaked at 775.3 MiB, used 124,416 active cells and produced 668,144 triangles. These are single runs. Other tests overlapped the bracket run.

We also ran [the original parts](tests/stock-grid.cjs) with a 200 N load over the same 12 mm square. The reference is the same solver at 128 cells. All grids resolved the measured 40 mm features.

| Cells across longest side | Bracket movement | Difference from reference | Bore movement | Difference from reference |
| ---: | ---: | ---: | ---: | ---: |
| 84 | 0.00894898 mm | 1.227% | 0.00207138 mm | 0.170% |
| 88 | 0.00881314 mm | 0.309% | 0.00206239 mm | 0.265% |
| 96 | 0.00882104 mm | 0.220% | 0.00206412 mm | 0.181% |
| 128 | 0.00884047 mm | Reference | 0.00206787 mm | Reference |

The bracket moved closer to the reference at 96 cells. The bore was still slightly closer at 84. A higher limit needs more memory and does not guarantee better agreement on every mesh.

### Fine-grid follow-up

Five instrumented 80³ runs on the released build at `d92f04f` peaked during the search four times and during the wall check once. None reproduced the earlier 1,916 MiB peak. Inspection of the search code showed duplicate allocations. The full solver and its mirror each kept a multigrid workspace even though only one grid can run at a time.

The mirror now borrows bounded views of the same work arrays. It keeps its grid geometry and displacement history separate. The switching test compares every displacement, residual, iteration count, and compliance with independent solvers in JavaScript and WebAssembly.

We ran a separate comparison without the timing markers. Five pairs used fresh Chrome sessions on the same Windows laptop. We alternated the order and held the 144 mm cube, 80³ grid, ten iterations, 40% target, cubic B-spline and load fixed. All ten STL files matched byte for byte. Movement, residual, and volume fraction also matched. [The data](tests/MEMORY-RESULTS.json) includes the measurements and [the procedure](TESTING.md#repeat-the-capacity-checks) explains how to repeat them.

| 80³ result | Released | Shared multigrid arrays |
|---|---:|---:|
| Median peak memory | 1,533.0 MiB | 1,459.3 MiB |
| Highest peak | 1,551.0 MiB | 1,466.9 MiB |
| Median solve | 51.77 s | 52.44 s |

The median peak fell 4.8%. The median solve took 0.67 s longer. These measurements do not establish the cause of the earlier spike.

Each capacity run reopened its setup, solved, scrubbed the replay and downloaded the STL. The separate side load was 25% of the main load. Auto evaluated five curves. These are single observations on the solver build. Some overlapped with regression tests. Compare accuracy using the fixed parts below.

| Study | Solve time | Peak memory | Triangles |
|---|---:|---:|---:|
| 84³ cube | 71.83 s | 1,628.9 MiB | 1,176,920 |
| 84³ cube, two loads | 194.64 s | 1,723.2 MiB | 1,213,612 |
| 84³ cube, Auto | 146.70 s | 1,738.0 MiB | 1,177,900 |
| 84³ cube, Auto and two loads | 278.62 s | 1,888.6 MiB | 1,214,500 |
| Bracket, 84 cells | 28.16 s | 624.9 MiB | 495,064 |
| Offline 88³ cube | 68.58 s | 1,820.5 MiB | 1,292,248 |
| Offline bracket, 88 cells | 29.39 s | 694.2 MiB | 559,068 |

The [fixed-load test](tests/stock-grid.cjs) compares the original parts with a 128-cell reference. At 88 cells, the bracket's movement error fell from 1.227% to 0.309%. The bore's rose from 0.170% to 0.265%. Both grids measured 40 mm at the bracket end and the bore opening. The 88³ cube used more memory than the corresponding 84³ cube. The public limit stays at 84³.

See [the graded rib and bore comparisons](tests/GRID-TRIALS.md) and [the ten sliced ribs and export measurements](tests/PRINT-FIT.md). These tests do not certify a physical print.

### Memory on fine grids

The default stays at 160,000 design cells. Desktop allows 262,144. High memory now allows 592,704 (84³), up from 512,000 (80³). A long part can still have up to 128 cells on its longest side. The separate verification limits stay the same.

We compared five runs per version in fresh Chrome 159 sessions on Windows with an i7-1165G7 and 16 GB of RAM. The fixture was a 144 mm cube at 80³, ten iterations, 40% volume, cubic B-spline and multigrid. The browser test samples summed private committed memory across the isolated Chrome process tree about every 200 ms. The table shows medians with the observed ranges. Measurements include browser overhead and can miss short spikes.

| Phase | Before (a515c95) | With shared storage |
|---|---:|---:|
| Peak during solve (MiB) | 1,878 (1,843 to 1,911) | 1,515 (1,496 to 1,916) |
| Peak during replay (MiB) | 508 (461 to 627) | 441 (432 to 444) |
| Peak during export (MiB) | 788 (777 to 869) | 790 (773 to 864) |
| Solve time (s) | 62.89 (61.81 to 65.86) | 61.02 (59.09 to 63.36) |

Median peak memory fell 19.3%. One new run exceeded the old maximum. Export peaks and solve times overlapped. All ten runs matched in movement, residual, material fraction and every byte of the 1,066,388-triangle STL.

The mirror and full analyses take turns using the same matrix. A switch rebuilds the matrix and restores the grid indices. The smoothing filter stores complete neighborhoods once and allocates only the entries needed at boundaries and holes. Both changes preserve the order of the arithmetic. The on-screen estimate counts the upper triangle of the full grid's neighboring node pairs with nine 64-bit values per pair. It covers only the stiffness values. A part with holes, more load cases, a different search or a larger surface can have a very different total peak.

In one 84³ browser run, the solve took 69.66 s and peaked at 1,683 MiB. The final residual was 7.12e-7. The binary STL contained 1,176,920 triangles and occupied 58,846,084 bytes. This is a capacity test on one machine. See [how to repeat it](TESTING.md#measuring-memory).

A separate browser test saved and reopened the 84³ study, solved it, exported one closed shell, reopened the STL and matched the saved coordinates. The export checks are a first pass. Inspect the sliced part before printing.

Seven paired Node runs matched on geometry, density, fill, iteration history, replay frames and both sets of solved fields. These covered 64³ and 80³ cubes, an offset load, two load cases, an Auto search and two imported parts. On Bracket.stl and Braced.stl, two loads gave peak resident memory of 154 to 153 MiB and 125 to 128 MiB respectively in single paired samples. There was no clear saving on these small imports. Both releases rejected the split shells on Braced.stl at 40% material. Both produced the same connected result at 70%.

### Choosing and accelerating grid checks

The first check now uses a full grid through 2,048 starting cells. A movement limit takes priority and uses the full grid through 20,000. You can switch checks up to 20,000 and reopen the last result. Adaptive verification still stops above 64,000. Neither check changes the exported part.

We timed a solid beam with nominal dimensions of 120 × 30 × 40 mm and a fixed end. With 1,152 starting cells, full took 557 ms (516 to 628) and adaptive took 735 ms (654 to 904). With 2,816, full took 1,611 ms (1,543 to 1,748) and adaptive took 1,159 ms (1,134 to 1,358). The 2,048 cutoff is an estimate between those cases. Geometry, load count and device speed can shift the crossover.

A partly filled coarse cell used to constrain fine midpoints even across an empty gap. It now constrains only points used by its occupied children. The regression test checks that a unit load stays on a free point across a gap and splits across four corners on contact with a face or two on an edge. This fixes midpoint interpolation. Coarse corners still form the interpolation basis.

Both adaptive solves now use the existing WebAssembly matrix multiplication when available. The JavaScript fallback stays available. We rechecked the saved cantilever in alternating fresh Node 24.24.0 processes on an i7-1165G7. The tables use five measurements per method after warm-up, with medians and ranges. They exclude generating the part. The previous profile put about 84% of adaptive CPU samples in matrix multiplication.

| Adaptive check | Time (s) | Peak process memory (MiB) | Movement (mm) |
|---|---:|---:|---:|
| Before | 13.79 (13.42 to 15.87) | 107 (98 to 112) | 0.01276548 |
| WebAssembly only | 8.68 (8.32 to 9.75) | 100 (99 to 114) | 0.01276548 |
| With corrected midpoint constraints | 8.88 (8.56 to 9.42) | 109 (102 to 114) | 0.01276583 |

WebAssembly alone reproduced the original movement, compliance, residual, reactions and split mask exactly. All measured residuals passed the 1.05e-6 check. The corrected midpoint rule changed the shifted rib's movement error from 0.828% to 0.793% and its mean patch stress from 14.877 to 14.868 MPa. The full reference was 14.829 MPa. The aligned rib was unchanged.

Run `node tests/grid-speed.cjs` for the size comparison. Pass a separate checkout of `0d75851` as the argument to compare the saved cantilever against the previous version. The next section records the earlier placement experiment at that revision. Its experimental ranking rules remain outside the app.


### Adaptive cell placement

**Keep the current adaptive check.** Both candidates reduced the worst movement error by 10.83%. We required at least 20% at the same element budget. That meant an error of 0.66243% or less. The best candidate reached 0.73840%. Neither candidate changes the optimizer, exported part or 64,000 starting-cell limit.

We froze the two finished shapes from [4a7eefd](https://github.com/YouAddRed/forma-topology/tree/4a7eefd) and added a thin rib in two positions. Each full reference uses half the original cell width. All methods use identical occupied fractions, loads and supports within each case. The reference is a finer numerical estimate. No physical test was performed.

| Difference from full grid | Current | One layer | Two layers |
|---|---:|---:|---:|
| Saved cantilever | 0.09013% | 0.08520% | 0.08763% |
| Bridge | 0.00713% | 0.00634% | 0.00634% |
| Rib | 0.74811% | 0.73840% | 0.73840% |
| Rib shifted by 1 mm | 0.82804% | 0.72228% | 0.72228% |

Each case has one force direction. Compliance equals the load magnitude times the movement along that direction, so both give the same relative error here. No case worsened by more than 0.1 percentage point.

The current rule estimates how much energy the coarse cells miss. The [trial rule](tests/mesh-priority.cjs) boosts narrow sections, inside corners and the edges of gaps by 50%. It carries 35% of a neighbor's estimate across a touching face per layer, then divides by the extra occupied elements. Both rules keep contact neighborhoods, single-child tips, the 55% allowance and the same 2:1 width change. Both use [constrained midpoints](https://mfem.org/howto/ncmesh/) where finer cells meet coarser ones. Only the test scripts use the trial rule.

#### A half-cell shift changed the answer

The 40 × 12 × 4 mm rib has an 8 mm through hole and two 2 mm ligaments. We fixed one end and applied 10 N to a 2 × 2 mm patch, 3 mm off center, at the other end. Translating the part and both contacts together by 1 mm left every full-grid patch stress and the movement unchanged. The shift changed predicted movement by 0.00005394 mm under the current rule and 0.00001088 mm under either trial rule. The worst adaptive case switched from the shifted rib to the aligned one. On both ribs, turning off neighbor propagation after applying the geometry and cost weights selected the same cells as one or two layers.

![Current and experimental cell layouts at the same height on the shifted rib](Mesh-comparison.svg)

We averaged the cell von Mises values on the same 32 occupied cells above the bore, 14 to 18 mm from the clamp. The full reference was 14.82880 MPa. On the shifted rib, the difference fell from 0.32188% to 0.13755%. On the aligned rib, it rose from 0.00079% to 0.03275%. A better movement estimate does not guarantee a better local stress estimate.

#### Full and current adaptive checks

| Case | Grid | Elements | Free displacement components | Movement (mm) | Compliance (N·mm) | Relative residual |
|---|---|---:|---:|---:|---:|---:|
| Cantilever | Full | 29,596 | 114,819 | 0.012776999 | 2.5553999 | 9.941e-7 |
| Cantilever | Current | 18,378 | 64,968 | 0.012765483 | 2.5530966 | 9.942e-7 |
| Bridge | Full | 61,332 | 207,036 | 0.00073856212 | 0.14771242 | 9.642e-7 |
| Bridge | Current | 37,511 | 120,519 | 0.00073850948 | 0.14770190 | 9.986e-7 |
| Rib | Full | 1,712 | 7,245 | 0.067488641 | 0.67488641 | 9.244e-7 |
| Rib | Current | 1,033 | 4,425 | 0.066983750 | 0.66983750 | 9.395e-7 |
| Shifted rib | Full | 1,712 | 7,245 | 0.067488641 | 0.67488641 | 9.244e-7 |
| Shifted rib | Current | 1,061 | 4,500 | 0.066929810 | 0.66929810 | 9.726e-7 |

The support reactions sum to +200 N along Z for the cantilever and bridge, and +10 N for each rib. Their moments about the grid origin in N·mm are approximately (3600, −28800, 0), (4000, −16000, 0), (110, −400, 0) and (120, −400, 0). The 10 N·mm change follows from translating the 10 N load by 1 mm. The mixed grid also passed rigid rotation and constant strain checks with both standard and bending-enhanced elements.

#### What the checks cost

The full check finished sooner on both small ribs. On the larger parts, the current adaptive check took 13.43 s on the cantilever and 11.36 s on the bridge. The timing ranges overlap enough to rule out a clear speed advantage for either new rule. In a separate profile of the current cantilever check, matrix multiplication accounted for about 84% of CPU samples.

We ran Node 24.24.0 on Windows with an Intel i7-1165G7. Each row shows the median and range of five fresh processes after a warm-up. We rotated the order. Time includes mesh integration and contact setup for the two finished shapes. The ribs start with a prepared grid and contacts. All rows include refinement where applicable, solving and field recovery. Planning time includes the provisional solve. Peak memory covers the measurement process. The original optimization runs separately.

| Part | Rule | Elements | Free components | Time (ms) | Plan (ms) | Peak (MiB) |
|---|---|---:|---:|---:|---:|---:|
| Cantilever | Full | 29,596 | 114,819 | 21,684 (21,374 to 22,457) | — | 126.7 (125.7 to 127.5) |
| Cantilever | Current | 18,378 | 64,968 | 13,432 (13,003 to 14,095) | 2,415 | 107.1 (97.8 to 108.0) |
| Cantilever | One | 18,378 | 67,494 | 13,220 (13,112 to 13,724) | 2,569 | 106.1 (99.1 to 109.4) |
| Cantilever | Two | 18,378 | 67,359 | 13,395 (13,011 to 13,785) | 2,411 | 98.5 (98.4 to 109.1) |
| Bridge | Full | 61,332 | 207,036 | 17,452 (17,147 to 17,921) | — | 190.0 (188.5 to 191.5) |
| Bridge | Current | 37,511 | 120,519 | 11,364 (11,138 to 11,602) | 1,376 | 137.4 (136.6 to 145.9) |
| Bridge | One | 37,510 | 122,841 | 11,530 (11,374 to 11,786) | 1,411 | 144.9 (137.2 to 161.0) |
| Bridge | Two | 37,510 | 122,841 | 11,916 (11,489 to 12,416) | 1,496 | 137.1 (137.0 to 145.0) |
| Rib | Full | 1,712 | 7,245 | 203 (189 to 215) | — | 52.9 (52.5 to 53.0) |
| Rib | Current | 1,033 | 4,425 | 325 (297 to 341) | 87 | 53.1 (52.7 to 53.4) |
| Rib | One | 1,033 | 4,425 | 297 (277 to 327) | 92 | 53.1 (52.7 to 53.8) |
| Rib | Two | 1,033 | 4,425 | 288 (281 to 309) | 86 | 52.9 (52.8 to 53.2) |
| Shifted rib | Full | 1,712 | 7,245 | 197 (191 to 205) | — | 53.1 (52.8 to 53.3) |
| Shifted rib | Current | 1,061 | 4,500 | 306 (282 to 404) | 89 | 52.7 (52.5 to 53.0) |
| Shifted rib | One | 1,061 | 4,548 | 330 (317 to 343) | 93 | 52.8 (52.8 to 53.3) |
| Shifted rib | Two | 1,061 | 4,548 | 348 (298 to 375) | 107 | 53.0 (52.6 to 53.1) |

All 80 measurements reproduced their warm-up values. Adaptive counts matched within 0.003%, below the 1% allowance. The largest relative residual was 1.00e-6. Force imbalance stayed below 1.75e-6 of the applied force. Moment imbalance stayed below 4.16e-7 of the load times the longest grid dimension.

The one-layer rule met the 10% time and memory limits. The two-layer rule exceeded the time limit on the shifted rib, with a median of 348 ms versus 306 ms. The first three runs alone gave 348 ms versus 320 ms. The accuracy decision was the same for three or five runs.


#### Gradual spacing on a solid beam

We separately changed the actual widths of rectangular elements along a 96 × 12 × 12 mm cantilever. Every trial used 4,096 standard bricks, 3,500 MPa Young's modulus, a Poisson ratio of 0.3 and a 10 N tip load. The finer 32,768-cell reference moved 0.488026 mm. [Euler–Bernoulli beam theory](https://www.purdue.edu/freeform/me323/wp-content/uploads/sites/2/2023/10/Exam2-Equations-_Superposition_Fall-2023_10_27_2023.pdf#page=2) gives 0.487619 mm. The solid beam has a different cross section and material from the saved cantilever.

| Width along the beam | Tip movement (mm) | Difference from fine grid | Mean axial stress (MPa) |
|---|---:|---:|---:|
| Uniform 1.5 mm | 0.484402 | 0.7424% | −1.70391 |
| Abrupt 1 to 2 mm | 0.485105 | 0.5985% | −1.70447 |
| Growth capped at 1.10 | 0.485190 | 0.5811% | −1.70508 |
| Growth capped at 1.15 | 0.485165 | 0.5862% | −1.70489 |
| Growth capped at 1.20 | 0.485152 | 0.5889% | −1.70480 |

The stress patch spans x = 12 to 48 mm and z = 9 to 12 mm across the full width. The axial extension test agreed with theory to within 0.00001%. The best grading reduced the bending error by 0.0174 percentage point versus the abrupt transition. This one-axis result gives no general growth rule for complex shapes. Forma solves elastic deformation inside the part. There is no surrounding airflow or wake in this test.

[Reproduce the comparison](TESTING.md#where-to-refine-a-finished-part)


### Fine grids, solver and wall checks

The [benchmark](tests/solver-grid.cjs) uses the offline engine with WebAssembly on the 144 × 36 × 66 mm beam, 40% material, 10 iterations and Cubic B-spline reconstruction. After a 16-cell warm-up it alternates the order of the two solvers. Times include matrix setup, hierarchy construction, optimization, surface reconstruction and final checks. They exclude page loading, grid preparation, export and rendering.

| Grid | Paired runs | Standard median | Multigrid median |
|---|---:|---:|---:|
| 48 × 12 × 22 | 3 | 3.854 s | 1.412 s |
| 64 × 16 × 29 | 5 | 12.396 s | 3.388 s |

At 64 cells the standard solver predicted 0.00786963 mm movement and multigrid predicted 0.00786922 mm. Both met the volume target. Relative residuals were 9.78 × 10⁻⁷ and 7.03 × 10⁻⁷. The optimization paths produced slightly different meshes. The [fixed-grid tests](tests/multigrid.cjs) compare the same stiffness matrices and loads to separate numerical accuracy from shape selection. Timing depends on the part and device.

The preconditioner uses a symmetric V-cycle with trilinear transfer, sparse Galerkin operators and a banded solve on at most 125 nodes. It checks the residual on the original matrix and retries the standard method from the same starting displacement if needed. The search uses a tighter tolerance with multigrid. The final tolerance stays at 10⁻⁶. See [Peetz and Elbanna on multigrid for topology optimization](https://arxiv.org/abs/2001.01655).

Chrome solved a 144 mm cube at 80³ in 54.7 s for 10 iterations. A repeat with other tests running took 106.6 s. The 53,319,484-byte binary STL has 1,066,388 triangles. Forma reopened it and verified the saved study coordinates. Bambu Studio reported no repairs or slicing warnings on an A1 with a 0.4 mm nozzle, 15% infill and two walls. A Node run using a 100 mm cube at 80³ peaked at 1,632 MiB process memory. For the 508,004-triangle doubled beam fixture, [surface extraction and validation](tests/surface-memory.cjs) peaked at 122,232 KiB versus 277,044 KiB in 6ca172f. Seven fixtures preserved the vertex, triangle and fill arrays, contour level, trim flag and mesh statistics.

The [opposing-face test](tests/spans.cjs) caught a 2.7963 mm span on the example at a 2.8 mm target. The axis samples had reported a 3.0490 mm minimum and the 116,752 face-center rays passed. The new test clips the projected triangle overlap along the bisector of the inward and exit directions. Separation varies linearly across that polygon, so its minimum occurs at a vertex. The test covers inward spans with positive projected area and a normal dot product at most −0.9, subject to coordinate rounding. A slot facing outwards is excluded. Intervening surfaces can make the actual first solid chord shorter.

Measured loss adds the observed shortfall of a whole printed wall to the design threshold. The three-shape option still uses ±0.05 changes in density threshold. They have no fixed conversion to millimeters. A universal minimum length scale would require more assumptions about geometry and process. See [Trillet, Duysinx and Fernández on robust length scales](https://arxiv.org/abs/2101.08605).

### Earlier mating-face and load checks

The [mating-face test](tests/mating.py) selects the four walls of a square 44 mm opening. Each wall kept 3,520 mm². The cut part moved 0.004714 mm under load, up from 0.004471 mm before trimming. Peak von Mises stress reached 1.956 MPa. STL and 3MF contained the same 11,814 triangles. Blender found no intersections between non-adjacent faces. Bambu Studio reported no repairs and no slicing warnings on the A1 profile with a 0.4 mm nozzle, 15% infill and two walls. The analysis assumes solid material.

In the [directional test](tests/engineering.py), the same grid moved 0.4321 mm with layers normal to X, 0.1680 mm along Y and 0.2104 mm along Z. The test uses synthetic material constants and checks agreement with the original Z solve. Use measured [engineering constants](https://docs.software.vt.edu/abaqusv2025/English/SIMACAEMATRefMap/simamat-c-linearelastic.htm) for your own material. The strength checks do not account for combined failure.

[Pressure and torque](tests/surface-loads.js) are checked against net force and moment. [Self-weight](tests/weight.js) changes with density. Its gradient includes the load change, checked by finite differences at four cells. See [Bruyneel and Duysinx on design-dependent loads](https://giref.ulaval.ca/~deteix/bois/documents_references/duysinx.pdf). The [mirror test](tests/mirror.js) checks asymmetric loading, grid occupancy and surface vertices on all three axes.

The [smoothing test](tests/filter.js) compares each row with an exhaustive distance calculation. On a full 64³ grid with a radius of 3 cells the table uses 27,525,868 bytes, down from 196,083,716. Four paired runs produced byte-identical updated densities. These sizes cover the smoothing table alone.

The [browser benchmark](tests/solver-speed.py) alternated five complete beam solves in each build at resolution 64, 10 iterations, Cubic B-spline and 40% volume. All ten result and STL digests matched. Median worker time fell from 15.816 to 13.789 seconds (12.8%). The ranges overlapped (12.769–18.630 s and 12.958–19.130 s), other tests ran during the first pairs and three pairs were slower. Treat the memory saving as the repeatable gain. This beam has 64 cells along its longest side. It is smaller than the full 64³ cube used for the memory test.

### Earlier print checks

The bore fixture lost 6,766 mm³ when trimmed. Movement rose from 0.003720 to 0.003819 mm. The cut part reached 1.604 MPa peak von Mises stress. Bambu Studio imported both 14,334-triangle exports without reporting a repair. This is one slicer fixture.

The [layer filter](tests/layers.cjs) uses the support relation in [Langelaar, equations 1 and 2](https://link.springer.com/article/10.1007/s00158-016-1522-2), with exact min and max and equal sensitivity shares at ties. The cell-center stencil uses only the cell below for angles under 45°. On the +Z beam the area past the limit fell from 4,073 to 2,170 mm² while movement rose from 0.00857 to 0.00983 mm. Other orientations can perform worse.

The [three-surface check](tests/projections.js) draws on [Wang, Lazarov and Sigmund](https://orbit.dtu.dk/en/publications/on-projection-methods-convergence-and-robust-formulations-in-topo/). It screens each candidate at the nominal contour level and at ±0.05. Only the nominal surface must match the material target. This screen does not implement a full worst-case optimization over manufacturing errors.

The [layer stress tests](tests/fields.js) check tractions recovered from the stress tensor at integration points. The normal component counts only tension. Shear is the magnitude of the two tangential components. See the [MIT notes on stress](https://web.mit.edu/course/3/3.11/www/modules/eq.pdf). Separate peak ratios omit combined failure and differences in stiffness between orientations.

## Earlier review

This pass starts at [c353047](https://github.com/YouAddRed/forma-topology/tree/c353047). The user priorities were 2, 10, 11, 12 and 16. [Reproduce the checks](TESTING.md) or [pick up the next work](CHECKPOINT.md). Results below are numerical or software checks. There has been no physical print or load test.

## Solid beam check

A 96 × 12 × 12 mm solid bar is fixed on one end face. The other end carries a distributed 10 N transverse force. The elastic modulus is 3,500 MPa and Poisson’s ratio is 0.30. The [test](tests/bending.js) evaluates the solid directly, bypassing the material slider. Tip movement is the load-weighted displacement, computed as compliance divided by the applied force. Using I = 1,728 mm⁴, the Euler–Bernoulli reference FL³/(3EI) is **0.487619 mm**.

| Cells through thickness | Standard, mm | Bending enhanced, mm |
| ---: | ---: | ---: |
| 1 | 0.316393 | 0.484139 |
| 2 | 0.427349 | 0.485085 |
| 4 | 0.471284 | 0.487574 |
| 8 | 0.484402 | 0.488697 |

The one-cell estimate rises from 64.9% to 99.3% of the beam reference. The test checks residuals, energy, reaction force and moment. The reference neglects shear deformation and local end effects, so the two models need not converge to the exact same value. Standard remains the default. See [the formulation](MODEL.md#bending-and-load-paths) before interpreting thin parts or peak stresses.

## Export check

The [offline browser test](tests/export.py) widens the square opening in [Bore.stl](examples/Bore.stl) from 40 to 44 mm in 160 × 80 × 80 mm stock. A 16 × 8 × 8 design grid would miss the 2 mm change to each wall. The test intersects the smoothed result with the original triangles using [Manifold](https://manifoldcad.org/docs/jsapi/documents/Using_Manifold.html) locally. See [the packaged version and license](src/MANIFOLD.md).

- The intersection removed 6,765.87 mm³. Both downloads contained the same 14,334 triangles. The test found no vertex inside the opening and checked the [3MF unit declaration](https://github.com/3MFConsortium/spec_core/blob/master/3MF%20Core%20Specification.md). The final wall scan found zero of 20,151 samples below 1.2 mm. A sample scan can miss a local thin spot.
- The [Bambu Studio CLI](https://github.com/bambulab/BambuStudio/wiki/Command-Line-Usage) imported both files at **159.88 × 79.88 × 79.88 mm** with zero reported repairs. One object sliced on the A1 profile with a 0.4 mm nozzle, two walls and 15% infill, without slicing warnings. The infill setting belongs to this slicing check. The mechanical solver assumes solid material.
- Blender 5.2 checked 11 STL files including this export. It found manifold edges and vertices, positive triangle areas and no nonadjacent intersections. The trimmed volume was 351,621.88 mm³.
- **Limit for item 11**. Intersection can cut away material occupying a source hole or protruding past a mating plane. It cannot rebuild a missing 0.12 mm of span or restore rounded corners. It can remove added ribs. Export is opt-in and does not re-solve the trimmed shape. Measure the output and recheck it before use.

## Coverage and remaining limits

| Item | State | Behavior and evidence |
| --- | --- | --- |
| 1. Resolution | Open | 160,000 cells still cap the regular grid. For a 100 mm cube, the largest fitting menu choice is 48 per side, about 2.08 mm per cell. A grid check refines analysis only. |
| 2. Physical picks | Implemented | [Placement](tests/placement.py) checks round loads and supports across grids. Anchors stay in millimeters and must find a nearby face with the same normal. Recheck painted areas and cell selections after resampling. |
| 3. Connectivity | Implemented at grid scale | The [island fixture](tests/paths.js) refits to 332.796 of 332.8 mm³ after cleanup. The flood reaches 512 occupied cells, 160 fixed faces and 4 loaded faces. Edge and corner contacts have separate errors. A trace is no strength guarantee. |
| 4. Run history | Implemented in memory | **Studies** recalls four solved runs with maps and geometry. Save a file before reloading or closing the tab. |
| 5. Reopen | Implemented | [Saved studies](tests/studies.py) include imported coordinates and restore settings for a new solve. New reports on HTTPS or offline include a geometry fingerprint. Tests reject a changed bore with the same dimensions, name and triangle count and a corrupted point. Older reports can lack identifying data. |
| 6. Import | Partial | [Import tests](tests/imports.py) cover inch scaling, a missing face, flipped winding, a through hole, two bodies and oversize input. The import limit is 40 MiB. Affected faces can be previewed on smaller meshes. Repair corrects orientation locally. Missing faces and split solids require outside repair. |
| 7. Picking CAD features | Open | Loads and supports still target exposed grid faces. A manually defined clearance bore is independent of load placement. |
| 8. Naming | Deferred | The existing GitHub slug and public identity are unchanged. Choose a replacement name and plan redirects before a rename. |
| 9. Crawl file | Implemented | The live root and robots path both returned app HTML before this pass. The build now writes [robots.txt](src/robots.txt) alongside index.html. Check both after deployment. |
| 10. Preserve or exclude | Implemented at cell scale | [Boxes, bores and rims](tests/regions.js) persist in millimeters and constrain ribs. The fixture reserved 128 solid and 64 empty cells at a 50% budget. Conflicting contacts block Apply. |
| 11. Source intersection | Partial | See the export check above. Exact restoration of planes and corners and automatic reanalysis are open. |
| 12. Thin bars | Implemented as an option | Nine local incompatible modes improve the beam comparison. Compare both element choices on the actual part. |
| 13. Thickness | Partial | Existing line-width and millimeter targets and a required wall sample check remain. A robust eroded, nominal and dilated formulation is open. |
| 14. Overhangs | Partial | Direction, angle and print checks exist. The optimizer does not apply a differentiable layer-by-layer Langelaar filter. |
| 15. Layer bonds | Open | Orientation changes print estimates. Directional elastic data, orientation-specific strength and structural reanalysis are still needed. |
| 16. Infill | Warning implemented | Print settings and reports explain the solid assumption. There is no shell or infill model. |
| 17. Strength | Partial | Movement, peak von Mises stress and optional factor against first yield use the solved field. Supply measured yield strength for a ductile isotropic material. No default strength is assumed. |
| 18. Other loads | Open | Multiple forces act together with an optional separate side case. Arbitrary independent cases, torque, pressure and gravity are open. |
| 19. Mesh and 3MF | Implemented with sampled walls | Export checks the rounded mesh for closure, edge orientation, one shell and a connected fan at each vertex. Required thickness is sampled. The independent Blender intersection check is a test, outside the app. |
| 20. Multigrid | Open | Keep the current solver as a reference for convergence, memory and runtime comparisons. |
| 21. Coarse first | Open | Adaptive verification follows a solve. Coarse-to-fine optimization needs separate design comparisons. |
| 22. Feedback and stopping | Implemented | Grams saved require density. The ETA covers density iterations only. [Stop when stable](tests/settle.js) stopped after 36 of 140 steps and matched a fixed 36-step run in volume and compliance. It remains opt-in. |
| 23. Guidance | Implemented | The guide walks through the first study, explains compliance and surface curves, and states the limits of a simulation. |

[Input checks](tests/inputs.js) reject no supports, a force on a fixed face, zero force and invalid 0% or 100% optimization budgets. The [browser test](tests/replay.py) stops a solve mid-run. The [clearance fixture](tests/clearance.js) now requires actual rib candidates when a hole is explicitly open. A legal rib added 17,937 mm³ outside the stock. The unbraced shape performed better and could still win within the 0.1% rule.

## Earlier audit of efficiency, rib clearance and curved walls

This audit compares the new solver with [0aa534a](https://github.com/YouAddRed/forma-topology/tree/0aa534a). The checks target the search, imported geometry, rib paths and manufacturing estimates. They use simulated loads and do not establish safe loads for physical parts.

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

The comparison starts from [37441dc](https://github.com/YouAddRed/forma-topology/tree/37441dc). Forma runs a finite search on a grid. The score gap compares valid shapes from that study. Grid resolution, load placement and the material model still affect the result.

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

The findings below describe the version reviewed, before fixes. Line numbers refer to [that revision](https://github.com/YouAddRed/forma-topology/tree/209d35691182f8ecc43ee618f4ae72400f606315).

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
