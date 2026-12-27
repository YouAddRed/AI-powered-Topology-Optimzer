# Forma 3D

[Open Forma 3D](https://forma-topology.pages.dev/) · [Watch the beam change](https://forma-topology.pages.dev/#replay) · [Energy](https://forma-topology.pages.dev/#energy-compare) · [Stress](https://forma-topology.pages.dev/#stress-compare) · [Strain](https://forma-topology.pages.dev/#strain-compare)

Where can you take material out of a part, and how much more will it move? Place forces and supports on a solid, then compare several lighter versions under the same loads. The 3D finite element solver runs in your browser. Your model stays there too.

## Watch a finished study

The original part stays in view during a run. Once the solver selects a design, a short replay shows how material moved through the search. Pause it, drag the timeline, or rotate the part. Choose **Skip** or press Escape to see the finished design. Use **Replay** to watch it again. With reduced motion enabled, playback waits for you to start it.

The intermediate shapes are visual approximations. **Export STL** always saves the selected design. Choose **Compare** with **Energy**, **Stress**, or **Strain** to inspect the two solved shapes on a shared scale.

## Choose a design goal

- **Best stiffness per volume** is the starting point. Forma compares how much stiffness you get per cubic centimeter at several amounts of material.
- **Limit movement** takes a distance in millimeters. The search starts with the lightest tested shape that meets it. Forma checks the average movement of each loaded patch along its force, including the separate side case if enabled. If none passes, the app reports the smallest movement it found and leaves export off.
- **Keep a set percentage** is useful when you have a volume allowance. Pick a whole percentage up to 80%. The minimum starts at 12% and rises when the contacts take up more space.

**Auto** checks all five curves at each target. It takes longer, especially on fine grids. When designs score within 1% of the best, Forma favors a smoother contour. A movement limit still holds, and fixed volume keeps its original tolerance. To skip the trade-off, choose a specific curve under **Solver settings**.

Open **Why this shape?** to compare the actual volumes and movements, see skipped trials and save the study as JSON. These are estimates for the tested designs. A point elsewhere on the part can move farther.

![Strain energy on the original cantilever on the left and the optimized struts on the right](Preview.png)

## Run a study

Open **Forma3D.html** in a current desktop browser. The app runs locally. The HTML file includes the solver, viewer, and a completed example.

1. Choose a design space or click **Import STL**. Use one closed solid in millimeters. Use **Original** to inspect the input, then **Move F1** to see the grid used for placement.
2. Set forces and supports on the model. Drag the part to orbit and scroll to zoom.
   - Select **Move F1** and click a surface on the original grid. The preview gives the contact coordinates in millimeters.
   - Choose **+ Force** and click each additional location. Each new force starts with the selected vector. All numbered forces act together. Choose **Done** or press Escape when finished.
   - Drag an orange dot to change its force in the current view. The arrow points from the dot toward the load patch. Rotate the part to edit from a different angle. For exact forces, enter signed X, Y and Z components in newtons under **Applied forces**. Select a row to change its magnitude or position. Use **×** to remove it.
   - Select **Fix points**. The first click replaces the preset support. Click again elsewhere to add another numbered blue support. Click a blue patch to remove it. Removing the last point restores the preset.
   - Use **Undo** to reverse a placement, removal or drag. Adjust **Contact diameter** under **Supports & contacts** to resize all patches. Keep loads and supports apart.
   - The face and position sliders move the selected force. Changing dimensions or resolution projects each force onto its chosen face and resets picked supports. Check the new locations before running.
3. Open **Material** to choose approximate elastic properties or enter your own values in MPa.
4. Pick a **Design goal**. For a first run, try a 24 or 32 cell grid. **Solver settings** shows the smoothing radius in millimeters. It follows the part size and grid spacing. Measure thin walls on the finished shape separately.
5. Choose **Run optimization**. Track the iteration count and compliance while the solver works. After the iterations, watch the counter as Forma checks each curve and tests two adjustments. You can stop a run at any time.
6. Select **Compare** and drag the divider to reveal the original grid on the left and the optimized shape on the right. Both views rotate and zoom together. Use the arrow keys to move the divider and double-click it to recenter.
7. Choose **Energy** for strain energy per cell, **Stress** for von Mises stress, or **Strain** for the largest absolute principal strain. Red marks the top of the display scale. **Auto** checks all five curves at each target. It takes longer, especially on fine grids. When designs score within 1% of the best, Forma favors a smoother contour. A movement limit still holds, and fixed volume keeps its original tolerance. To skip the trade-off, choose a specific curve under **Solver settings**.

Open **Why this shape?** for the values before and after optimization.
8. Repeat at a higher resolution to check that important members remain connected. Select **Export STL** to save the selected solid. Export before changing settings. Edits clear the result.

Use the circular arrow next to **Set up your part** to restore the example. While you rotate or zoom a dense result, the viewer displays a lighter preview. At rest, the viewer and STL export use the full mesh.

## Fix a rejected study

- **Separate solids on import**. Inspect the grid at a finer resolution. A coarse grid can erase thin struts. For example, use 32 or 48 cells for the included cantilever.
- **Overlapping load and support**. Move the load inward on its face, shrink the patch, or change the support.
- **Separate shells after reconstruction**. Choose **Auto · five curves**, use a finer grid or increase the percentage you keep.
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
- [Bridge STL](examples/Bridge.stl) and [earlier fixed-volume report](examples/Bridge.json)
- [Model assumptions and limitations](MODEL.md)
- [What the terms mean](GLOSSARY.md)
- [Solver audit](AUDIT.md) and [replay design decision](docs/adr/0001-study-replay.md)
- [Rebuild and verification instructions](TESTING.md)

Treat results as design candidates. Check the final geometry, material, supports, and loading independently before physical use.
