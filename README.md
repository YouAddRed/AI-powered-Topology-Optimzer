# Forma 3D

[Open Forma 3D](https://forma-topology.pages.dev/) · [Compare strain energy before and after optimization](https://forma-topology.pages.dev/#energy-compare)

Forma 3D uses a 3D finite element solver to find stiff shapes within a material budget. Import a solid STL or start with a preset, compare five curved surfaces, and export the selected mesh. Your model stays in the browser.

![Strain energy on the original cantilever on the left and the optimized struts on the right](Preview.png)

## Run a study

Open **Forma3D.html** in a current desktop browser. The app runs locally. The HTML file includes the solver, viewer, and a completed example.

1. Choose a design space or click **Import STL**. Use one closed solid in millimeters. Inspect **Domain** to see the voxelized shape.
2. Set forces and supports on the model. Drag the part to orbit and scroll to zoom.
   - Select **Move F1** and click a surface on the original grid. The preview gives the contact coordinates in millimeters.
   - Choose **+ Force** and click each additional location. Each new force starts with the selected vector. All numbered forces act together. Choose **Done** or press Escape when finished.
   - Drag an orange dot to change its force in the current view. The arrow points from the dot toward the load patch. Rotate the part to edit from a different angle. For exact forces, enter signed X, Y and Z components in newtons under **Forces**. Select a row to change its magnitude or position. Use **×** to remove it.
   - Select **Fix points**. The first click replaces the preset support. Click again elsewhere to add another numbered blue support. Click a blue patch to remove it. Removing the last point restores the preset.
   - Use **Undo** to reverse a placement, removal or drag. Adjust **Patch diameter** under **Loads & supports** to resize all patches. Keep loads and supports apart.
   - The face and position sliders move the selected force. Changing dimensions or resolution projects each force onto its chosen face and resets picked supports. Check the new locations before running.
3. Open **Material** to choose approximate elastic properties or enter your own values in MPa.
4. Set **Material budget** to the percentage of the available volume to keep. Higher **Filter radius** values favor thicker members. **Auto** compares five curves and tests one adjustment to the winner. It keeps the change only if the surface passes the same checks and lowers compliance without using more material.
5. Start with **Quick · 24** or **Standard · 32**. Choose **Run optimization**. The stepped preview shows the evolving density. The solver then checks the curved surfaces. You can stop a run at any time.
6. Select **Compare** and drag the divider to reveal the original grid on the left and the optimized shape on the right. Both views rotate and zoom together. Use the arrow keys to move the divider and double-click it to recenter.
7. Turn on **Energy** and **Compare** in either order. Both shapes use one color scale under the same loads. Blue indicates low strain energy and red indicates high strain energy. Choose **Solid** to hide the colors or **Compare** again to hide the original. Select **Compare curves** to inspect the refinement, read the displacement along each force and save the JSON report.
8. Repeat at a higher resolution to check that important members remain connected. Select **Export STL** to save the selected solid. Export before changing settings. Edits clear the result.

Use the circular arrow next to **Study setup** to restore the example. While you rotate or zoom a dense result, the viewer displays a lighter preview. At rest, the viewer and STL export use the full mesh.

## Fix a rejected study

- **Separate solids on import**. Inspect the grid at a finer resolution. A coarse grid can erase thin struts. For example, use 32 or 48 cells for the included cantilever.
- **Overlapping load and support**. Move the load inward on its face, shrink the patch, or change the support.
- **Separate shells after reconstruction**. Choose Auto, increase the material budget, or try a different filter radius.
- **Forces cancel**. Equal and opposite loads on the same nodes can cancel completely. Move one patch to a different point to apply a couple.
- **Slow solve**. Reduce resolution or iterations. Selecting one curve reduces the final checks. The optional F1 side case adds a solve to each iteration. The numbered forces share one solve per iteration.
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
