# Forma 3D

[Open Forma 3D in your browser](https://forma-topology.pages.dev/)

Forma 3D uses a 3D finite element solver to find stiff shapes within a material budget. Import a solid STL or start with a preset, compare five curved surfaces, and export the selected mesh. Your model stays in the browser.

![A cantilever study showing the fixed face, applied load, and optimized struts](Preview.png)

## Run a study

Open **Forma3D.html** in a current desktop browser. The app runs locally. The HTML file includes the solver, viewer, and a completed example.

1. Choose a design space or click **Import STL**. Use one closed solid in millimeters. Inspect **Domain** to see the voxelized shape.
2. Set the force and supports on the model. Drag to orbit and scroll to zoom.
   - Select **Place force**. Hover over the original grid to preview the patch and its coordinates in millimeters. Click or tap to move the orange force. Set its magnitude and direction in **Loads & supports**.
   - Select **Fix points**. The first click replaces the preset support. Click again elsewhere to add another numbered blue support. Click a blue patch to remove it. Removing the last point restores the preset.
   - Use **Undo** to reverse a placement. Choose **Done** or press Escape to leave placement mode. Adjust **Patch diameter** to resize the picked patches. Keep force and support patches apart.
   - You can also choose a fixed region or adjust the load face and position sliders. These controls replace the corresponding picks. Changing the grid dimensions or resolution clears picked points.
3. Open **Material** to choose approximate elastic properties or enter your own values in MPa.
4. Set **Material budget** to the percentage of the available volume to keep. Higher **Filter radius** values favor thicker members. Keep **Curve search** on **Auto** for a comparison of five alternatives.
5. Start with **Quick · 24** or **Standard · 32**. Choose **Run optimization**. The stepped preview shows the evolving density. The solver then checks the curved surfaces. You can stop a run at any time.
6. Select **Compare** and drag the divider to reveal the original grid on the left and the optimized shape on the right. Both views rotate and zoom together. Use the arrow keys to move the divider and double-click it to recenter.
7. Check **Energy** for concentrations of strain energy. Select **Compare curves** to see the estimated compliance and save the JSON report.
8. Repeat at a higher resolution to check that important members remain connected. Select **Export STL** to save the selected solid. Export before changing settings. Edits clear the result.

Use the circular arrow next to **Study setup** to restore the example. While you rotate or zoom a dense result, the viewer displays a lighter preview. At rest, the viewer and STL export use the full mesh.

## Fix a rejected study

- **Separate solids on import**. Inspect the grid at a finer resolution. A coarse grid can erase thin struts. For example, use 32 or 48 cells for the included cantilever.
- **Overlapping load and support**. Move the load inward on its face, shrink the patch, or change the support.
- **Separate shells after reconstruction**. Choose Auto, increase the material budget, or try a different filter radius.
- **Slow solve**. Reduce resolution or iterations. Selecting one curve reduces the final checks. A second load case adds a solve to each iteration.
- **Grid exceeds 160,000 cells**. Reduce resolution. A nearly cubic design uses more cells than a long beam at the same resolution.

## Deploy to Cloudflare Pages

The [live site](https://forma-topology.pages.dev/) uses [Pages Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/). To update it, run `node build.cjs` and upload the generated `public` folder as a new production deployment in the `forma-topology` project. Pushing to GitHub alone leaves the live version unchanged.

To deploy a separate copy with [Cloudflare Pages Git integration](https://developers.cloudflare.com/pages/get-started/git-integration/), use these settings.

| Setting | Value |
| --- | --- |
| Production branch | `main` |
| Framework preset | None |
| Build command | `node build.cjs` |
| Build output directory | `public` |

## Files

- [Cantilever STL](examples/Cantilever.stl) and [study report](examples/Cantilever.json)
- [Bridge STL](examples/Bridge.stl) and [study report](examples/Bridge.json)
- [Model assumptions and limitations](MODEL.md)
- [Rebuild and verification instructions](TESTING.md)

Treat results as design candidates. Check the final geometry, material, supports, and loading independently before physical use.
