# Forma 3D

A study compares ways to distribute material under a specified set of loads and supports.

## Language

**Starting part**

The closed shape available before any material is removed. It can be an imported STL or a preset.

**Design grid**

The small cubes used to approximate the **starting part** for analysis. A thin feature of the original can fall between cells.

**Contact**

An area where a force acts or a support holds the part fixed.

**Painted contact**

The part of the design grid covered by one force’s brush strokes. Each face carries a share of the total force based on how much of it is painted. Overlapping strokes count once.

**Cell selection**

One or more whole exposed faces sharing one total force equally. The selected faces may lie in separate groups.

**Reaction share**

The fraction of all fixed-node reaction magnitudes carried by one support group across the load cases. Supports that share a fixed node count together.

**Curved rib**

A proposed strip of material along a path between a support and a force. The solver checks whether it improves the design goal. Forma can generate the path, follow two CSV control points or reload a four-point path with both ends attached.

**Protected cells**

Empty cells surrounded by material in at least one grid slice. **Bridge open gaps** keeps them empty. A slot open to the edge may still fill.

**Load case**

A group of forces that act at the same time. The numbered forces share one case. An optional side force acts separately.

**Contact movement**

The average motion of a loaded **contact** along its force. The movement limit applies to the largest absolute value across **load cases**.

**Iteration**

One step of the material search. Its densities show how material is distributed at that step.

**Replay**

A short, interactive view of the material search after it finishes. It connects shapes from saved **iterations** and ends on the **selected design**.

**Analysis map**

A color view of a calculated quantity on the **starting part** or **selected design**. Both parts share one scale for that quantity.

**Candidate**

A curved shape checked for connectivity, volume and response to the loads.

**Selected design**

The **candidate** used for the maps and exported STL. Within 0.1% of the best tested goal score, Auto prefers a stable flat print position, passing wall samples, less steep surface area, then lower surface variation.

**Footprint**

The smallest convex outline enclosing every point touching the plane. It can span open space between separate feet. Flat contact area counts only the patches actually touching the plane.

**Balance margin**

The distance in millimeters from the projected center of mass to the nearest edge of the footprint. Positive is inside. Zero is on the edge. Negative means the part is expected to tip under its own weight.

**Overhang area**

Downward-facing surface past the chosen angle from vertical, excluding the first layer on the bed. It is measured in mm². A slicer determines how much support to generate.

**Surface variation**

An estimate of how abruptly a mesh changes direction. It adds the changes in the two face normals along each edge, weighted by edge length, and divides by surface area. Lower values indicate gentler turns at the grid scale.

**Strain energy**

Elastic energy stored under load, measured here in N·mm.

**Von Mises stress**

A measure of stress associated with distortion, measured in MPa. Uniform pressure alone contributes zero.

**Principal strain**

Relative extension or contraction along a direction with no shear. One microstrain is a change of one part per million.
