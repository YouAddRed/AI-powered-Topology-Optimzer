# Sliced ribs and export fit

Run `node tests/print-fit.cjs` for the wall regressions. Run `python tests/print-fit.py --replay` for those checks plus fresh export measurements against the [saved paths](PRINT-PATHS.json) and [results](PRINT-FIT.json). Omit `--replay` to replace both records using Bambu Studio (`BAMBU_STUDIO` can point to its executable). These checks use Python 3.10+, Node 24 and the bundled Manifold. They never send a print job.

## What survived slicing

Bambu Studio 02.07.01.62 used the A1 calibration profile from `tests/slicer.py`, Arachne, a 0.4 mm nozzle, 0.42 mm outer line and 0.2 mm layers. Bambu reported no mesh repairs or slice warnings. The 0.42 mm Forma check flagged every loss. A deliberately permissive 0.06 mm target let **three** losses through.

| Rib and nominal width (mm) | Grid 36 (mm) | Grid 60 (mm) | Pass 0.42 | Pass 0.06 |
| --- | ---: | ---: | --- | --- |
| Straight 0.08 | 5.000 | 5.000 | No | Yes |
| Straight 0.52 | 0 | 0 | Yes | Yes |
| 18.435° diagonal 0.21 | 2.799 | 0 | No | Yes |
| 18.435° diagonal 0.52 | 0 | 0 | Yes | Yes |
| Taper 0.52 to 0.04 | 0.488 | 0.368 | No | No |

The grid columns give the largest length of mesh with no extrusion centerline along the central 5 mm of a 6 mm rib. The 0.08 mm ribs produced only four base layers. On the coarse 0.21 mm diagonal the mesh already missed 0.522 mm and the path missed 3.321 mm in total. Only missing path over existing mesh counts toward slicing loss. Tip loss on the tapers is partial. Bead coverage and physical dimensions remain untested.

Each 9 × 3.75 × 3 mm coupon uses the same signed distances on 0.25 or 0.15 mm cells, Bézier interpolation and the 0.5 contour above a 0.75 mm base. Forma checks the exported triangles with `requiredWalls`. For layers 6–13, intersect each STL at mid-layer and compare the union of axial intervals with Bambu's positive extrusion moves. Leave 0.5 mm at each end for turnarounds and flag losses over 0.01 mm. Saved moves are `[G code, x0, y0, x1, y1, relative E, optional I, J]` in bed coordinates centered at (128, 128). Empty paths record missing layers.

## Export measurements in millimeters

A 96 × 64 × 16 plate has a 44 mm bore, a concave R16 seat and a planar datum at X = 0. Both round features use 96-sided cylinders. The test holds two cell pitches around them, reserves a 3 mm planar backing, builds a Gaussian surface at 80% volume, then trims to the source. Independent STL and 3MF readers agree at every probe.

| Geometry | Diameter range | Max diameter change | Max R16 change | Min radial gap to 43 mm pin | Closed |
| --- | ---: | ---: | ---: | ---: | --- |
| Source | 43.979–44.000 | — | — | 0.4882 | No |
| 36 STL and 3MF | 43.979–45.615 | 1.636 | 0.627 | 0.4882 | No |
| 60 STL and 3MF | 44.000–45.511 | 1.532 | 0.729 | 0.4882 | No |

The largest change was **1.636 mm** at Z = 13.9 and 125°. The planar face stayed at X = 0. Trimming cannot replace missing material at a curved boundary. The finer grid improved the bore here while increasing the worst seat error.

Compare paired sections at Z = 2.13, 7.93 and 13.9. Sample diameters every 5°, seat radii from −60° to +60° about −X every 5°, and plane X at Y = 10, 32 and 54. For pin clearance, project all triangles along the bore axis and measure the nearest material to the center. A blocked axis counts as closed even between sections. The largest centered through diameter stayed at 43.9764 mm. Sampled local changes can miss extrema between probes.
