# Solving a 64-cell beam in the browser

## Optional coarse start

Run `python tests/solver-speed.py Forma3D.html --grid 64 --iterations 10 --coarse-start --runs 2` to compare both modes in the same build. In Chrome 159 the 29,696-cell beam took 12.74 and 12.47 seconds at full resolution. The coarse start took 10.70 and 12.16 seconds. Median time fell 9.3%. Movement rose from 0.007870 to 0.008136 mm at the same 40% target. Both residuals were below 0.000001. Two pairs on one machine are a smoke test. Full resolution remains the default.

The 64³ cube took 87.5 seconds for a separate five-iteration, one-curve solve. The Chrome renderer reached a peak working set of about 1,144 MiB. This is one process on a desktop. The larger budget requires explicit selection.

## Earlier kernel comparison

The median time for this study fell from **23.365 s to 14.231 s**. That saves 9.134 s per solve, or 39.1%. All ten solves returned the same data and wrote the same binary STL.

## What ran

The cantilever measured 144 × 36 × 66 mm. The 64 × 16 × 29 grid had 29,696 cells. The left end was fixed. The right end carried 200 N in the negative Z direction. Both builds ran ten density iterations, a 40% volume target, Cubic B-spline smoothing, the standard element, automatic filter radius and the same print checks. The comparison includes the original part, the optimized mesh and both sets of fields.

We ran one study at a time on Windows with an Intel Core i7-1165G7 and Chrome 159.0.8154.113. Each pair started with [the previous build](https://github.com/YouAddRed/forma-topology/tree/1b2d581). Each solve started a new worker. The timer ran from worker creation until receipt of the complete result. It excludes page load, initial grid setup, replay and verification hashes. The computer was also running desktop applications. Other processors, browsers, grid shapes and design settings will give different times.

| Pair | Previous (s) | Accelerated (s) |
| --- | ---: | ---: |
| 1 | 24.226 | 14.231 |
| 2 | 24.233 | 15.634 |
| 3 | 23.365 | 14.376 |
| 4 | 21.381 | 12.783 |
| 5 | 22.254 | 13.291 |

The fastest old run took longer than the slowest new run. No trials failed. The mesh had 254,904 triangles, load movement was 0.0078696334 mm and the relative residual was 9.78112 × 10⁻⁷. The test compared all returned arrays, including density, triangle positions and indices, replay frames, energy, stress and strain. It checked the numeric results and binary export separately.

STL SHA-256 `9fa62c32a28d723a061e3aee225be9b224c7dd6092cc93db43d5f931dd6f3b59`

## Auto search

One additional pair kept the 64-cell beam and the 40% volume target and switched the surface setting to Auto. The previous build took 82.034 s and the accelerated build took 49.692 s. Both tested 11 candidates, selected Catmull-Rom and returned the same 260,032 triangles, maps and search history. The load moved 0.007558961 mm and the relative residual was 9.87842 × 10⁻⁷. This single pair checks agreement across curves. The default stiffness-per-volume search can take longer because it tries multiple material targets.

Auto STL SHA-256 `929ad98f17f8e433bddaebf981b6c6fb91d2ac804cf2b5aff648b657fe036806`

## Larger grids

These two additional comparisons used one solve per build and five density iterations. Both pairs matched through STL export. They test the new grid choices on larger parts. Use the repeated beam test above for a speed estimate.

| Shape | Grid | Solid cells | Triangles | Previous (s) | Accelerated (s) | Movement (mm) | Relative residual |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 mm cube | 54 × 54 × 54 | 157,464 | 495,448 | 67.721 | 51.252 | 0.000514113 | 9.80 × 10⁻⁷ |
| [Block with a hole](../examples/Bore.stl) | 80 × 40 × 40 | 112,000 | 658,212 | 105.523 | 75.299 | 0.003598613 | 9.64 × 10⁻⁷ |

The benchmark supplied the same resolution to each worker directly. The earlier interface offered 48 and 64 cells on these parts before the next listed choice exceeded the limit. The cube can now use 42.4% more grid cells and the block can use 95.3% more. These are capacity gains. Choosing a finer grid will usually take longer than running the same build at a lower resolution.

## Why the time changed

A separate Node.js 24.24 CPU profile used the same beam with a fixed 1.55-cell filter radius. The earlier matrix product accounted for 75.8% of samples. The new WebAssembly product accounted for 63.2%. Both traces ran 12 equilibrium solves with 5,002 linear iterations in total and produced identical density and mesh bytes. The process peaks in those two diagnostic runs were 237 and 248 MiB respectively. We kept the 160,000-cell limit. The timed browser runs above used the normal automatic radius of 2 cells.

The worker compiles a small [WebAssembly kernel](../src/block.c) once. Each uniform-grid solver owns its matrix, search direction and product buffer. The product reads them in place. The same double-precision operations run in the same order. JavaScript still handles the convergence decision, the final force balance and all design choices. Adaptive checks use the JavaScript product, which also serves as the fallback when WebAssembly cannot start.

[Amir, Aage and Lazarov](https://orbit.dtu.dk/en/publications/on-multigrid-cg-for-efficient-topology-optimization/) describe how multigrid preconditioning can reduce analysis cost. [DTU’s high-resolution solver](https://www.topopt.mek.dtu.dk/Apps-and-software/Scalable-3D-Matrix-free-Matlab-code) combines multigrid with matrix-free element operations. Those approaches warrant a separate convergence study. Changing the linear iteration path can change a density update and the eventual surface. This release kept the existing algorithm so we could compare every byte.

## Repeat the comparison

Run these commands from the project root with the [browser test requirements](../TESTING.md). Choose an unused directory for the baseline. A mismatch, incomplete run or failed equilibrium check stops the test.

```powershell
git worktree add --detach ../forma-baseline 1b2d581
node build.cjs
node tests/block.cjs
python tests/solver-speed.py ../forma-baseline/Forma3D.html
python tests/solver-speed.py ../forma-baseline/Forma3D.html --part cube --grid 54 --iterations 5 --runs 1
python tests/solver-speed.py ../forma-baseline/Forma3D.html --part bore --grid 80 --iterations 5 --runs 1
python tests/solver-speed.py ../forma-baseline/Forma3D.html --auto --runs 1
```
