# Keep playback separate from analysis

An iteration describes a distribution of material. The search can still change the volume, curve and density after the last iteration. Store a bounded sequence of density snapshots, then interpolate them for playback and end on the selected mesh.

Keep the original triangles so the first frame matches the imported part. Use the grid for picking contacts and solving the two endpoint designs. Only these solved endpoints have physical maps. Intermediate shapes help the eye follow the search and cannot be exported.

Saving a mesh at every step would tie memory to both the triangle count and the iteration count. Replaying the calculation would make someone who waited for a long solve wait again.
