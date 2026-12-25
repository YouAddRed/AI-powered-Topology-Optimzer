# Rebuild and verify Forma 3D

Run these commands in the project folder. Opening the finished HTML requires no build.

## Rebuild

Use a current Node.js runtime. No npm packages are required.

```text
node tests/sample.cjs
node build.cjs
```

The first command reruns the default study and replaces the cantilever example and cached density field. The second embeds all source files and the saved example in Forma3D.html. Run the first command again after changing the solver or default settings.

## Run numerical checks

```text
node tests/check.cjs
node tests/check.cjs presets
node tests/check.cjs fine
```

The default suite checks a stretched bar against its analytical solution, load scaling, an off-axis compliance derivative, five reconstructed volumes, STL round trips, and a two-load optimization. The preset checks also test a deliberately disconnected coarse import. The fine case runs a 64 × 16 × 20 bridge grid.

## Check the app and the example files

On Windows with Python 3.10 or later and Chrome installed, run the browser test. Set the CHROME environment variable if Chrome is outside its default installation folder.

```text
python tests/ui.py
```

The test opens a temporary profile, checks the example download against the supplied binary, imports it, cancels a run, solves a bridge, and confirms that an edit invalidates export. Screenshots go under FormaTests in the system temporary directory.

Run Blender in background mode to import the actual example files and check the triangles, edge orientation, vertex manifoldness, signed volumes, and nonadjacent triangle intersections.

```text
blender -b --factory-startup --python-exit-code 1 --python tests/mesh.py
```

The Cloudflare build uses the same HTML as the local app. Compare the two files after building.

```text
git diff --no-index -- Forma3D.html public/index.html
```
