# Sliced ribs and export fit

Run `node tests/print-fit.cjs` for the wall regressions. Run `python tests/print-fit.py --replay` for those checks plus fresh export measurements against the [saved paths](PRINT-PATHS.json) and [results](PRINT-FIT.json). Omit `--replay` to replace both records using Bambu Studio (`BAMBU_STUDIO` can point to its executable). These checks use Python 3.10+, Node 24 and the bundled Manifold. They never send a print job.

## Protecting the curved walls

The plate has a 44 mm bore and a separate R16 seat. The source represents a full circle with 96 flat sides. We kept the same smoothed design at each resolution and compared restoring only the left datum with restoring that datum plus both curved walls. The backing depths were 3 mm at the datum and 2 mm behind the walls. The checks use the STL geometry as the reference.

| Largest sampled change across both formats | Only datum | Datum, bore and seat |
| --- | ---: | ---: |
| Bore diameter, 36 cells | 1.636 mm | 0.000 mm |
| Bore diameter, 60 cells | 1.532 mm | 0.000 mm |
| Seat radius, 36 cells | 0.627 mm | 0.000 mm |
| Seat radius, 60 cells | 0.729 mm | 0.000 mm |

The 43 mm pin retained 0.4882 mm radial clearance. The protected exports agreed with the source at every probe below. This checks the original faceted STL at the sampled positions. A printed fit also depends on the printer, material and slicer.

Run `python tests/mating.py --curved` for an independent 24-cell Chrome solve with a 65% material budget. The test clicks both walls, removes and restores the bore, changes resolution twice, reloads the setup, exports both formats and checks every vertex and triangle. The worker verified 3,015.39 mm² of contact. Predicted movement changed from 0.06347 mm before trimming to 0.06489 mm afterward. Both downloaded meshes matched the measured bore and seat. Add `--slice` to repeat the Bambu Studio check. Both files yielded one object, 11,968 triangles, no reported repairs and no slice warnings.

## Countersunk washer

Run `python tests/mating.py --countersink --slice` with the same Bambu Studio setup as the curved-wall check. Without the slicer, omit `--slice`. The test creates a 64 mm diameter, 16 mm thick washer with a 16 mm bore opening to 24 mm over the upper 4 mm. The flat pad stays unselected. Preview links the countersink and bore and preserves both through save and reload.

At 32 cells, 2 mm backing and 65% material, both downloads contained the same 41,076 triangles. The check measured the narrowest through radius and 72 radial distances at each of five heights against the original faceted mesh. All 361 differences were below 0.0001 mm for both STL and 3MF. Restoring 957.55 mm² of mating surface changed predicted movement from 0.03275 to 0.03369 mm. Both files sliced without repairs or warnings.

The coarser 24-cell trial hit the export material limit. The successful case kept the limit active. Agreement with the source mesh verifies digital geometry only. A printed washer still needs dimensional inspection.

## What survived slicing

Run `python tests/print-fit.py --replay --kit coupons.zip` to package the ten STL coupons with a measurement sheet. The CSV separates the reference mesh and toolpath gaps from physical measurements. Record the printer, nozzle, filament, line width and layer height with each result.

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
