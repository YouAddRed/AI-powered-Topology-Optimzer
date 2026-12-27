# What Forma 3D calculates

Each static load case contributes force dotted with displacement, in N·mm. Forma sums this compliance over one or two load cases. Lower compliance means a stiffer response for the same forces. Which shape to keep depends on your goal.

## How the search chooses a shape

- **Best stiffness per volume** minimizes compliance times the fraction of the starting volume kept. For a fixed original volume and fixed loads, its reciprocal ranks stiffness per unit volume. This comparison only applies within one study.
- **Limit movement** picks the smallest measured volume whose largest absolute contact movement stays within the limit. If all candidates exceed it, the solver reports the smallest movement it found. The check covers the numbered forces acting together and the optional side case acting separately.
- **Keep a set percentage** selects the lowest compliance at one target volume. Surface reconstruction introduces a small volume tolerance.

The lower end of the search is the larger of 12% and the first whole percentage above the pinned cells’ share plus 1.2 percentage points. This leaves room for the density floor. The upper end is 80%. These are search limits. They imply no minimum safe amount of material.

Forma starts at the preset percentage or the lower limit, whichever is higher. It also tries the lower limit and targets 7, 19 and 32 percentage points above the start. The movement goal adds a 50-point step. Targets are capped at 80% and duplicates are skipped.

The solver runs the full density search once. For each full 12-point change in volume it adds an intermediate density update before fitting the new surface. Auto tries all five curves at every target, including when an earlier curve already passed. A manual curve selection tries only that curve. The finite set of targets can miss a better design between two percentages.

### How Auto balances performance and smoothness

Forma first finds the best score for the selected goal. A shape above a movement limit cannot qualify. If no shape passes, the refinement starts with the one that moved the least. The failure message includes valid adjustments in its minimum.

After refinement, Auto compares every passing shape within 1% of the best score. The allowed score is at most 1.01 times the best compliance, compliance times volume fraction, or measured volume fraction, depending on the goal. A fixed target still has to meet the original volume tolerance. Choosing a single curve skips this allowance and both refinements.

Within that group, the smallest surface variation wins. At each shared edge, Forma measures the difference between the two unit face normals, multiplies its length by the edge length, and sums these values over the mesh. Dividing by total surface area gives a value in 1/mm. A diagonal across a flat face contributes zero. This favors gentler changes in direction. It can also favor wider members and cannot guarantee a minimum thickness, surface finish or printability.

The JSON report records the starting fraction in `config.fraction`, each trial’s target in `results[].target`, the selected contour target in `fraction` and the measured volume share in `volumeFraction`. The zero-based `choice.bestIndex` and `choice.selectedIndex` refer to the best score and the exported shape in `results`. Their relative cost difference is `choice.penalty`. Each solved row includes `area` in mm² and `normalVariation` in 1/mm. The report converts cost back to stiffness when describing the trade-off.

## Loads and units

The model uses millimeters, newtons, and MPa. It assumes a homogeneous isotropic material, linear elasticity, and small displacements. The material presets are approximate examples.

Blue supports constrain all three translations at the nodes of each selected cell face. For each numbered force the solver splits its signed XYZ vector evenly across its orange faces. Each face shares its load equally among its four nodes. Forces add at shared nodes. All numbered forces act simultaneously. Opposing forces at different points can bend or twist the part even when the net force is zero. The solver rejects a case that cancels at every node and rejects loads that share nodes with a support.

The optional side case applies the selected fraction of F1's magnitude at F1 alone. It acts along +Y, or +X when the absolute Y component of F1 exceeds both other components. This case has its own equilibrium solve.

A mouse pick records the visible cell and its outward face on the original voxel grid. Each patch grows across connected, exposed faces in that plane. A recess or gap can clip the patch. The coordinate readout identifies the selected face center. The arrow points to the centroid of the loaded faces. The position sliders instead target the nearest exposed patch from the selected side of the bounding box.

Patch diameter is a fraction of the shorter grid dimension in the plane of the face. The patch changes in whole cell increments. The study report stores picks in `config.points` as zero-based cell coordinates and signed axis labels. The first picked support replaces the preset. The first pick always covers at least one cell face.

Dragging the dot at an arrow's tail changes the two components in the viewing plane and preserves the component pointing toward the camera, subject to rounding. Arrow lengths scale nonlinearly to keep the handles visible. Use the numbers for exact magnitudes.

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

## Density search

The grid uses eight-node cubic elements with trilinear shape functions and eight Gauss points. A symmetric block sparse matrix couples three translations per node. A diagonally preconditioned conjugate gradient solver checks the relative equilibrium residual. The tolerance is 0.0005 during the search and 0.00001 for the final candidates, with a 5% allowance when checking the recomputed residual.

The density search uses solid isotropic material with penalization, often called SIMP. A cell with density ρ has stiffness multiplier 0.0001 + 0.9999 ρ³. Attachment cells stay solid during the search. A distance-weighted sensitivity filter and an optimality criteria update redistribute material. A bisection search sets the volume multiplier. The chart shows density-search compliance over the requested iteration count. The iteration limit does not guarantee convergence.

The filter averages over neighboring cells. A radius just over one cell gives almost no weight to neighbors. A wide radius can blur narrow connections. The app uses one eighth of the shortest grid dimension, clamped to 1.55–3 cells to include face diagonals and bound the cost of the filter. **Solver settings** shows the radius in millimeters. The physical radius can change when you change grids. Measure wall and gap sizes on the result. Smoothing supplies no minimum thickness guarantee.

## Curved surfaces

Auto evaluates Catmull-Rom, cubic B-spline, monotone cubic Bézier, cosine, and Gaussian reconstructions. These fit a scalar density field along each axis. They affect the final shape and its score. The density search itself uses voxel variables.

Auto tests two adjustments. First it compares filtered strain energy per occupied volume against the global mean and shifts density toward higher-energy regions, with a move limit of 0.18. It then blends the current leader’s density with 30% of its filtered neighborhood average. Both steps leave the attachment cells solid. Each targets 99.95% of the smaller of the target and the leader’s volume to allow for contour rounding.

Each adjustment goes back through reconstruction, mesh validation and equilibrium. It must stay within the original volume tolerance and use no more material than the leader or target. The chosen goal determines its rank. For example, meeting a movement limit takes priority over lowering total compliance. If the smoothest qualifying option differs from the score leader, Forma reconstructs and solves it again for the displayed maps. This keeps memory use independent of the number of displacement fields the search tried.

Each reconstruction uses two intervals per cell along each axis. Adjacent tetrahedra share intersection vertices. The solver adjusts the contour level to match the target volume, integrates the corresponding cut volumes, and rejects surfaces with more than 0.6% relative volume error. It checks triangle area, edge pairing, winding, positive signed volume, and a single connected surface. This conservative rule also rejects enclosed separate cavity shells.

The final solve scales each brick's stiffness linearly by the fraction of that brick inside the reconstructed solid. Empty bricks contribute zero. This estimates the response on the original grid. It can overestimate the contribution of thin, partially filled members. A body-fitted analysis of the final STL may rank close alternatives differently.

## Limits

- Import accepts binary or ASCII STL files up to 40 MiB. The importer checks that each directed triangle edge has one opposite edge. It groups faces by shared edges, then checks which surfaces bound the same material along sampling rays before rounding to cells. This keeps separate parts from joining across narrow gaps and permits enclosed cavities sampled by the rays. An unresolved inner shell can require a finer grid. ASCII coordinates retain double precision through the origin shift. Use clean, closed geometry with consistent winding. It shifts the origin to the bounding box minimum. The longest axis sets cell size. Other dimensions round to whole cells. The triangulated contour sits slightly inside voxel boundaries.
- Grid resolution, filtering, and reconstruction can change hole sizes and attachment faces. Recheck mating dimensions. Importing a previously optimized part uses that part as a new design space.
- STL stores triangles without physical units, material, loads, or exact analytic curves. Interpret the output coordinates in millimeters.
- A local web worker runs the CPU solver. The grid limit is 160,000 cells. Memory and runtime increase with resolution. The limit does not guarantee that every device can finish every study.
- The app does not evaluate strength, stress limits, stability, fatigue, contact, dynamic loads, build direction, or printability. The in-app checks do not include a general self-intersection test. The separate Blender test checks the two supplied examples for intersections between nonadjacent triangles.
