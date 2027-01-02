# Forma 3D

[Open Forma 3D](https://forma-topology.pages.dev/) · [Inspect the print](https://forma-topology.pages.dev/#print-check) · [Watch the beam change](https://forma-topology.pages.dev/#replay) · [Energy](https://forma-topology.pages.dev/#energy-compare) · [Stress](https://forma-topology.pages.dev/#stress-compare) · [Strain](https://forma-topology.pages.dev/#strain-compare)

Where can you take material out of a part, and how much more will it move? Place forces and supports on a solid, then compare several lighter versions under the same loads. The 3D finite element solver runs in your browser. Your model stays there too.

### Which checks should I run?

- **Start grid → Coarse, then refine** uses larger cells for the first half of the search. Final surfaces still solve at the selected resolution. Keep the full search for comparisons where a small change in stiffness matters.
- **Print & balance → Layer support** becomes available when you pick a print direction. **Shape each layer** limits material above unsupported cells. Check the final overhangs too. Rounding and protected contacts can leave areas that need support.
- **Print & balance → Wall check → Require a minimum** rejects thin samples and short spans between near-opposite faces. If a 1.2 mm wall printed at 1.1 mm, enter 0.1 in **Measured loss** to check for 1.3 mm in the model. This is the total shortfall across the wall. **Test three shapes** applies the same check to thinner and thicker versions and solves them under load. Check tips, corners and layers in your slicer.
- **Material → Stiffness → By print direction** uses measured stiffness along and across layers. Supply the through-thickness modulus, shear modulus and Poisson’s ratio, then choose a print direction. After solving, **Compare print axes** recalculates movement and layer stresses for X, Y and Z on the same shape. Opening and shear strengths are optional. For an isotropic ductile solid you can instead enter a yield strength.

See the [23-item audit](AUDIT.md) for evidence and remaining gaps.

## Keep a copy of your work

**Studies** keeps the last four solved runs in the current tab. Click one to bring back the geometry, settings and maps. For a portable copy, choose **Save study**. The JSON includes the setup and any imported STL coordinates. Use **Open JSON** to restore it, then run the solver again.

To resume after a reload, open **Studies** and select **Turn on recovery** before you run. **Restore setup** brings back the interrupted run's inputs. **Restore result** opens the last completed shape and maps. Recovery does not resume a solver halfway through an iteration. Anyone using this browser profile can reopen the saved part. **Forget and turn off** removes the local copies. Clearing site data also removes them.

A report from **Why this shape?** has measurements and settings. To reopen an imported part from a report, load the original STL first. New reports saved offline or on the live site check its triangle coordinates. Older reports may lack enough information to identify the part, so check your dimensions and contacts before running.

## Protect a hole, pad or gap

Open **Keep solid or empty → Add region**. Draw a rectangle on a slice or type the limits in millimeters. For a through hole, choose an axis, click its center and set the diameter. Add a wall around it if needed. Check the highlighted cells and counts before applying.

A solid region protects existing material. A clearance also blocks new ribs. A cell that intersects the bore is left empty, so a coarse grid can enlarge a hole. These are whole-cell constraints. Inspect the exported part for rounded corners and measure critical dimensions separately.

If a surface needs to fit another part, import the STL and open **Keep solid or empty → Mating faces**. Set the backing depth, then choose **Preview detected features**. Rotate the part to check the highlighted bore, countersink or flat pad before adding it. Browsing leaves the current result intact. Adding a feature changes the study and clears the result.

The preview scans up to 50,000 triangles and lists up to 32 candidates. It skips ambiguous blends and can miss a feature. For manual selection, choose **Flat face** for a pad or the four walls of [Bore.stl](examples/Bore.stl), or **Curved wall** for a round bore or seat. Choose **Pick mating faces** and click the surface.

Check the green area from both sides. A curved selection follows connected triangles across turns up to 30°, so a fillet can carry it onto another face. Click the green area again to remove it. At export, Forma restores the selected surfaces inside the source and checks each plane. [See the measured fit](tests/PRINT-FIT.md#protecting-the-curved-walls). Check critical clearances on a print too.

## Choose where a force acts

[Open the beam in Cells mode](https://forma-topology.pages.dev/#cells). Click one exposed face or drag from corner to corner across a flat surface. Start on a selected face to remove a rectangle. Repeat to add separate patches. Each selected face carries an equal share of the force.

![Two groups of orange cells sharing one 200 N force](Cell-selection.png)

[Open the beam with the brush ready](https://forma-topology.pages.dev/#paint). Drag across the beam where a load touches it. The first stroke replaces the original contact. Keep drawing to extend the area, or choose **Erase** to trim it. The readout shows how much surface you covered in mm².

A 200 N force still totals 200 N if you paint a wider strip. Each covered grid face gets a share proportional to the area you painted. Going over the same spot twice has no extra effect. For another force with its own direction and magnitude, choose **Done**, then **+ Force** and drag again.

![Two painted forces on the front and top of the beam](Force-paint.png)

### Test a twist, pressure or the part’s own weight

Under **Supports & contacts**, pick a flat patch for F1. Enter pressure in MPa to push inward or torque in N·mm to twist around the patch center. Positive torque follows the right-hand rule about the outward normal. Under **Print & balance**, enter solid density and choose the axis that points down for **Self-weight**. Each of these loads runs as a separate case. A single case does not predict their combined effect.

For matching left and right halves, choose **Solver settings → Mirror material** and select the axis across the part. The stock and clearances must match on the grid. The loads stay in place. Check the final dimensions after trimming to an asymmetric STL.

## Try a rib between a support and a load

Open **Why this shape?** after a run with several supports. The reaction shares show which supports do most of the work under your loads. A lightly loaded support may still be important.

Choose **Curved ribs**, then **Generate curves** and run again. Forma tries different paths and thicknesses, starting at the support with the smallest reaction share. A fixed percentage makes the rib use material from elsewhere. With the other goals, **Extra volume** caps the increase over the unbraced design. Start at 0% to redistribute only.

For an imported STL, ribs stay inside the original grid cells by default. Choose **Bridge open gaps** to let ribs grow around the part while protecting holes detected in grid slices. **Allow filling holes** also opens those cells. Check clearances before printing. Open slots and features smaller than a grid cell can still close.

Try the [bracket STL](examples/Bracket.stl) with the [sample guide](examples/Rib-guide.csv). Choose **Use CSV guide** to set two control points in millimeters. Forma sets the ends at a support and a load. Use **Save rib guide** in **Why this shape?** to keep the full path. The first and last rows keep the rib attached to the same cells. Edit the two middle rows to steer it.

In this [two-support example](TESTING.md#bracket-study), a rib brought predicted movement down from 0.00905 to 0.00268 mm at the same 40% volume target. Open **Compare designs in 3D** and choose **Material change** to see where each shape uses more material.

![The warm part of the bracket shows material moved into the new rib](Rib-comparison.png)

## Compare two designs under the same loads

Open **Why this shape? → Compare designs in 3D** when a study has several passing designs. Drag the divider to see where they differ. Compare energy, stress or strain on the same scale. Save an alternative as STL or 3MF without replacing your selected shape. If you trim it to the source STL, Forma rechecks the loads before saving. The maps still show the shape before trimming.

**Lightest** uses the least material. **Stiffest** has the lowest work under the specified loads. **Balanced** minimizes work times volume. **Print-friendly** ranks shapes with wall samples and a positive balance margin by thin spots, overhang and smoothness. One shape can earn several labels. A rib study also keeps a braced or unbraced comparison when possible. The saved beam still has its original two alternatives. Auto’s 0.1% selection allowance is unchanged.

![Comparing the selected beam with another solved surface](Compare-designs.png)

## Check a finished shape on a finer grid

Choose **Grid check** to solve the selected mesh again under the same loads. Forma starts with the full check through 2,048 starting cells, or through 20,000 if you set a movement limit. Other designs start with the adaptive check. Up to 20,000 starting cells you can switch between the full half-width grid and an adaptive check. For larger designs, Forma runs the adaptive check up to 64,000 starting cells, subject to memory limits. Close the window to stop. Your STL stays the same.

Choose **Check high detail** to spend more work near strained regions. It can use almost as many elements as a full check. On [six test parts](tests/DETAIL-RESULTS.md), its movement estimates differed from the full grid by at most 0.0711%. Other parts can differ more. This check does not change the optimization or STL.

Choose **Check bending** to see how the part moves when the edges of larger cells can bend. This keeps more freedom around thin cuts. It uses fewer independent nodes than a full grid on our [13 test cases](tests/DETAIL-RESULTS.md#bending-and-peak-locations), but it can take longer than high detail. All checks leave the shape and loads alone.

Choose **Refined regions** to see where the adaptive checks added detail in blue. Rotate **Energy change** to locate sensitive areas. If you also run the full check, the window compares movement estimates. **Why this shape? → What was checked** shows mass, movement, peak stress, load paths and print warnings, along with changes for each grid. With a yield strength for an isotropic material, the report flags each grid or trimmed shape that exceeds that value. A local peak can change sharply even when movement is almost unchanged. Its export summary refers to the last design saved from the Export dialog. Print and alternative downloads are separate.

To find the highest stress, switch between **Show finer peak** and **Show design peak**. The marker follows the cell as you rotate the part. Check its position, how much material fills that cell and the average around it. On the saved beam the peak moved nearly 80 mm between grids. The mean around the clamp barely changed. The [three-grid comparison](tests/DETAIL-RESULTS.md#bending-and-peak-locations) explains why the peak still matters. See [how this works](MODEL.md#finer-grid-check).

![Grid check on the saved cantilever](Grid-check.png)

[See the locally refined regions](Adaptive.png) · [Compare timings and movement](TESTING.md#adaptive-grid-benchmark)

## Can the part stand up? How should it print?

- Under **Print & balance → Wall target**, choose **Filament lines**. Two 0.67 mm lines give a 1.34 mm target. Use your slicer’s line width if you know it. A blank width uses nozzle diameter as a rough estimate. **Save setup** keeps one setup, including the current elastic properties, in this browser. Choose **Use saved setup** on another part. Optional density estimates the mass of the solid model.
- Under **Print & balance**, choose **Require all to pass** if any thin wall sample should rule out a shape. Auto can try three adjustments around thin areas. Samples can miss small features.
- In **Print check**, set the layer height. Red marks possible islands. If a balanced direction gives fewer starts, try it with one click. Confirm the actual toolpath in your slicer.

[Open the print check](https://forma-topology.pages.dev/#print-check) and switch from **+X up** to **+Z up**. On the example beam, the orange area grows from 415 to 4,429 mm² at 45°. That area tells you where to inspect the layers. A slicer may bridge some of it. Support volume depends on the print settings.

In a [Bambu Studio comparison](TESTING.md#slicing-the-cantilever), an earlier version of the beam took an estimated 63.65 g of PLA upright and 50.03 g with +X up. Both orientations still needed supports at those settings.

- If the part has to stand on its own, set **Print & balance → In use → Freestanding** before solving. Forma keeps the lowest occupied layer and requires a flat base with the center of mass inside the footprint when +Z points up. Use **Mounted** for parts that rely on fasteners. Either way, the blue fixed supports still describe the structural calculation.
- Set an angle from vertical and a wall target for your printer. The starting values are 45° and 1.2 mm. Open **Print check** after the run and drag the part to look underneath. Blue shows bed contact, orange shows steep undersides and pink marks faces with thin samples.
- Compare the two dots. One shows the projected center of mass in the print position. The other shows it upright. The check assumes a rigid, uniformly dense solid on a level surface under its own weight. A push, a payload or uneven infill can change the result.
- Try an angle in **Print check**. Tilt around the bed’s X axis first, then Y. Contact, balance, overhang and possible islands follow the preview. Changing sides clears both angles. This does not change the load study.
- **Save print STL** places the selected orientation on the bed at Z = 0. **Export** saves STL or 3MF in study coordinates. The 3MF includes millimeter units. Neither adds supports. Inspect the toolpaths for missing walls, bridges, adhesion and clearance before printing.

![Print preview with the projected center of mass on the print bed and in the upright position](Print-check.png)

## Watch a finished study

The original part stays in view during a run. Once the solver selects a design, a short replay shows how material moved through the search. Pause it, drag the timeline, or rotate the part. Choose **Skip** or press Escape to see the finished design. Use **Replay** to watch it again. With reduced motion enabled, playback waits for you to start it.

The intermediate shapes are visual approximations. **Export** uses the selected final design even when you pause on an earlier frame. Choose **Compare** with **Energy**, **Stress**, or **Strain** to inspect the two solved shapes on a shared scale.

## Fine grids and print direction

**Grid** counts cells along the longest dimension. Start at 24 or 32 to place the contacts. A 100 mm cube at 80 cells has a 1.25 mm pitch. A long narrow part can reach 128 cells within the same budget. The grid readout counts the whole box, including empty space around the part.

**Solver settings → Solver** defaults to Auto for new studies. It switches to multigrid at 48 cells along the longest dimension. Multigrid uses successively smaller systems to correct the fine-grid solution. The final force balance is always checked on the selected grid. The search can settle on a slightly different shape. Choose Standard to use less memory or repeat a previous study. Older saved studies open with Standard.

STL imports can be stopped while the mesh is checked. The file limit is 80 MiB for binary STL and 40 MiB for ASCII. Save a study before changing models. The [audit](AUDIT.md) explains the timing and wall tests.

At 48 cells and above, Forma checks whether the part, supports and every load mirror across a center plane. If they do, it searches one half or quarter and checks each finished design on the whole grid. A painted force on just one side can rule out that shortcut.

Auto can try reshaping the part for two print directions. Open **Why this shape?** to see the score gap, suggested print direction and steep surface area for each trial. Smaller areas can still need supports. Check the layers in your slicer.

## Choose a design goal

- **Best stiffness per volume** is the starting point. Forma compares how much stiffness you get per cubic centimeter at several amounts of material.
- **Limit movement** takes a distance in millimeters. The search starts with the lightest tested shape that meets it. Forma checks the average movement of each loaded patch along its force, including the separate side case if enabled. If none passes, the app reports the smallest movement it found and leaves export off.
- **Keep a set percentage** is useful when you have a volume allowance. Pick a whole percentage up to 80%. The minimum starts at 12% and rises when the contacts take up more space.

**Auto** checks all five curves at each target. For stiffness per volume, it tests up to two extra amounts near the leading design. Lighter parts can move farther. Set a movement limit to search for the lightest passing shape. It tries two sizes of material and smoothing adjustments, then checks how the part could change for printing. These extra solves can take longer.

Only designs within **0.1% of the best tested score** can win on print quality or smoothness. The movement limit stays strict. The finished mesh can use up to the target amount of material and must come within 0.02% of it. Choose a specific curve in **Solver settings** to skip the extra trials and use the best passing score for that curve.

## Run a study

Open **Forma3D.html** in a current desktop browser. The app runs locally. The HTML file includes the solver, viewer, and a completed example.

1. Choose a design space or click **Import STL**. Choose **mm** or **inches** and check the dimensions. Forma needs one closed solid. Review reversed faces or a single missing triangle in the preview. Forma offers a patch only for a flat, axis-aligned exterior face that passes the shell checks. Use a modeler for larger gaps or separate bodies. Use **Original** to inspect the input. The diagonal arrows beside the zoom controls expand the model. Press Escape to bring the panels back.
2. Set forces and supports on the model. Drag the part to orbit and scroll to zoom.
   - Choose **Cells** to pick whole faces. Switching from paint to cells replaces the painted area on the first pick. Use **Undo** to get it back.
   - Choose **Paint F1** and drag with a mouse or finger. The brush size is in screen pixels. Zoom in for finer work. Drag on the background or hold Shift and drag to rotate while painting.
   - Use **Move F1** to replace a painted area with a single round contact. On imported parts, **Move F1** and **Fix points** pick a triangle on the original STL. The saved point stays in millimeters. Check which faces the grid puts under the contact, especially inside a hole.
   - Choose **+ Force** and drag to paint another load or click for a round contact. It starts with the selected force vector. Numbered forces act together by default. Choose **One at a time** for up to eight independent loads. **Vary F1 direction** adds two cases at the same magnitude, tilted toward and away from the displayed axis. Choose **Done** or press Escape to leave the tool.
   - Follow the arrow from the ring at the center of the load. Looking along its length, a dot means the force points toward you and a cross means it points away. Rotate the part if the label says **back**. The signed axes and total in newtons stay the same as the view changes. A load spread over separate patches can have its center in the gap between them.
   - Drag a label to change the force, or enter exact X, Y and Z components in newtons under **Applied forces**. Select a row to edit that force or use **×** to remove it.
   - Select **Fix points**. The first click replaces the preset support. Click again elsewhere to add another numbered blue support. Click a blue patch to remove it. Removing the last point restores the preset.
   - Use **Undo** to reverse a stroke, placement, removal or drag. **Point diameter** under **Supports & contacts** sizes round contacts and picked supports. Keep forces away from fixed points.
   - Changing resolution keeps the original position in millimeters for each point you picked. A load or support needs a nearby exposed face facing the same way on the new grid. Check the preview before running, especially for painted and whole-cell patches. A different part or new dimensions can reset picks.
3. Open **Material** to choose approximate elastic properties or enter your own values in MPa.
4. Pick a **Design goal**. For a first run, try a 24 or 32 cell grid. **Solver settings** shows the smoothing radius in millimeters. It follows the part size and grid spacing. Measure thin walls on the finished shape separately.
5. Choose **Mounted** or **Freestanding** in **Print & balance**, then click **Run optimization**. Track the iteration count and compliance while the solver works. You can stop a run at any time.
6. Select **Compare** and drag the divider to reveal the original grid on the left and the optimized shape on the right. Both views rotate and zoom together. Use the arrow keys to move the divider and double-click it to recenter.
7. Choose **Energy** for strain energy per cell, **Stress** for von Mises stress, or **Strain** for the largest absolute principal strain. Red marks the top of the display scale. Open **Why this shape?** for the values before and after optimization.
8. Open **Print check**. Compare orientations and check any highlighted faces. Repeat at a higher resolution to check that important members stay connected. If you edit a setting, choose **Studies** to recover a recent solve. Save the study to keep it after closing the tab.

Use the circular arrow next to **Set up your part** to restore the example. While you rotate or zoom a dense result, the viewer displays a lighter preview. At rest, the viewer and STL export use the full mesh.

## Check the part before printing

The analysis assumes solid, uniform material. A slicer with 15% infill puts a shell around a different internal structure. The predicted movement, stress and mass can change. The optional **Yield strength** field estimates a factor against first yield for a ductile, isotropic solid. It does not cover layer separation, buckling or fatigue. Forma does not certify parts for safety-critical use.

For a slender beam, try **Solver settings → Element → Bending enhanced**. Compare movement on two grids. **Stop when stable** can shorten the density search. The timer estimates the current phase once it has enough completed steps. Shape checks and the final load analysis have their own progress messages.

For an imported part, **Export → Boundary → Intersect with STL** removes material outside the source, including stock in holes and external ribs. Forma restores backing on the flat faces and curved walls you select. The maps show the design before trimming. Export rechecks the cut shape under the original loads at the design resolution. Review the updated movement and peak stress. Missing contacts, disconnected parts and a failed movement limit block the download. Features smaller than a cell can still be missed.

See the [23-item review](AUDIT.md) for the beam and slicer results and the [checkpoint](CHECKPOINT.md) for remaining work.

## Fix a rejected study

When the study is blocked, look above **Run optimization**. Each suggested change shows the old value and the proposed one. Select a row to edit that setting yourself. **Auto-fix** applies the changes together. **Fix & run** also starts the solver. **Undo fix** restores the previous setup until you make a new edit. If the solver is still running, Undo stops it first.

If a surface splits, the orange rings mark points on two separate shells. With a fixed volume target, you can also test more material after a split or a failed wall check. Forma tries the lower percentage first and keeps your loads, supports and required thickness. You can review a passing design before you accept it, then undo the change. A trial can miss a lighter solution.

For filament printing, check **Wall target** against the line width in your slicer. Forma warns if a manual target is narrower than one line. [Ten slice tests](tests/PRINT-FIT.md) show where thin ribs vanished and how closely protected bores and seats matched the source STL.

Try the cantilever with **Design goal → Keep a set percentage** and enter 1%. Forma finds the lowest whole percentage that fits the contacts and protected material on this grid. It can also recover a valid earlier force, choose a grid the part fits, adjust a round contact, or replace a missing CSV guide with generated curves.

Check the proposed loading conditions before accepting. A force positioned with the face and percentage controls can move to avoid a support or a cancelling force. Picked points stay anchored. Forma will ask you to place a contact when there's no defensible match. It keeps protected regions and printer line settings intact.

If a solve misses its movement limit, Forma may offer a tested design at a higher limit. Accepting it reuses the solved maps. A lower manual wall target requires another solve, even after the previous mesh passes a fresh sample check. Only accept these changes if the revised requirements suit the real part. **Why this shape?** and the JSON report record the changes on that run.

### When to edit the model yourself

- **Separate solids on import**. Inspect the grid at a finer resolution. A coarse grid can erase thin struts. For example, use 32 or 48 cells for the included cantilever.
- **Overlapping load and support**. Move the load inward on its face, shrink the patch, or change the support.
- **Separate shells after reconstruction**. Choose **Auto · five curves**, use a finer grid or increase the percentage you keep.
- **Forces cancel**. Equal and opposite loads on the same nodes can cancel completely. Move one patch to a different point to apply a couple.
- **Slow solve**. Start with a draft grid to check placement. Choosing one curve reduces the final checks. The optional F1 side case adds a solve to each iteration. Independent forces and direction variations cost an extra solve per case. The [solver benchmark](tests/SOLVER-SPEED.md) compares identical studies with and without WebAssembly acceleration.
- **Grid budget exceeded**. Start with a coarser grid. The 160,000 cell default fits a 54³ cube. For a cube, choose **Desktop** for up to 64³ cells or **High memory** for up to 84³ (592,704 cells). The grid estimate shows how much memory the stiffness values alone can take. Allow extra room for loads, replay and STL export. A large solve can use several gigabytes. The separate adaptive check still needs a starting grid with 64,000 cells or fewer.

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
- [Block with a through-hole](examples/Bore.stl) for testing rib clearance
- [Bracket STL](examples/Bracket.stl) and [Bézier control points](examples/Rib-guide.csv)
- [Optimized bracket STL](examples/Braced.stl), [selected rib guide](examples/Braced.csv) and [two-support report](examples/Braced.json)
- [Bridge STL](examples/Bridge.stl) and [earlier fixed-volume report](examples/Bridge.json)
- [Model assumptions and limitations](MODEL.md)
- [What the terms mean](GLOSSARY.md)
- [Solver audit](AUDIT.md) and [replay design decision](docs/adr/0001-study-replay.md)
- [Release checkpoint and next steps](CHECKPOINT.md)
- [Workspace design rules](DESIGN.md)
- [Rebuild and verification instructions](TESTING.md)

Treat results as design candidates. Check the final geometry, material, supports, and loading independently before physical use.
