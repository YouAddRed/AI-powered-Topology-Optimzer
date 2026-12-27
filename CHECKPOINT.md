# Forma release checkpoint

Resume with **adaptive refinement**. Start from current GitHub main. The previous baseline was b4abe97. The site is [Forma 3D](https://forma-topology.pages.dev/). Keep the [design rules](DESIGN.md), the 0.1% score band and the existing movement and material checks.

## What works

1. Grid check independently integrates the finished triangles at half pitch, transfers painted and fixed contacts and re-solves all load cases. Its maps and report compare the two grids. See [MODEL.md](MODEL.md#finer-grid-check).
2. Auto tries three thin-wall adjustments when needed. The optional strict wall rule rejects missing or failing samples. Print check flags possible islands at the chosen layer height and can suggest a better orientation among six axes.

## Next work in priority order

1. Prototype local refinement near contacts, thin connections and high energy differences. Use the uniform half-pitch check in `src/refined.js` and `src/verify.js` as the reference. Check interface compatibility, force and moment balance, strain energy, memory and solve time. The present verification limit is 20,000 starting cells. Keep the limit until the alternative passes these checks.
2. Continue manufacturing work on nozzle and material profiles, directional stiffness, additional orientation angles and slicer estimates. No print or physical load test has been performed.
3. Let people compare and export competing feasible designs with their own solved fields. Follow with surface refinement, workspace improvements and measured acceleration experiments.

Run the [numerical and browser checks](TESTING.md) before publishing. The app builds with `node build.cjs`. The public and offline copies should match byte for byte.
