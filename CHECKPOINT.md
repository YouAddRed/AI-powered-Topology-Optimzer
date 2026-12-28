# Forma release checkpoint

Resume from GitHub main. The baseline before cell selection and ribs was 31c192c. The live site is [Forma 3D](https://forma-topology.pages.dev/). Preserve the [design rules](DESIGN.md), the 0.1% Auto score band, fixed volume tolerance, movement limits and required wall rules.

## What works

1. **Grid check** offers full and adaptive solves up to 20,000 starting cells. Above that it uses adaptive refinement up to 64,000 starting cells, subject to matrix limits. The refined-region map shows where the solver added independent nodes. See [the model](MODEL.md#finer-grid-check) and [the benchmarks](TESTING.md#adaptive-grid-benchmark).
2. **Print & balance → Wall target → Filament lines** derives thickness from line width and count. One saved setup can reuse the settings and material on another part. **Print check** also takes custom X and Y tilt, updates contact, overhang, balance and possible islands, and exports the preview orientation.
3. **Why this shape? → Compare designs in 3D** reconstructs and solves up to two other feasible trials. Compare the fields on a shared scale and save the complete alternative STL. The original Auto selection stays fixed.
4. [Cells](https://forma-topology.pages.dev/#cells) selects whole exposed faces by click or rectangle, alongside paint and round contacts. Each force keeps its own total.
5. **Curved ribs** compares generated paths or a two-point CSV guide with the unbraced study. Growth into empty grid cells requires explicit permission. Inspect support reactions and use **Material change** to see what moved. The [bracket study](TESTING.md#bracket-study) checks the improvement on two finer grids.

## Next work in priority order

1. Add keep-out regions for holes and assembly clearances before broadening the rib search. The current setting opens empty space along a single path inside the grid box. Fixed and loaded faces stay exposed. Other holes can fill.
2. The current material model is isotropic. Start with an opt-in check of a selected print orientation using measured directional elastic data. Verify rotated test bars, shear, energy and the isotropic limit before using directional behavior in ranking. Keep the existing model when measurements are missing.
3. Compare the current example and its alternatives with slicer toolpaths and estimates. Check that wall gaps and support needs agree with the preview across axial and tilted exports. There has been no physical print or load test.
4. Extend grid comparisons to thin connections, imported parts and the largest studies. Investigate residual-based refinement for the optimization loop only after measuring movement, stress sensitivity, time and memory against full solves.
5. Continue surface refinement and workspace improvements. Prioritize reopening a study with its geometry, loads, supports and print settings intact.

Run the [numerical and browser checks](TESTING.md) before publishing. The app builds with `node build.cjs`. The public and offline copies should match byte for byte.
