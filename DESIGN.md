# Forma 3D design rules

## Keep the model at the center

Forma opens directly into a working study. Preserve the existing navy masthead, orange mark, blue tools, setup panel, 3D canvas and results. Treat them as one workspace. The actual part is the visual anchor. Leave room to rotate, paint, inspect and compare it. Keep labels tied to real contacts. In Focus view, let the model fill the space between the masthead and the bottom edge.

Make **Forma 3D** the largest title. Use the angled mark, the geometry of the lettering, and the drafting grid to carry the identity beyond the header. Keep part names and section titles quieter. A long STL filename must never cover the view controls.

## Draw a clear hierarchy

Use Space Grotesk for the wordmark, headings and primary measurements. Use IBM Plex Sans for controls and text. Align numbers with tabular figures. The build embeds both typefaces and their [licenses](src/FONTS.txt). Test the standalone HTML without a network connection.

Use the color variables in [style.css](src/style.css). Layer subtle lighting and grid lines beneath the part. Keep blue for fixtures and primary actions, orange for the first force, and reserve the field scales for solved values. Avoid default type stacks, purple-on-white themes and automatic dark treatments.

Give each section one job, one heading and at most one short sentence of guidance when needed. Describe the effect of the control in plain language. Put detailed explanations in the guide and study report. Skip collections of badges, icon rows, stat strips and boxed promos. A panel, border or shadow must clarify an interaction or separate controls that would otherwise be confusing. Remove decoration that does neither.

Use motion to direct attention. Reveal the model on entry, move the active view underline, and give tools short press feedback. Honor reduced motion for transitions, reveals and automatic replay. Keep controls usable during loading and never move the part under the pointer during a stroke.

## For a landing or promotional page

Use one edge-to-edge image showing a real product, process or place. Keep the brand dominant, with one subordinate headline, one short sentence and one group of actions. Use the whole first viewport as one composition. Keep secondary details, schedules, metadata, promotions and statistics below it. Avoid inset and side-panel media, collages, cards, floating images and detached labels over the picture. Gradients and patterns can support the image.

## Check before shipping

Run `node build.cjs` and `python tests/workspace.py`. Inspect desktop and phone layouts, including 320 px and the desktop breakpoint at 861 px. Verify keyboard focus, touch painting, reduced motion, panel restoration and comparison. Keep the browser and offline versions identical.

Forma uses plain HTML, CSS and JavaScript. Preserve that structure. If an existing React surface is involved, follow its compiler guidance. Use `useEffectEvent`, `startTransition` and `useDeferredValue` when supported and useful. Avoid adding `useMemo` or `useCallback` by default.
