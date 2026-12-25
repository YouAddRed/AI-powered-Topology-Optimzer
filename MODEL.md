# What Forma 3D calculates

The objective is the sum of compliance over one or two static load cases at a specified material budget. Each case contributes force dotted with displacement, in N·mm. Lower compliance means a stiffer response for the given forces. The result is a local design candidate. The search does not establish a global optimum.

## Loads and units

The model uses millimeters, newtons, and MPa. It assumes a homogeneous isotropic material, linear elasticity, and small displacements. The material presets are approximate examples.

Blue supports constrain all three translations at the nodes of each selected cell face. The solver divides the specified total force among the orange faces. Each face shares its load equally among its four nodes. Force and support patches cannot share a node. The optional side load acts on the same patch as a separate load case in +Y, or +X for a primary Y force.

A mouse pick records the visible cell and its outward face on the original voxel grid. Each patch grows across connected, exposed faces in that plane. A recess or gap can clip the patch. The coordinate readout identifies the selected face center. The arrow points to the centroid of the loaded faces. The position sliders instead target the nearest exposed patch from the selected side of the bounding box.

Patch diameter is a fraction of the shorter grid dimension in the plane of the face. The patch changes in whole cell increments. The study report stores picks in `config.points` as zero-based cell coordinates and signed axis labels. The first picked support replaces the preset. The first pick always covers at least one cell face.

The deflection readout is the primary case's force-weighted mean displacement along the force direction. It is not the maximum displacement of the part. The energy colors show relative strain energy per cell across the selected cases. The color scale clips the top half percent to keep the rest visible.

## Density search

The grid uses eight-node cubic elements with trilinear shape functions and eight Gauss points. A symmetric block sparse matrix couples three translations per node. A diagonally preconditioned conjugate gradient solver checks the relative equilibrium residual. The tolerance is 0.0005 during the search and 0.00001 for the final candidates, with a 5% allowance when checking the recomputed residual.

The density search uses solid isotropic material with penalization, often called SIMP. A cell with density ρ has stiffness multiplier 0.0001 + 0.9999 ρ³. Attachment cells stay solid during the search. A distance-weighted sensitivity filter and an optimality criteria update redistribute material. A bisection search sets the volume multiplier. The chart shows density-search compliance over the requested iteration count. The iteration limit does not guarantee convergence.

## Curved surfaces

Auto evaluates Catmull-Rom, cubic B-spline, monotone cubic Bézier, cosine, and Gaussian reconstructions. These fit a scalar density field along each axis. They affect the final shape and its score. The density search itself uses voxel variables.

Each reconstruction uses two intervals per cell along each axis. Adjacent tetrahedra share intersection vertices. The solver adjusts the contour level to match the material budget, integrates the corresponding cut volumes, and rejects surfaces with more than 0.6% relative volume error. It checks triangle area, edge pairing, winding, positive signed volume, and a single connected surface. This conservative rule also rejects enclosed separate cavity shells.

The final solve scales each brick's stiffness linearly by the fraction of that brick inside the reconstructed solid. Empty bricks contribute zero. This estimates the response on the original grid. It can overestimate the contribution of thin, partially filled members. A body-fitted analysis of the final STL may rank close alternatives differently. The app selects the passing candidate with the lowest computed compliance.

## Limits

- Import accepts binary or ASCII STL files up to 40 MiB. The app uses ray crossings at voxel centers and assumes a clean, closed input. It shifts the origin to the bounding box minimum. The longest axis sets cell size. Other dimensions round to whole cells. The triangulated contour sits slightly inside voxel boundaries.
- Grid resolution, filtering, and reconstruction can change hole sizes and attachment faces. Recheck mating dimensions. Importing a previously optimized part uses that part as a new design space.
- STL stores triangles without physical units, material, loads, or exact analytic curves. Interpret the output coordinates in millimeters.
- A local web worker runs the CPU solver. The grid limit is 160,000 cells. Memory and runtime increase with resolution. The limit does not guarantee that every device can finish every study.
- The app does not evaluate strength, stress limits, stability, fatigue, contact, dynamic loads, build direction, or printability. The in-app checks do not include a general self-intersection test. The separate Blender test checks the two supplied examples for intersections between nonadjacent triangles.
