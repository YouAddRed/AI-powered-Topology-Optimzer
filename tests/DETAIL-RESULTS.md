# Adaptive stress checks near holes and supports

Run `node tests/detail.cjs` with Node and the checked-in WebAssembly kernel. It freezes the shape and applied loads for each case. Add `--extended` to include seven more cases.

## Bending and peak locations

### Why the peak moved

Run `node tests/stress-grid.cjs` for the saved beam. The 1 mm run is an offline check with nine subfaces for each loaded face. The last column averages the maximum sampled stress in each cell, weighted by material volume, inside the same 6 mm cube at the clamp. Its minimum corner is (0, 30, 60) mm.

| Cell width | Movement (mm) | Peak (MPa) | Peak cell center (mm) | Cell filled | Clamp mean (MPa) |
|---|---:|---:|---|---:|---:|
| 3 mm | 0.012609 | 3.864 | 79.5, 28.5, 55.5 | 0.74% | 2.714 |
| 1.5 mm | 0.012777 | 6.812 | 0.75, 35.25, 65.25 | 32.15% | 2.726 |
| 1 mm | 0.012862 | 12.457 | 0.5, 35.5, 65.5 | 3.73% | 2.780 |

The first two peaks are 79.64 mm apart. Even after the peak moves to the clamp, it rises another 83% with refinement. The regional mean changes far less. The peak has not converged. A regional mean cannot establish whether the part will yield. A fourth run at 0.75 mm stops because 135 of 4,224 faces on the fixed end have no material. The test requires this rejection to keep the support conditions intact.

All 135 empty cells are on the positive Y or positive Z edges of the fixed end. The outer row and column overlap once (48 + 88 − 1). The saved beam starts at X = 0.018 mm. Where the surface crosses an edge, the contour code keeps the crossing at least 1.2% of a half-cell from the endpoint (0.012 × 1.5 mm). The corner rounding leaves two edge strips empty at this resolution. The earlier grids had some material in every support cell, even though the smoothed surface was inset. Grid contacts describe the analysis boundary. They do not measure the contact area of a physical clamp.

### Fixed-shape comparison

Select **Grid check → Check bending**. This uses the standard refinement ranking with a 40% split target and keeps edge midpoints independent. It also preserves local motion in children that contain less than 20% material. Details are in the [model notes](../MODEL.md#finer-grid-check).

All rows compare the same shape, material fractions and contact patches to the full half-width grid. Node counts exclude fixed nodes. Movement is the signed percentage difference. Hot, clamp and load are the percentage differences in stress fields, computed as the norm of the difference divided by the reference norm. Hot uses the 5% of occupied cells with the highest reference stress. Path measures the percentage of strain energy redistributed. These are numerical comparisons between two methods that share a material and element model.

| Case | Full nodes | Bending nodes | Saved % | Movement % | Hot % | Clamp % | Load % | Path % |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| rib | 2415 | 1786 | 26.05 | -0.0260 | 0.0380 | 0.0020 | 0.0390 | 0.0977 |
| shift | 2415 | 1891 | 21.70 | -0.0161 | 0.0540 | 0.0013 | 0.0383 | 0.0864 |
| Bracket19 | 7220 | 5415 | 25.00 | -0.0031 | 0.0238 | 0.0124 | 0.0007 | 0.0723 |
| Bracket20 | 7699 | 5745 | 25.38 | -0.0036 | 0.0179 | 0.0159 | 0.0008 | 0.0597 |
| Braced21 | 4922 | 3857 | 21.64 | -0.0583 | 0.0313 | 0.0211 | 0.0026 | 0.2036 |
| Braced22 | 5396 | 4288 | 20.53 | -0.0560 | 0.1324 | 0.0210 | 0.0015 | 0.2180 |
| lateral | 2415 | 1794 | 25.71 | -0.0016 | 0.0212 | 0.0008 | 0.0018 | 0.0336 |
| axial | 2415 | 1898 | 21.41 | -0.0022 | 0.0017 | 0.0004 | 0.0021 | 0.0315 |
| Bridge27 | 5244 | 4183 | 20.23 | -0.0190 | 0.0009 | 0.0004 | 0.0113 | 0.0724 |
| Bore20 | 13654 | 10665 | 21.89 | -0.0041 | 0.0684 | 0.0062 | 0.0010 | 0.0749 |
| Bracket21 | 10191 | 7576 | 25.66 | -0.0021 | 0.0159 | 0.0071 | 0.0008 | 0.0472 |
| Braced23 | 6049 | 4724 | 21.90 | -0.0710 | 0.1753 | 0.0295 | 0.0012 | 0.2760 |
| beam | 38273 | 31489 | 17.73 | -0.0053 | 0.3158 | 0.0016 | 0.0009 | 0.1025 |

All 13 cases passed the movement target of 0.1% and the hot-region target of 0.5%. The test also checks force and moment balance, connected contacts, conservation of energy, residuals and unchanged inputs. Twelve saved at least 20% of independent nodes. The beam saved less. The full-grid peak itself can still depend on cell size, as the beam above shows.

### Timing the starting displacement

Use `node tests/grid-benchmark.cjs beam bending --wasm` and repeat with `--cold` to discard the preliminary displacement before the final solve. Five pairs in fresh Node 24.24.0 processes alternated which ran first. The timer includes sampling, planning, solving and recovering the fields. Peak memory covers the process.

| Start | Final iterations | Median time | Range | Median peak memory |
|---|---:|---:|---:|---:|
| Zero | 3,217 | 18.193 s | 17.831–19.022 s | 137.3 MiB |
| Preliminary displacement | 2,830 | 15.860 s | 15.502–16.185 s | 135.4 MiB |

Both runs had 29,596 occupied cells, 31,489 independent nodes and the same reported peak of 6.81224 MPa. Movement differed by less than 0.000000001 mm. The median time fell 12.8% for this beam. The memory ranges overlap.

In a separate set of five pairs using zero starts, high detail took 11.733 s at the median and bending took 17.454 s. The bending constraints saved independent nodes but required more iterations. Keep bending optional. None of these timings measures a full optimization.

## Optional high detail

Select **Grid check → Check high detail**. The standard setting keeps the existing 55% budget. High detail targets 95% of the additional occupied child cells and weights the usual imbalance score by the square root of peak element work per unit material. A cut through a thin boundary cell can have high local strain despite its small material fraction. The weight affects placement only. All equilibrium solves retain the measured material fractions.

These measurements compare against the uniform half-pitch solve. Errors are percentages. The stress columns use the same cells and norms as the earlier comparison below. Path measures redistribution of strain energy.

| Fixture | Elements | Movement | Hot cells | Clamp | Patch | Path |
|---|---:|---:|---:|---:|---:|---:|
| rib | 1635 | 0.0097 | 0.0007 | 0.0000 | 0.0007 | 0.0270 |
| shift | 1638 | 0.0091 | 0.0008 | 0.0000 | 0.0009 | 0.0241 |
| Bracket19 | 5871 | 0.0711 | 0.5142 | 0.1350 | 0.0355 | 0.2981 |
| Bracket20 | 6310 | 0.0646 | 0.0988 | 0.0774 | 0.0627 | 0.2664 |
| Braced21 | 3286 | 0.0077 | 0.0097 | 0.0096 | 0.0010 | 0.0299 |
| Braced22 | 3636 | 0.0058 | 0.0056 | 0.0050 | 0.0003 | 0.0278 |

All six movement differences were below 0.1%. The largest occurred on Bracket19. Its hot-cell stress difference fell from 4.415% on standard adaptive to 0.5142%. The regression test also guards against worsening clamp, patch and path errors. Peak normalized force and moment imbalances on the six high-detail checks were 5.94e−7 and 2.93e−7 or less. Residuals stayed below 1e−6.

The cost was 95.5–95.7% of the uniform element count. Two things changed together, ranking and budget. These results cannot isolate their contributions or predict accuracy on a new part. Use the full check when practical. Both methods can agree and still miss a local stress peak. Keep the 2,048-cell crossover and existing memory limits.

## Earlier experiments at fixed cost

The following measurements use the solver from `3080193`.

**Keep the current split priority.** Weighting by energy concentration cut the shifted rib’s ligament stress error from 0.456% to 0.225% and improved movement on five fixtures. Both Bracket meshes lost some accuracy in the cells with the highest stress. Energy distribution also got worse on three sparse fixtures. Weighting by peak energy alone increased movement error on five fixtures.

The [rib fixture](rib-fixture.cjs) translates the stepped hole and both contacts by 1 mm for the second run. The [sparse fixtures](grid-pairs.cjs) use the original single load. Each row freezes the measured solid, supports and forces before the uniform reference solve. All three methods in this earlier comparison retain the same contact neighborhoods, free single-child splits and 55% budget. The experiment multiplies each parent's residual score by either the square root of peak child strain energy divided by mean child energy (including voids), or the square root of peak child energy alone. Both use the provisional displacement.

## Error against uniform, in percent

Triples give **current / concentration / peak**. Movement uses absolute relative error. Stress compares cell-by-cell von Mises values using the Euclidean norm of the difference divided by the norm of the uniform values. Hot cells are the highest 5% of occupied cells by uniform stress. Clamp cells touch fixed faces. The patch is the 32 cells above the rib hole or the cells at the applied load on sparse parts. Path measures redistribution of strain energy as half the sum of absolute differences in cell shares of total energy. These comparisons measure adaptive error on the same grid. They do not establish mesh convergence.

| Fixture | Uniform mm | Movement | Hot cells | Clamp | Patch | Path |
|---|---:|---:|---:|---:|---:|---:|
| rib | 0.06748864 | 0.748 / 0.748 / 0.748 | 0.072 / 0.072 / 0.072 | 0.004 / 0.004 / 0.004 | 0.057 / 0.057 / 0.057 | 0.885 / 0.885 / 0.885 |
| shift | 0.06748864 | 0.793 / 0.731 / 0.833 | 0.287 / 0.163 / 0.292 | 0.006 / 0.005 / 0.012 | 0.456 / 0.225 / 0.455 | 0.904 / 0.845 / 0.959 |
| Bracket19 | 0.009030724 | 1.006 / 0.931 / 1.146 | 4.415 / 4.427 / 4.393 | 2.413 / 1.402 / 2.569 | 0.062 / 0.062 / 0.061 | 2.079 / 1.944 / 2.248 |
| Bracket20 | 0.01090379 | 0.836 / 0.829 / 0.945 | 2.665 / 2.725 / 2.633 | 1.297 / 1.309 / 1.354 | 0.069 / 0.069 / 0.069 | 1.719 / 1.733 / 1.832 |
| Braced21 | 0.01482535 | 0.629 / 0.614 / 0.688 | 0.347 / 0.335 / 0.453 | 0.251 / 0.247 / 0.303 | 0.060 / 0.065 / 0.062 | 1.209 / 1.278 / 1.243 |
| Braced22 | 0.01254447 | 0.563 / 0.543 / 0.635 | 0.315 / 0.287 / 0.432 | 0.270 / 0.263 / 0.310 | 0.009 / 0.010 / 0.010 | 1.114 / 1.116 / 1.142 |

For the shifted rib the mean patch stress was 14.82880 MPa on uniform, 14.86793 MPa on current and 14.85360 MPa with concentration weighting. On the aligned rib the current mean was within 0.001% even though the cell-by-cell error was 0.057%.

All 24 solves retained face connectivity between contacts. Maximum normalized force imbalance was 8.02e−7, moment imbalance 3.71e−7 and residual 9.98e−7. The [balance test](grid-balance.cjs) recovers reactions from expanded displacements.

## Solve size

Counts give **uniform / current / concentration / peak**. Different child counts can leave unused budget. The test emits elapsed milliseconds for each measured solve including planning and field recovery. Single runs with shared machine load are unsuitable for speed comparisons.

| Fixture | Elements | Free displacement components |
|---|---:|---:|
| rib | 1712 / 1033 / 1033 / 1033 | 7245 / 4425 / 4425 / 4425 |
| shift | 1712 / 1061 / 1059 / 1061 | 7245 / 4506 / 4533 / 4467 |
| Bracket19 | 6136 / 3743 / 3743 / 3743 | 21660 / 11733 / 11760 / 11712 |
| Bracket20 | 6595 / 4024 / 4024 / 4024 | 23097 / 12540 / 12567 / 12552 |
| Braced21 | 3435 / 2094 / 2094 / 2094 | 14766 / 8478 / 8508 / 8478 |
| Braced22 | 3801 / 2313 / 2313 / 2313 | 16188 / 9366 / 9450 / 9300 |
