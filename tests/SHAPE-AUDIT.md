# Shape generation audit

Checked [c8e3a66](https://github.com/YouAddRed/AI-powered-Topology-Optimzer/tree/c8e3a66) on a 16-cell design grid. Each case used five individual surface curves and Auto. All five Auto runs produced a valid shape.

| Case | Individual passes | Auto selection |
| --- | ---: | --- |
| Cantilever | 3 of 5 | Cubic Bézier |
| Two loads | 5 of 5 | Cubic Bézier |
| Solid pad, slot and bore | 5 of 5 | Catmull-Rom |
| Imported opening | 5 of 5 | Catmull-Rom |
| Imported bracket with ribs enabled | 5 of 5 | Catmull-Rom |

Two individual beam runs stopped before export. Catmull-Rom missed the target volume and Gaussian produced separate shells. The regression test allows these two specific curves to improve and fails on new rejected cases.

Across the 28 accepted designs, the largest shortfall relative to requested material was 0.003461%. None exceeded the budget. Reintegrating the triangles at half pitch and summing each group of eight subcells gave a maximum absolute difference of 0.000000509 in occupied cell fraction. The checks also cover reserved cells, contact paths and equilibrium. Blender 5.2 independently checked all 28 STL files for manifold edges and vertices, signed volume, degenerate triangles and intersections between triangles without shared vertices. All passed.

Run from the project root with a new output folder. Omit the folder for the numerical checks alone.

```powershell
node.exe tests/shapes.cjs shape-check
$files = Get-ChildItem -LiteralPath shape-check -Filter '*.stl' | Select-Object -ExpandProperty FullName
blender.exe -b --factory-startup --python-exit-code 1 --python tests/mesh.py -- @files
```

## Beam resolution and contact diameter

Both curves passed all 12 runs at 24 and 32 cells. At 16 cells, a wider contact let Catmull-Rom meet the volume target. Gaussian still produced separate shells at every diameter. For this beam, increasing the grid to 24 cells kept the original 12% contact setting and resolved both rejections.

The 144 × 36 × 66 mm cantilever had a fixed left end and a centered 200 N downward load on the right end. Each run used 10 iterations and a 40% material budget. Diameter is a percentage of the 36 mm face width. The three settings loaded distinct numbers of cell faces on every grid.

Shortfall is the difference between the target and the mesh volume as a percentage of the target. Movement is the average displacement of the loaded contact along the force. A rejected run has no finished mesh or solved movement.

| Cells | Diameter | Curve | Loaded faces | Result | Shortfall (%) | Movement (mm) |
| ---: | ---: | --- | ---: | --- | ---: | ---: |
| 16 | 12% | Catmull-Rom | 2 | Missed volume | — | — |
| 16 | 12% | Gaussian | 2 | Separate shells | — | — |
| 16 | 50% | Catmull-Rom | 6 | Pass | 0.00100396 | 0.01923825 |
| 16 | 50% | Gaussian | 6 | Separate shells | — | — |
| 16 | 75% | Catmull-Rom | 8 | Pass | 0.00105702 | 0.02187125 |
| 16 | 75% | Gaussian | 8 | Separate shells | — | — |
| 24 | 12% | Catmull-Rom | 2 | Pass | 0.00103208 | 0.00858366 |
| 24 | 12% | Gaussian | 2 | Pass | 0.00103451 | 0.00942623 |
| 24 | 50% | Catmull-Rom | 8 | Pass | 0.00102124 | 0.00850902 |
| 24 | 50% | Gaussian | 8 | Pass | 0.00101684 | 0.00942379 |
| 24 | 75% | Catmull-Rom | 16 | Pass | 0.00072746 | 0.00844135 |
| 24 | 75% | Gaussian | 16 | Pass | 0.00099555 | 0.00968448 |
| 32 | 12% | Catmull-Rom | 2 | Pass | 0.00084896 | 0.00751067 |
| 32 | 12% | Gaussian | 2 | Pass | 0.00092316 | 0.00777424 |
| 32 | 50% | Catmull-Rom | 16 | Pass | 0.00114589 | 0.00748563 |
| 32 | 50% | Gaussian | 16 | Pass | 0.00126130 | 0.00769822 |
| 32 | 75% | Catmull-Rom | 30 | Pass | 0.00116532 | 0.00748371 |
| 32 | 75% | Gaussian | 30 | Pass | 0.00121800 | 0.00766959 |

All 14 accepted designs passed the same material, connectivity and equilibrium checks as the original audit. The largest absolute difference in cell fraction after reintegration was 0.000001608. All 14 exported STL files passed the independent Blender 5.2 checks listed above.

At 12%, the force covered two faces on each grid. Their combined area fell from 162 to 72 to 40.5 mm² as the cells shrank. Rounding the beam height to whole cells also changed the modeled height to 63, 66 and 67.5 mm respectively. Both changes limit comparisons of movement across grids. These small fixtures do not establish printability, physical strength or accuracy at the largest grid size.

Run the beam sweep from the project root with a new output folder. Omit the folder for the numerical checks alone.

```powershell
node.exe tests/shapes.cjs --beam-sweep beam-check
$files = Get-ChildItem -LiteralPath beam-check -Filter '*.stl' | Select-Object -ExpandProperty FullName
blender.exe -b --factory-startup --python-exit-code 1 --python tests/mesh.py -- @files
```
