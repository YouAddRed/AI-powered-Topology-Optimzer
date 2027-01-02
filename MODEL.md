# What Forma 3D calculates

Each static load case contributes force dotted with displacement, in N·mm. Forma sums this compliance over one or two load cases. Lower compliance means a stiffer response for the same forces. Which shape to keep depends on your goal.

## How the search chooses a shape

- **Best stiffness per volume** minimizes compliance times the fraction of the starting volume kept. For a fixed original volume and fixed loads, its reciprocal ranks stiffness per unit volume. This comparison only applies within one study.
- **Limit movement** picks the smallest measured volume whose largest absolute contact movement stays within the limit. If all candidates exceed it, the solver reports the smallest movement it found. The check covers the numbered forces acting together and the optional side case acting separately.
- **Keep a set percentage** selects the lowest compliance at one target volume. Surface reconstruction introduces a small volume tolerance.

The lower end of the search is the larger of 12% and the first whole percentage above the pinned cells’ share plus 1.2 percentage points. This leaves room for the density floor. The upper end is 80%. These are search limits. They imply no minimum safe amount of material.

Forma starts at the preset percentage or the lower limit, whichever is higher. It also tries the lower limit and targets 7, 19 and 32 percentage points above the start. The movement goal adds a 50-point step. Targets are capped at 80%. For efficiency, if a step would repeat the cap, the solver tries that step below the start instead, down to the lower limit. Duplicate targets are skipped.

After the initial curve and print refinements, Auto checks efficiency at midpoints next to the lowest-cost target. The lower neighbor is the previous target, if any. The upper neighbor is the next target, or 80% at the top of the search. The existing best result stays eligible. This adds up to ten curve fits. The score is compliance times volume fraction, so an improvement may use less material and permit more movement.

The solver runs the full density search once. For each full 12-point change in volume it adds an intermediate density update before fitting the new surface. Auto tries all five curves at every target, including when an earlier curve already passed. A manual curve selection tries only that curve. For a movement limit, Auto takes the lightest passing target and probes the gap to the next lower target. Each midpoint gets the same five curve checks. A pass lowers the upper end. A miss raises the lower end. This ends after ten rounds or when the gap is at most 0.1% of the upper target. The solver keeps every earlier pass. Geometry and loads can make feasibility nonmonotonic, so even this finer search may miss a better shape.

### How Auto balances performance, printability and smoothness

Forma first finds the best score for the selected goal. A shape above a movement limit cannot qualify. If no shape passes, the refinement starts with the one that moved the least. The failure message includes valid adjustments in its minimum.

After refinement, Auto compares passing shapes within 0.1% of the best tested score. The allowed score is at most 1.001 times the best compliance, compliance times volume fraction, or measured volume fraction, depending on the goal. A fixed target still has to meet the original volume tolerance. Choosing a single curve skips the allowance and automatic refinements. It still runs the print and balance checks and any requested rib trials.

Within that group, Forma first favors flat bed contact with a positive balance margin. Next it compares the fraction of thin samples, rounded up to tenths of a percent. Untested walls rank last at this step. It compares overhang share rounded to the nearest hundredth of a percent. Surface variation breaks the remaining ties. At each shared edge, Forma measures the difference between the two unit face normals, multiplies its length by the edge length, and sums these values over the mesh. Dividing by total surface area gives a value in 1/mm. A diagonal across a flat face contributes zero. This favors gentler changes in direction. It can also favor wider members and cannot guarantee a minimum thickness, surface finish or printability.

The JSON report records the starting fraction in `config.fraction`, each trial’s target in `results[].target`, the selected contour target in `fraction` and the measured volume share in `volumeFraction`. The zero-based `choice.bestIndex` and `choice.selectedIndex` refer to the best score and the exported shape in `results`. Their relative cost difference is `choice.penalty`. Each solved row includes `area` in mm² and `normalVariation` in 1/mm. The report displays that score gap as a percentage. It describes the tested designs only. It gives no bound on modeling error or distance from a global optimum.

## Support reactions and curved ribs

Each fixed node belongs to one group. Clamped faces sharing a node belong to the same group. At each fixed node the solver sums the adjacent bricks’ contributions to `K u` using their reconstructed volume fractions. No external load is allowed on a clamped node. Each case reports a resultant in N and a moment about the grid origin in N·mm. The reaction share divides the sum of all nodal reaction magnitudes in a group by the total across groups and cases. This counts opposing reactions in a couple. A low share under these loads gives a search direction, never permission to remove a support.

**Curved ribs** is off by default. The regular search runs first. The solver uses the selected unbraced design as its reference. If no design meets the movement or wall requirement, it can use a failed reference to try to recover. If no connected surface solved at all, it starts from the density field and cannot rank support engagement.

The path starts at the cell nearest the support group’s center and ends at the loaded cell nearest its area centroid. Generated paths start with the smallest reaction share and the largest force magnitude. The solver tests a straight path and cubic Bézier paths bowed in both directions, offsetting the interior control points by 18% of the span along the transverse load direction. An axial load uses a wide transverse axis. Up to two further supports and two further forces get direct trials. Each trial uses one path. The two nominal radii are 12% of the shortest grid dimension clamped to 0.85–3 cells, and 1.6 times that radius.

**Use CSV guide** accepts either two control points with automatic endpoints or a [saved four-point path](examples/Braced.csv). The optional header is `X,Y,Z`. In a saved path the first and last rows must match the centers of fixed and loaded cells. Changing the contacts or grid may invalidate the guide. Remove both endpoint rows to let Forma choose new contacts. Where several forces share an endpoint cell, the report names the first matching load. All loads still act in the solve. Coordinates are in millimeters relative to the grid minimum and must lie in the grid box. See [the bracket example](examples/Rib-guide.csv). The guide influences density. The surface fit and the volume budget determine which parts of the path survive.

Each trial raises density along the path and refits the contour using the reference curve. Ribs stay inside occupied cells by default. For an imported part, **Bridge open gaps** tests XY, XZ and YZ slices of the original grid. In each slice, a flood from the edges visits empty cells across shared sides. A cell that the flood cannot reach in any one of its three slices stays empty. The report counts these cells in `ribStudy.protectedCells`. This protects sampled bores and pockets. It can miss open slots or a hole lost during voxelization. **Allow filling holes** skips this test. Both settings keep the cell immediately outside each loaded or fixed face empty and stay inside the rounded grid box. `outsideMM3` measures volume in newly occupied grid cells and is distinct from the net change in volume. Check clearance against the original CAD model.

The original occupied cell count remains the volume denominator. A fixed percentage keeps its existing target. Otherwise, the solver tests the reference target capped by the allowed volume, then the higher cap when distinct. The cap is the reference volume plus the chosen relative allowance (0–25%), limited to 80% of the starting volume. With a movement limit, up to ten further tests seek a lighter passing version of the stiffest qualifying rib. All trials go through the geometry, load and requested manufacturing checks. A rib must improve the goal score over the selected unbraced reference or rescue a failed study. Auto’s 0.1% band still applies. This finite set of paths and thicknesses can miss a better design.

## Comparing feasible trials

After selecting the winner, the solver keeps density and contour fraction for distinct passing alternatives. It excludes trials that fail the required wall, movement or standing checks. Lightest minimizes volume, Stiffest minimizes compliance and Balanced minimizes their product. Print-friendly requires sampled walls, positive bed contact and a positive balance margin. It minimizes the thin sample fraction, then overhang area fraction and surface variation using the existing print ranking. A rib study also seeks the opposite bracing choice. Trials with identical volume and surface variation share labels. Alternatives can fall outside the 0.1% selection band.

Opening a comparison reconstructs the mesh and checks the triangle count and volume. A fresh solve on the design grid must reproduce the trial’s compliance to a relative tolerance of 10⁻⁶ and meet any movement limit. Each side uses its own geometry and solved fields. Both sides share a display limit. The split is a viewing control. The STL contains the complete alternative.

**Material change** shows each side’s positive excess of occupied volume over the other in mm³ per grid cell. The difference between the two values recovers the signed volume change. Both sides use the same maximum. This compares cell averages and cannot resolve differences inside a single cell.

## Finer grid check

The check runs on demand in a separate browser worker. The mesh generated by Forma has each triangle inside one half-pitch cell. For each row along X, the worker integrates the signed YZ projection times the triangle’s local X centroid and accumulates the contributions from the rest of the row. It checks the resulting volumes against the finished mesh and requires one connected set of occupied cells. Each original cell has eight children. The full refined grid must fit within 160,000 cells.

The adaptive method samples up to 512,000 half-width locations (64,000 starting cells). It splits the contacts and their immediate neighbors, plus tips with only one occupied child. A preliminary restricted solve estimates where extra degrees of freedom matter. For each load case, the solver lifts displacement onto the sampling grid and sums squared nodal force imbalance divided by the local stiffness diagonal. It ranks parents by this indicator over their 27 nodes. This heuristic has no guaranteed error bound.

Standard adaptive targets 55% of the extra occupied cells a full split would require. High detail targets 95%. It multiplies the residual indicator by the square root of the largest child element work per unit material across load cases. This preserves the influence of partly filled cells in the ranking. The actual stiffness and equilibrium calculation still use the measured fill. Mandatory contact refinement takes priority. Both checks have caps of 160,000 effective elements, 180,000 independent nodes and 2.4 million upper-triangular stiffness blocks. Some parts reach these limits before the sampling limit.

Every occupied child contributes its measured fraction to stiffness and field recovery. On an unsplit parent, edge, face and interior midpoints follow the trilinear interpolation of the corners. A shared midpoint has one displacement on both sides. With interpolation matrix P, the reduced system uses PᵀKP and Pᵀf. The displayed relative residual belongs to that reduced system. The check rejects a discrepancy of 0.01% or larger between twice the integrated strain energy and external work. Agreement between two grids is separate from the 0.1% candidate selection rule.

The check splits each support and loaded face into four. Painted area samples keep their physical coordinates and weights. A missing contact stops the check. A fresh elasticity matrix uses measured cell fractions, the same material and all original load cases. The energy map shows the absolute difference between the original cell energy and its eight children’s combined energy. Peak stress and strain can change sharply near contacts. This second discretization shares the original element model and solver. It cannot prove convergence or validate a material model.

## Manufacturing and balance

**Filament setup.** Line count times slicer width sets the wall target for ranking, wall repair and any required wall rule. The fallback width is the nozzle diameter. Layer height initializes the layer scan. Solid mass in grams is triangle volume in mm³ times the supplied density in g/cm³ divided by 1000. The saved setup contains only print settings and elastic material inputs. Density has no effect on stiffness. The elastic model remains isotropic.

**Tilt.** Auto evaluates the six axial print positions. For a manual tilt, the inspector starts with the chosen side up, rotates about fixed bed X and then fixed bed Y, and subtracts the minimum coordinate along each axis. It recomputes the footprint, center, overhang and layer starts on that mesh. It keeps wall samples tied to the original triangles. The print orientation has no effect on the upright check or load directions.

**Wall rule.** When the leading design has thin samples, Auto marks both ends of each short span. It spreads the marks with the existing density filter, then tries density increases weighted by the square root of the local marked fraction at scales 0.02, 0.08 and 0.18. Each trial preserves reserved cells and goes through the volume, geometry and equilibrium checks. Require all to pass keeps only measured designs with zero thin samples. The 0.1% comparison uses eligible designs.

**Layer starts.** The print inspector groups edge-connected vertices in the same horizontal layer, counting from one at the bed. A group above the first layer with no edge down to an earlier layer is a possible island. The preview marks incident triangles. The suggested alternative compares balanced directions with adequate bed contact, preferring fewer starts and then less overhang. This geometric screen assumes a constant layer height. It does not simulate extrusion or supports.

### How production studies informed Forma

- The [flight hardware case studies](https://www.mdpi.com/2411-9660/2/4/51) combine build orientation and process constraints with a second analysis of the resulting geometry. Forma measures the reconstructed triangles and checks the revised contour under load. The studies also used physical validation. Forma cannot replace it.
- [Renault Sport Racing’s roll hoop study](https://simulation.trimech.com/how-renault-sport-racing-optimised-their-f1-roll-hoop-with-help-from-trimech-simulation-solutions/page/2) used Abaqus load cases, topology optimization to locate the load paths, then thickness refinement. Forma keeps its separate load checks and inspects material spans after shaping. Its thickness samples are a diagnostic, with no topometry solver or competition approval.
- [Altair Inspire](https://2023.help.altair.com/2023/inspire/en_us/topics/inspire/structure/optimization_thickness_constraints.htm) can constrain both walls and beam diameters. Forma’s wall target helps rank candidates. A printer may still miss a fine strut even when the mesh passes the sampling check.
- [Fusion’s additive parameters](https://help.autodesk.com/cloudhelp/ENU/Fusion-GenerativeDesign/files/GD-ADDITIVE-REF.htm) separate orientation, overhang angle and minimum thickness. The starting point here is filament printing. The 45° and 1.2 mm defaults are editable examples. [Prusa’s design guide](https://help.prusa3d.com/article/modeling-with-3d-printing-in-mind_164135) explains why bridges, wall paths and overhangs depend on the machine and settings.

### Two positions for one part

In **Freestanding** mode Forma reserves the lowest occupied +Z grid layer before the material search. This increases the minimum volume where needed. It adds no fixed nodes. Each reconstructed candidate must have some flat contact and a positive upright balance margin. **Mounted** leaves the original contacts alone and reports the same upright measurement as a warning. In either case the loaded calculation still uses the chosen fixtures. It does not model friction, self-weight deformation, liftoff or tipping under the applied forces.

For each direction, the algorithm finds every vertex at the extreme plane within one ten-millionth of the axis span. The [support polygon](https://publications.ri.cmu.edu/storage/publications/pub_files/pub2/wettergreen_david_1992_1/wettergreen_david_1992_1.pdf#page=5) is their convex hull. The centroid comes from signed tetrahedral volumes of the closed mesh at uniform density. The shortest distance from its projection to the polygon boundary is positive inside and negative outside. A projection on an edge has zero margin. A line or single point has no polygon and returns `null`. Separated feet can enclose empty space. Only the projected area of the coplanar underside triangles counts as flat contact.

For the print position, one traversal accumulates the centroid and areas for all six signed axes. Auto prefers a positive margin, then discards contact areas below one tenth of the largest remaining contact to avoid tiny slivers. It prefers less overhang area, more contact, then a larger balance margin. If no orientation is stable the preview warns about the suggested position. A manually chosen axis always wins for the print position. Upright always means +Z up.

The overhang area includes downward-facing triangles away from the bed where the outward unit normal dotted with the upward direction is below minus the sine of the allowed angle from vertical. A 0.01° tolerance keeps float rounding at the cutoff from marking 45° wedges. This counts surface area in mm². Bridge length, trapped supports, toolpaths, infill, bed adhesion and printer clearance need a slicer or a test print.

The wall check casts axis-aligned rays on a grid for each of the three axes. The nominal step is the larger of half the wall target and the longest dimension divided by 192. The scan pairs entry and exit crossings through the solid. It skips odd intersection counts and ignores grazes unless opposing normals have a dot product of −0.9 or less. For each pair, it sums the absolute projections of the ray segment onto both unit normals and divides by one minus their dot product. Parallel faces give ordinary perpendicular thickness. The angle correction estimates the offset between locally concentric surfaces. It can overestimate thickness on tapered walls. Facets and finite sampling can hide small features. A thin sample highlights both triangles in pink. With the default preference the scan runs only for candidates that could still qualify within the current score allowance. Requiring passing samples checks every solved candidate. The best cost can only decrease.

The saved report puts the settings in `config.build`, the selected shape’s six measurements in `build.options`, the upright and print choices in `build.upright` and `build.print`, and wall counts and dimensions in `build.walls`. Changing the preview direction rotates a copy for download. It leaves the report, force coordinates and analysis unchanged.

## Loads and units

The model uses millimeters, newtons, and MPa. It assumes a homogeneous isotropic material, linear elasticity, and small displacements. The material presets are approximate examples.

Blue supports constrain all three translations at the nodes of each selected cell face. Forces add at shared nodes. All numbered forces act simultaneously. Opposing forces at different points can bend or twist the part even when the net force is zero. The solver rejects a case that cancels at every node and rejects loads that share nodes with a support.

### Selected cell faces

The Cells tool works on visible, exposed cell faces. A drag starts on one face and spans a rectangle of the same orientation and plane. The intermediate face centers must be visible in the picking buffer. Starting on a selected face subtracts the rectangle. The solver uses the same masks as paint, with all 64 samples selected. Each complete face receives the same share of that force. In the report `config.loads[].cellFaces` identifies this mode. Changing grids expands each touched destination face to full coverage, so the area can change.

### Painted forces

A brush stroke sweeps a screen-space circle over the visible faces of the design grid. Each exposed face has 8 × 8 equal-area samples. A stroke adds or erases samples. Repeated passes over one sample count once per force. One sample represents 1/64 of the squared grid spacing. On a curved or inclined STL the staircase of grid faces can overestimate physical area. Check the contact again on a finer grid.

The input vector is the **total** force in global coordinates. Each painted sample receives an equal fraction, even when a stroke wraps around an edge. Direction stays constant across the patch. This represents uniform traction along the chosen vector. A pressure that follows the local normal would be a different load.

At local sample coordinates `(u,v)`, the four corner weights are `(1-u)(1-v)`, `u(1-v)`, `(1-u)v` and `uv`. They preserve both the total force and the turning moment about the origin of the sampled patch. A fully covered face gives each corner a quarter. Any covered cell stays reserved during the search. Partial coverage refines the force distribution within an element. It does not refine the displacement mesh.

In the JSON report, `paintedAreas` gives the area, face count and centroid in millimeters for each painted force. Each `config.loads` entry with paint carries its own `paintGrid` dimensions and `paint` list. A triple holds the face code and two unsigned 32-bit masks. The code is `6*(x + nx*(y + ny*z)) + side`, with sides −X, +X, −Y, +Y, −Z, +Z numbered 0 through 5. Sample bits run across the next axis and then the remaining axis in cyclic XYZ order, starting at the low bit of the first mask. Paint takes precedence over the remembered position sliders.

Changing the grid resamples the original footprint in normalized coordinates onto same-facing surfaces within one target cell of the old plane. Tiny marks can disappear when coarsening. A missing surface or an entirely lost patch blocks solving. Reverting the grid restores the original mask until another stroke changes it.

### Round contacts and load cases

The optional side case applies the selected fraction of F1's magnitude at F1 alone. It acts along +Y, or +X when the absolute Y component of F1 exceeds both other components. This case has its own equilibrium solve.

A single click records the visible cell and its outward face on the original voxel grid. A round contact grows across connected exposed faces in that plane. A recess or gap can clip it. The position sliders target the nearest exposed patch from the chosen side of the bounding box. The solver splits the vector evenly over the selected whole faces.

Point diameter is a fraction of the shorter grid dimension in the plane of the face. A picked contact covers at least one face. The report stores force positions in `config.loads` and picked supports in `config.points.supports` as zero-based cell coordinates and signed axis labels. Round picks also carry the original face center in millimeters (`anchorMM`) and that grid's pitch (`anchorPitchMM`). A resolution change searches for the nearest exposed face with the same normal, within half the sum of both pitches along each axis. Each search starts at the original anchor to avoid accumulating drift. If there is no match, Forma asks for a different grid. The first picked support replaces the preset.

The dot on a force label marks its area-weighted centroid. For a curved or disconnected patch this point can lie outside the painted area. Dragging the label changes the two components in the viewing plane and preserves the component pointing toward the camera, subject to rounding. Use the numeric fields for exact magnitudes.

For each patch the solver averages the displacement along its force direction using the same nodal weights as the load. The report retains the sign, so a negative value indicates motion against the force. The main deflection readout is the largest absolute value across these patches. Other points on the part may move farther.

## Replay and solved maps

A study saves up to 14 density snapshots at one byte per cell, with closer spacing near the start. Progress messages carry counts and scores. The worker transfers the arrays once when it finishes. A 300-iteration study at the cell limit uses at most 2,240,000 bytes for these snapshots.

Playback starts with the original triangles and ends with the selected mesh. Between them, the viewer interpolates signed fields and builds a surface net, placing a vertex in each cube crossed by the contour. The display threshold rises to reveal material redistribution. The final interval accounts for volume selection and refinement. The timeline estimates iteration numbers. These intermediate surfaces can include temporary gaps or disconnected pieces. They have no solved physical values or export path.

The solver retains the selected displacement vectors and analyzes the original with all active cells filled. Both designs use the same grid, elastic properties, supports and forces. An imported STL appears in its original shape with its minimum coordinates shifted to zero. Its analysis still uses the sampled grid. If the original solve fails, the selected maps and export remain available with a message explaining why comparison is unavailable.

**Energy** shows strain energy per cell in N·mm. For each load case the value is half the cell displacement vector dotted with its internal force. The cell's occupied fraction scales its stiffness. Energy adds across cases, so twice the sum across cells matches total compliance within solver tolerance.

**Stress** shows the largest von Mises stress in each occupied cell in MPa. At each of the eight integration points, Forma takes the symmetric part of the displacement gradient to get the small strain tensor. For the isotropic elastic model, the stress that changes shape equals twice the shear modulus times the strain with its mean normal component removed. The [Abaqus stress definitions](https://docs.software.vt.edu/abaqusv2026/English/SIMACAEOUTRefMap/simaout-c-std-elementintegrationpointvariables.htm) describe the von Mises measure.

**Strain** shows the largest absolute principal strain in microstrain. The [principal strains](https://doc.comsol.com/6.4/doc/com.comsol.help.comsol/comsol_ref_results.37.174.html) are the eigenvalues of the strain tensor. One microstrain is one part per million. The magnitude includes both stretching and compression.

Stress and strain take the largest value across the integration points and load cases. The numbered loads act together. The separate side load never adds directly to that stress. Values describe the material in partially filled bricks. Their local peaks are particularly sensitive to grid resolution and restraint placement.

Both sides of each map use the higher of their 99.5th percentiles over occupied cells. A nonlinear scale keeps smaller changes visible. The upper color includes all higher values. The report lists the uncut peak stress and strain and total energy. The viewer samples nearby cells on the original triangles and weights stress and strain by occupancy. Gray areas have no nearby material sample. Sparse original triangles can limit display detail on very large files.

## Bending and load paths

Standard uses the eight-node, fully integrated brick. **Bending enhanced** augments each regular cube with three quadratic internal modes for each displacement component. The element routine integrates their coupling to the nodal field and eliminates all nine internal amplitudes with a local Schur complement. Cells of the same pitch and material reuse one condensed matrix. This leaves the global nodal unknowns unchanged. Stress and strain recovery reconstruct the internal contribution at each integration point. The same element choice carries through reactions and grid checks.

The [incompatible mode formulation](https://docs.software.vt.edu/abaqusv2026/English/SIMACAETHERefMap/simathe-c-incompatible.htm) motivates the additional gradients. The implementation here is restricted to cubes and does not include extra pressure modes. See the [cantilever benchmark](AUDIT.md#solid-beam-check) for one bending comparison. A thinner grid cannot resolve missing geometric detail just by changing element type.

For a user-entered yield strength in MPa, the factor against first yield is that strength divided by the largest sampled von Mises stress in MPa. It applies to the assumed homogeneous ductile solid. See [Autodesk's yield criterion](https://help.autodesk.com/cloudhelp/ENU/Fusion-Simulate/files/SIM-SAFETY-FACTOR-CALC-CONCEPT.htm). The peak can depend heavily on resolution and on sharp contact edges. It cannot predict layer adhesion, fatigue life or the strength of porous infill.

The contact check floods occupied cells across faces. Every fixed and loaded face must still have an occupied cell, and the flood from a support must reach the entire occupied set. Edge and corner contact alone fail. During contour fitting, positive samples connected along tetrahedron edges form components. Forma drops loose components without protected samples and refits the volume. Surface validation still rejects disconnected shells and split vertex fans. The cell flood counts any positive fill. It does not establish that a thin connection will survive printing or service.

## Density search

With **Stop when stable** enabled, six consecutive iterations must each change every density by less than 0.005 and compliance by less than 0.1% of its current value. This limits the density loop only. It is a stopping rule, independent of the Auto scoring tolerance. The time estimate excludes the later shape search and verification solves.

At resolution 48 and above, the density search can use reflection symmetry. Each eligible axis has an even cell count, matching active and reserved cells, matching supports and mirrored force vectors in every case. Normal displacement vanishes on a mirror plane. Loads on shared nodes are divided between copies, and the relative residual tolerance is tightened by the square root of the copy count. The search reflects energy into the full grid. All reconstructed candidates and the original use full equilibrium solves. The report records the active search size in `searchCells`.

The grid uses eight-node cubic elements with trilinear shape functions and eight Gauss points. A symmetric block sparse matrix couples three translations per node. A diagonally preconditioned conjugate gradient solver checks the relative equilibrium residual. The tolerance is 0.0005 during the search and 0.000001 for the final candidates and original solid, with a 5% allowance when checking the recomputed residual.

The density search uses solid isotropic material with penalization, often called SIMP. A cell with density ρ has stiffness multiplier 0.0001 + 0.9999 ρ³. Attachment cells stay solid during the search. A distance-weighted sensitivity filter and an optimality criteria update redistribute material. A bisection search sets the volume multiplier. The chart shows density-search compliance over the requested iteration count. The iteration limit does not guarantee convergence.

The filter averages over neighboring cells. A radius just over one cell gives almost no weight to neighbors. A wide radius can blur narrow connections. The app uses one eighth of the shortest grid dimension, clamped to 1.55–3 cells to include face diagonals and bound the cost of the filter. **Solver settings** shows the radius in millimeters. The physical radius can change when you change grids. Measure wall and gap sizes on the result. Smoothing supplies no minimum thickness guarantee.

## Curved surfaces

Auto evaluates Catmull-Rom, cubic B-spline, monotone cubic Bézier, cosine, and Gaussian reconstructions. These fit a scalar density field along each axis. They affect the final shape and its score. The density search itself uses voxel variables.

Auto tests up to six adjustments before any thin-wall trials. First it compares filtered strain energy per occupied volume against the global mean and shifts density toward higher-energy regions, with a move limit of 0.18. It then blends the current leader’s density with 30% of its filtered neighborhood average. Both adjustments get a full step and a halfway step from the same starting field for that adjustment. Each layer trial borrows the layer-by-layer idea from [Langelaar’s additive manufacturing filter](https://repository.tudelft.nl/record/uuid%3A30658a6c-96a9-412c-8386-d94f5418c568). Starting at the first occupied layer, it looks one layer below each cell for the highest adjusted density within a lateral radius of tan(angle) grid steps. At 45° that includes the cell directly below and its four edge neighbors. The trial removes 30% of any density excess above that value. This is one relaxed refinement. Unsupported regions can remain after contour fitting.

For automatic orientation, Forma tries the best print direction and the next balanced direction that passes the bed contact filter, when available. Each starts from the same structural leader. A manual choice gets one direction. The final mesh is inspected again, so its suggested print direction can differ from the trial direction.

All adjustments leave the reserved cells solid. Each targets the measured volume of the shape it adjusts. This avoids repeatedly shrinking the budget between trials.

Each adjustment goes back through reconstruction, mesh validation and equilibrium. It must stay within the original volume tolerance and use no more material than the leader or target. The chosen goal determines its rank. For example, meeting a movement limit takes priority over lowering total compliance. Forma saves the structural leader and a print alternative. If the 0.1% band narrows and another design wins, Forma solves that design again for its maps. This keeps memory use independent of the number of displacement fields the search tried.

Each reconstruction uses two intervals per cell along each axis. Adjacent tetrahedra share intersection vertices. The solver alternates bisection and interpolation for up to 32 probes. It aims for 0.001% below the target to leave room for vertex rounding, and can stop within 0.0005% of that aim. The integrated cut volume and the signed volume of the Float32 mesh must each be at or below the budget and no more than 0.02% below it. An adjustment must also fit the original target. It checks triangle area, edge pairing, winding, positive signed volume, and a single connected surface. This conservative rule also rejects enclosed separate cavity shells.

The final solve scales each brick's stiffness linearly by the fraction of that brick inside the reconstructed solid. Empty bricks contribute zero. This estimates the response on the original grid. It can overestimate the contribution of thin, partially filled members. A body-fitted analysis of the final STL may rank close alternatives differently.

## Limits

- Import accepts binary or ASCII STL files up to 40 MiB. The importer checks that each directed triangle edge has one opposite edge. It groups faces by shared edges, then checks which surfaces bound the same material along sampling rays before rounding to cells. This keeps separate parts from joining across narrow gaps and permits enclosed cavities sampled by the rays. An unresolved inner shell can require a finer grid. ASCII coordinates retain double precision through the origin shift. Use clean, closed geometry with consistent winding. It shifts the origin to the bounding box minimum. The longest axis sets cell size. Other dimensions round to whole cells. The triangulated contour sits slightly inside voxel boundaries.
- Grid resolution, filtering, and reconstruction can change hole sizes and attachment faces. Recheck mating dimensions. Importing a previously optimized part uses that part as a new design space.
- On import, choose millimeters or inches. All calculations use millimeters. Imported triangle positions are stored relative to the part's bounding box for clipping. Intersecting on export removes material, including external ribs, without recomputing displacement. The original analysis may no longer apply.
- STL stores triangles without physical units, material, loads, or exact analytic curves. Interpret the output coordinates in millimeters.
- A local web worker runs the CPU solver. The grid limit is 160,000 cells. Memory and runtime increase with resolution. The limit does not guarantee that every device can finish every study.
- The app does not verify strength, stress limits, buckling, fatigue, contact mechanics or dynamic loads. Balance and print checks are geometric estimates. The in-app checks do not include a general self-intersection test. The separate Blender test checks the supplied examples for intersections between nonadjacent triangles.
