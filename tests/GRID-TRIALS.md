# Sparse grid checks and graded spacing

Run from the repository root with Node.js and the checked-in WebAssembly kernel.

```sh
node tests/grid-pairs.cjs > grid-pairs.jsonl
node tests/graded-details.cjs > graded-details.jsonl
node tests/graded-beam.cjs
node tests/rib-fixture.cjs
```

Measurements below used Node 24.24.0 on Windows, Core i7-1165G7. Concurrent work on the same machine caused timing noise. Use an idle machine for a timing decision. Neither experiment changes the browser's grid selection or solver.

## Four imported parts

The current paired test includes Bridge and Bore as well as the two original imports. We stopped the other test jobs before this batch. Each row below uses a warmup and five recorded pairs in alternating order, with the same setup and verification procedure described below. Each time is the median in milliseconds. Differences are absolute percentages relative to the full grid. Contact stress is the mean sampled von Mises stress on the loaded faces.

| Part and resolution | Cells in box | Cases | Full ms | Adaptive ms | Movement difference | Contact stress difference |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Bracket 19 | 1862 | 1 | 635 | 401 | 1.006% | 0.052% |
| Bracket 19 | 1862 | 2 | 1172 | 624 | 0.936% | 0.052% |
| Bracket 20 | 2400 | 1 | 762 | 445 | 0.836% | 0.020% |
| Bracket 20 | 2400 | 2 | 1306 | 699 | 0.817% | 0.020% |
| Braced 21 | 2016 | 1 | 883 | 448 | 0.629% | 0.027% |
| Braced 21 | 2016 | 2 | 1625 | 737 | 0.847% | 0.016% |
| Braced 22 | 2464 | 1 | 1061 | 460 | 0.563% | 0.008% |
| Braced 22 | 2464 | 2 | 2055 | 809 | 0.619% | 0.009% |
| Bridge 27 | 1944 | 1 | 815 | 378 | 0.353% | 0.171% |
| Bridge 27 | 1944 | 2 | 1423 | 621 | 0.353% | 0.171% |
| Bridge 28 | 2520 | 1 | 941 | 442 | 0.204% | 0.170% |
| Bridge 28 | 2520 | 2 | 1821 | 765 | 0.204% | 0.170% |
| Bore 20 | 2000 | 1 | 1359 | 790 | 0.306% | 0.004% |
| Bore 20 | 2000 | 2 | 2703 | 1359 | 0.313% | 0.006% |
| Bore 21 | 2541 | 1 | 1645 | 913 | 0.295% | 0.036% |
| Bore 21 | 2541 | 2 | 3227 | 1521 | 0.306% | 0.040% |

The adaptive check finished sooner in all 80 pairs. The largest normalized residual was 9.98 × 10⁻⁷. Maximum relative force and moment errors were 1.29 × 10⁻⁶ and 3.71 × 10⁻⁷. All input hashes and repeated results matched within each method. The two methods have different displacement fields. Lowering the 2,048-cell cutoff would make some small studies faster at the cost of a measured 1.006% movement difference on Bracket 19. Keep full checks for small parts until we have a reliable way to flag sensitive regions.

The earlier two-part batch follows.

## Sparse parts around 2,048 starting cells

[grid-pairs.cjs](grid-pairs.cjs) imports [Bracket](../examples/Bracket.stl) and [Braced](../examples/Braced.stl). Each size uses ten optimization iterations, a 70% material target and a cubic B-spline. We freeze the finished mesh, design energy and contacts from the 200 N −Z study. Verification uses either that force alone or a second independent 70 N +Y case on the same patch. The opposite end is fixed. This isolates the cost of checking an existing design. Optimizing again for the second case could give a different part.

Every run starts in a fresh Node process. The clock surrounds `verifyShape`, including geometry sampling, contact transfer, adaptive planning where applicable, solving and field recovery. Process startup, optimization, hashing and reaction recovery are outside the timer. One warmup pair precedes five recorded pairs in alternating order. The script checks the measured fill, fixed nodes, contact face codes and nodal forces by hash. The primary inputs must also match between the one- and two-case checks. All numerical results must repeat for each method. Each JSON line gives one recorded method and trial, with separate case movements and balance errors. The optional argument to `grid-pairs.cjs` sets the number of recorded pairs.

Starting cells count the entire design box. For a volume goal the current selector chooses full through 2,048 and adaptive above it for these sizes. Each timing column gives minimum / median / maximum in milliseconds. Counts and paired values throughout this section put full first.

| Part and resolution | Starting cells | Cases | Solved elements | Full ms | Adaptive ms |
|---|---:|---:|---:|---:|---:|
| Bracket 19 | 1,862 | 1 | 6,136 / 3,743 | 600 / 695 / 1,057 | 367 / 442 / 720 |
| Bracket 19 | 1,862 | 2 | 6,136 / 3,743 | 1,206 / 1,266 / 1,484 | 659 / 781 / 938 |
| Bracket 20 | 2,400 | 1 | 6,595 / 4,024 | 711 / 945 / 1,002 | 355 / 483 / 512 |
| Bracket 20 | 2,400 | 2 | 6,595 / 4,024 | 1,249 / 1,331 / 1,454 | 594 / 692 / 873 |
| Braced 21 | 2,016 | 1 | 3,435 / 2,094 | 961 / 1,055 / 2,007 | 363 / 512 / 879 |
| Braced 21 | 2,016 | 2 | 3,435 / 2,094 | 1,623 / 1,787 / 2,254 | 648 / 745 / 1,283 |
| Braced 22 | 2,464 | 1 | 3,801 / 2,313 | 1,184 / 1,398 / 1,942 | 612 / 907 / 1,019 |
| Braced 22 | 2,464 | 2 | 3,801 / 2,313 | 2,023 / 2,346 / 2,642 | 681 / 854 / 931 |

Movement is the largest load-direction deflection across cases. Contact stress averages the peak von Mises value in the cell under each loaded face, including both cases where present. It describes that patch only. Force error is the norm of applied force plus recovered reactions divided by applied force magnitude, taking the worse case. [The balance check](grid-balance.cjs) also tests moments, normalized by force times longest grid side.

| Part and resolution | Cases | Loaded faces | Movement mm | Contact MPa | Relative force error |
|---|---:|---:|---:|---:|---:|
| Bracket 19 | 1 | 4 | 0.00903072 / 0.00893984 | 5.4080 / 5.4052 | 6.06e−7 / 8.02e−7 |
| Bracket 19 | 2 | 4 | 0.00903072 / 0.00894621 | 5.4080 / 5.4052 | 6.97e−7 / 6.20e−7 |
| Bracket 20 | 1 | 8 | 0.01090379 / 0.01081262 | 3.1584 / 3.1577 | 2.68e−7 / 4.55e−7 |
| Bracket 20 | 2 | 8 | 0.01090379 / 0.01081476 | 3.1584 / 3.1577 | 6.79e−7 / 5.13e−7 |
| Braced 21 | 1 | 4 | 0.01482535 / 0.01473206 | 11.5098 / 11.5067 | 2.15e−7 / 1.13e−7 |
| Braced 21 | 2 | 4 | 0.06853505 / 0.06795448 | 11.5098 / 11.5079 | 3.12e−7 / 1.04e−7 |
| Braced 22 | 1 | 4 | 0.01254447 / 0.01247380 | 12.6918 / 12.6929 | 2.34e−7 / 1.50e−7 |
| Braced 22 | 2 | 4 | 0.06525993 / 0.06485603 | 12.6918 / 12.6930 | 3.39e−7 / 2.79e−7 |

The largest normalized moment error was 3.71e−7 and every solver residual was below 1e−6. Adaptive movement was 0.56% to 1.01% lower than full. Patch stress differed by at most 0.053%. Compare methods within a row because resolution can change the finished part and loaded area.

Adaptive had the lower elapsed time in each of the 40 pairs on this machine. These sparse fixtures do not locate a crossover. The [solid beam measurements](../AUDIT.md#choosing-and-accelerating-grid-checks) show a different ordering on the smaller beam. Keep the current cutoff.

## Grading around a through-hole

[graded-details.cjs](graded-details.cjs) shares the [rectangular element assembly](graded-bricks.cjs) with the [beam experiment](graded-beam.cjs). Both fixtures have a clamped −X end, 10 N in −Z on the +X end, Young's modulus 69,000 MPa and Poisson ratio 0.33.

- The [shifted rib](rib-fixture.cjs) retains the 1 mm offset, the sampled 8 mm circular hole, two 2 mm ligaments and the off-center 2 × 2 mm patch.
- The [Bore STL](../examples/Bore.stl) has a 40 mm square opening through an 80 mm thick block. Its walls coincide with the 24 × 12 × 12 grid planes.

Only the axial widths outside the hole change. Starting beside the opening, the smallest width is one nominal pitch divided by the growth cap. Widths grow outward up to 1.5 pitches. Each solid span keeps its length and cell count. Every column intersecting the opening stays cubic. The test checks the largest adjacent ratio in either direction, material volume, connected paths from support to load, work and reaction balance. The uniform row uses the same assembly and tolerance as graded rows and must reproduce the current full-grid movement within 1e−6 relative error.

Each fine reference divides every occupied cube into eight, with four child faces per original contact face. This preserves the rib's stepped cutout. Errors measure discretization against that fixed shape. They do not measure deviation from a smooth circle or establish convergence. Median times cover spacing, assembly, multigrid setup and solve in a single process. After one warmup per setting, four runs rotate the order so each setting occupies each position once. Fine references run once.

| Fixture | Axial growth | Active cells | Movement mm | Absolute error vs fine | Median ms |
|---|---|---:|---:|---:|---:|
| Shifted rib | Fine uniform | 13,696 | 0.07034588633 | — | — |
| Shifted rib | Uniform | 1,712 | 0.06748864139 | 4.0617% | 82.6 |
| Shifted rib | 1.10 | 1,712 | 0.06739134096 | 4.2000% | 81.8 |
| Shifted rib | 1.15 | 1,712 | 0.06731534395 | 4.3081% | 87.4 |
| Shifted rib | 1.20 | 1,712 | 0.06727053393 | 4.3718% | 98.9 |
| Bore | Fine uniform | 24,192 | 0.00009675291 | — | — |
| Bore | Uniform | 3,024 | 0.00009516426 | 1.6420% | 65.5 |
| Bore | 1.10 | 3,024 | 0.00009500070 | 1.8110% | 68.6 |
| Bore | 1.15 | 3,024 | 0.00009490252 | 1.9125% | 66.3 |
| Bore | 1.20 | 3,024 | 0.00009484072 | 1.9764% | 67.7 |

**Reject all three settings for this layout.** All contacts remained connected. The maximum residual was below 8.8e−9 and both normalized balance errors stayed below 7e−10. Every cap increased movement error on both parts. Even the 1.10 trial with a slightly lower median on the rib increased the worst error from 4.0617% to 4.2000%. This result concerns axial grading with fixed opening geometry. Other cell placements need their own comparison.
