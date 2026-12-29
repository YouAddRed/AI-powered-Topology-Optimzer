# Shape generation audit

Checked [c8e3a66](https://github.com/YouAddRed/AI-powered-Topology-Optimzer/tree/c8e3a66) on a 16-cell design grid. Each case used five individual surface curves and Auto. All five Auto runs produced a valid shape.

| Case | Individual passes | Auto selection |
| --- | ---: | --- |
| Cantilever | 3 of 5 | Cubic Bézier |
| Two loads | 5 of 5 | Cubic Bézier |
| Solid pad, slot and bore | 5 of 5 | Catmull-Rom |
| Imported opening | 5 of 5 | Catmull-Rom |
| Imported bracket with ribs enabled | 5 of 5 | Catmull-Rom |

Two individual beam runs stopped before export. Catmull-Rom missed the target volume and Gaussian produced separate shells. Keep these rejections until finer-grid checks show the constraints are met. The regression test allows these two specific curves to improve and fails on new rejected cases.

Across the 28 accepted designs, the largest shortfall relative to requested material was 0.003461%. None exceeded the budget. Reintegrating the triangles at half pitch and summing each group of eight subcells gave a maximum absolute difference of 0.000000509 in occupied cell fraction. The checks also cover reserved cells, contact paths and equilibrium. Blender 5.2 independently checked all 28 STL files for manifold edges and vertices, signed volume, degenerate triangles and intersections between triangles without shared vertices. All passed.

Run from the project root with a new output folder. Omit the folder for the numerical checks alone.

```powershell
node.exe tests/shapes.cjs shape-check
$files = Get-ChildItem -LiteralPath shape-check -Filter '*.stl' | Select-Object -ExpandProperty FullName
blender.exe -b --factory-startup --python-exit-code 1 --python tests/mesh.py -- @files
```

Next, repeat the two rejected beam cases on 24 and 32 cells and measure sensitivity to the contact diameter. These small fixtures do not establish printability, physical strength or accuracy at the largest grid size.
