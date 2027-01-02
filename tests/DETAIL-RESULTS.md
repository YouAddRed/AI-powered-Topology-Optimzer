# Adaptive stress checks near holes and supports

Run `node tests/detail.cjs` with Node and the checked-in WebAssembly kernel. The test freezes each shape and the applied loads before solving the same six cases five ways.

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
