# What Forma 3D calculates

Each static load case contributes force dotted with displacement, in N·mm. Forma sums this compliance over one or two load cases. Lower compliance means a stiffer response for the same forces. Which shape to keep depends on your goal.

## How the search chooses a shape

- **Best stiffness per volume** minimizes compliance times the fraction of the starting volume kept. For a fixed original volume and fixed loads, its reciprocal ranks stiffness per unit volume. This comparison only applies within one study.
- **Limit movement** picks the smallest measured volume whose largest absolute contact movement stays within the limit. If all candidates exceed it, the solver reports the smallest movement it found. The check covers the numbered forces acting together and the optional side case acting separately.
- **Keep a set percentage** selects the lowest compliance at one target volume. Surface reconstruction introduces a small volume tolerance.

The lower end of the search is the larger of 12% and the first whole percentage above the pinned cells’ share plus 1.2 percentage points. This leaves room for the density floor. The upper end is 80%. These are search limits. They imply no minimum safe amount of material.

Forma starts at the preset percentage or the lower limit, whichever is higher. It also tries the lower limit and targets 7, 19 and 32 percentage points above the start. The movement goal adds a 50-point step. Targets are capped at 80% and duplicates are skipped.

The solver runs the full density search once. It checks the requested curves at the starting target and reuses the leading curve for subsequent amounts. For each full 12-point change in volume it adds an intermediate density update before fitting the new surface. Every candidate goes through geometry and equilibrium checks. The search can miss a better volume or curve, especially between widely spaced targets. A failed movement search only rules out the shapes tested.

The JSON report records the starting fraction in `config.fraction`, each trial’s target in `results[].target`, the selected contour target in `fraction` and the measured volume share in `volumeFraction`.

## Loads and units

The model uses millimeters, newtons, and MPa. It assumes a homogeneous isotropic material, linear elasticity, and small displacements. The material presets are approximate examples.

Blue supports constrain all three translations at the nodes of each selected cell face. For each numbered force the solver splits its signed XYZ vector evenly across its orange faces. Each face shares its load equally among its four nodes. Forces add at shared nodes. All numbered forces act simultaneously. Opposing forces at different points can bend or twist the part even when the net force is zero. The solver rejects a case that cancels at every node and rejects loads that share nodes with a support.

The optional side case applies the selected fraction of F1's magnitude at F1 alone. It acts along +Y, or +X when the absolute Y component of F1 exceeds both other components. This case has its own equilibrium solve.

A mouse pick records the visible cell and its outward face on the original voxel grid. Each patch grows across connected, exposed faces in that plane. A recess or gap can clip the patch. The coordinate readout identifies the selected face center. The arrow points to the centroid of the loaded faces. The position sliders instead target the nearest exposed patch from the selected side of the bounding box.

Patch diameter is a fraction of the shorter grid dimension in the plane of the face. The patch changes in whole cell increments. The study report stores picks in `config.points` as zero-based cell coordinates and signed axis labels. The first picked support replaces the preset. The first pick always covers at least one cell face.

Dragging the dot at an arrow's tail changes the two components in the viewing plane and preserves the component pointing toward the camera, subject to rounding. Arrow lengths scale nonlinearly to keep the handles visible. Use the numbers for exact magnitudes.

For each patch the solver averages the displacement along its force direction using the same nodal weights as the load. The report retains the sign, so a negative value indicates motion against the force. The main deflection readout is the largest absolute value across these patches. Other points on the part may move farther.

## Compare strain energy

After choosing the optimized surface, the solver analyzes the original design with every active cell filled. Both solves use the same grid, material, loads and supports. For imported STLs the original is the voxelized solid. If that extra solve fails, the optimized result stays available and the app explains why it cannot show the original energy.

The colors show relative strain energy per cell summed across the load cases. Both shapes use one nonlinear scale. The upper end is the larger of the two 99.5th percentiles across the active design grid. Values above it share the hottest color. Red indicates concentrated energy and does not establish that a part will fail.

## Density search

The grid uses eight-node cubic elements with trilinear shape functions and eight Gauss points. A symmetric block sparse matrix couples three translations per node. A diagonally preconditioned conjugate gradient solver checks the relative equilibrium residual. The tolerance is 0.0005 during the search and 0.00001 for the final candidates, with a 5% allowance when checking the recomputed residual.

The density search uses solid isotropic material with penalization, often called SIMP. A cell with density ρ has stiffness multiplier 0.0001 + 0.9999 ρ³. Attachment cells stay solid during the search. A distance-weighted sensitivity filter and an optimality criteria update redistribute material. A bisection search sets the volume multiplier. The chart shows density-search compliance over the requested iteration count. The iteration limit does not guarantee convergence.

The filter averages over neighboring cells. A radius just over one cell gives almost no weight to neighbors. A wide radius can blur narrow connections. The app uses one eighth of the shortest grid dimension, clamped to 1.55–3 cells to include face diagonals and bound the cost of the filter. **Solver settings** shows the radius in millimeters. The physical radius can change when you change grids. Measure wall and gap sizes on the result. Smoothing supplies no minimum thickness guarantee.

## Curved surfaces

Auto evaluates Catmull-Rom, cubic B-spline, monotone cubic Bézier, cosine, and Gaussian reconstructions. These fit a scalar density field along each axis. They affect the final shape and its score. The density search itself uses voxel variables.

After ranking the candidates, Auto tries one refinement of the winner. It compares filtered strain energy per occupied volume against the global mean and shifts the density toward higher-energy regions. The step is bounded by the density search move limit of 0.18 and leaves contact cells solid. The trial targets 99.95% of the smaller of the target and the winner's volume to leave room for contour rounding. The app reconstructs the surface again and repeats the geometry and equilibrium checks. It keeps the trial only if compliance falls and volume stays at or below both limits and any movement limit still holds. A manually chosen curve skips this extra solve.

Each reconstruction uses two intervals per cell along each axis. Adjacent tetrahedra share intersection vertices. The solver adjusts the contour level to match the target volume, integrates the corresponding cut volumes, and rejects surfaces with more than 0.6% relative volume error. It checks triangle area, edge pairing, winding, positive signed volume, and a single connected surface. This conservative rule also rejects enclosed separate cavity shells.

The final solve scales each brick's stiffness linearly by the fraction of that brick inside the reconstructed solid. Empty bricks contribute zero. This estimates the response on the original grid. It can overestimate the contribution of thin, partially filled members. A body-fitted analysis of the final STL may rank close alternatives differently.

## Limits

- Import accepts binary or ASCII STL files up to 40 MiB. The app uses ray crossings at voxel centers and assumes a clean, closed input. It shifts the origin to the bounding box minimum. The longest axis sets cell size. Other dimensions round to whole cells. The triangulated contour sits slightly inside voxel boundaries.
- Grid resolution, filtering, and reconstruction can change hole sizes and attachment faces. Recheck mating dimensions. Importing a previously optimized part uses that part as a new design space.
- STL stores triangles without physical units, material, loads, or exact analytic curves. Interpret the output coordinates in millimeters.
- A local web worker runs the CPU solver. The grid limit is 160,000 cells. Memory and runtime increase with resolution. The limit does not guarantee that every device can finish every study.
- The app does not evaluate strength, stress limits, stability, fatigue, contact, dynamic loads, build direction, or printability. The in-app checks do not include a general self-intersection test. The separate Blender test checks the two supplied examples for intersections between nonadjacent triangles.
