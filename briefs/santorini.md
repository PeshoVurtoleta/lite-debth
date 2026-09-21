---
package: "@zakkster/lite-depth"
phase: "Capstone Phase 2b -- the zdog head-to-head parity demo"
status: planned
depends_on: ["Capstone Phase 1 (v3.1.0 polish)"]
ships_in: "a demo/docs commit (demos are not versioned/published; demo/ never enters files[])"
inspiration: "metafizzy/zdog-demos 'santorini' (MIT (c) Metafizzy) -- geometry REIMPLEMENTED, no code/assets copied; credited in the demo header + page"
---

# DEPTH // SANTORINI -- the zdog scene, rebuilt zero-GC

PURPOSE
  A recognizable "same scene, zero-GC" head-to-head. zdog's Santorini (white cubic
  buildings + blue domes on a cliff over the sea) is chosen precisely because it is
  built from SOLID geometry -- boxes, hemispherical domes, a terraced cliff -- which
  is lite-depth's wheelhouse (flat-shaded painter faces), NOT zdog's rounded-stroke
  identity. It is also a natural stage for the v3.1.0 features: the HEMISPHERE shade
  mode reads beautifully on white walls, and BOTH ground-shadow modes (planar +
  blob) sit under the buildings. It complements demo.html's "Zdog allocates, this
  doesn't" framing and the bench/ vs-zdog numbers with a picture.

  This is the FOCUSED piece: scene + orbit + shade/shadow showcase. The full HUD +
  lite-o1 telemetry + stress presets + pick selection panel live in the ATELIER
  flagship (briefs/flagship-demo.md), NOT here -- keep this one legible.

ATTRIBUTION (non-negotiable)
  Header comment + a visible on-page credit: "Scene after the 'santorini' demo from
  metafizzy/zdog-demos (MIT). Geometry reimplemented for lite-depth; no zdog code or
  assets used." Do not copy their source or SVG assets -- rebuild the geometry from
  lite-depth primitives.

SCENE (all from lite-depth primitives -- no new core needed)
  - Buildings: geometry.box white/off-white cubes at varied scales + heights, some
    parented into small clusters (hierarchy on screen).
  - Domes: blue hemispheres. geometry.sphere embedded so its lower half sits inside
    a box drum/roof (a dome read), OR a geometry.custom hemisphere if a clean cap is
    wanted. Decide in build; embedded sphere is the cheap first cut.
  - Cliff / terraces: geometry.heightfield (v2.1.0!) for the stepped rock face, OR
    stacked boxes for a blockier terrace. Heightfield ties the demo to another
    shipped feature and takes flat shading + ground shadows for free.
  - Sea + sky: a large ground plane (geometry.plane) for the sea; background via the
    stage clear color / a far plane. Optional gentle view2d parallax -- optional only.
  - Accents: a few thin outlines using the v3.1.0 DASH material (railings / window
    frames) so dashes appear in a real scene, not a swatch.

FEATURES SHOWCASED (v3.1.0 forward)
  - Flat shading + correct WORLD-matrix lighting on hierarchical clusters (D2).
  - Hemisphere shade mode on the white buildings (a UI toggle plain <-> hemisphere
    so the difference is visible).
  - Ground shadows with a UI toggle planar (D5) <-> blob (v3.1.0), same casters.
  - Dash line styles on the accent outlines.
  - Orbit camera (pointer drag + wheel dolly), updateCamera; near-clip if the camera
    pushes into a building.
  - dirtyRect optional toggle (sparse scene -> visible partial-repaint win).

lite-o1: NOT used here (that is ATELIER's job). Keep this demo dependency-light --
importmap resolves only lite-depth (../Depth.js) + its esm.sh peers, same as
sprites.html. No new runtime dep; 3-dep ceiling untouched.

DEMO-AUDIT LAW (mandatory -- see the demo-audit skill)
  - Cached $-prefixed DOM refs at init; pointer events for orbit/dolly; click only
    for the toggles.
  - 0 allocation in the rAF loop / handlers: no literals/closures/map/filter/slice/
    template strings/spread in the body; every scratch + node handle array
    pre-allocated at init.
  - No per-frame toFixed / forced reflow; reads-before-writes; ResizeObserver-cached
    sizing.
  - #profile gate via @zakkster/lite-layout-profiler behind location.hash, never in
    files[]; violationCount === 0 on a clean run; destroy() to unpatch.
  - demo/ never in package.json files[]. CSS: hex first; :hover under
    @media (hover: hover); rem default, px for hairlines; inline styles only for
    custom properties.

VERIFICATION
  - In-app browser: 0 console errors; scene renders; orbit works; both toggles flip
    (plain<->hemisphere, planar<->blob) with no error; dashes visible on accents;
    zoom holds the scene coherently.
  - #profile violationCount === 0 handed to the user's foreground browser (memory
    demo-profile-browser-limit: the in-app pane can't drive the layout-profiler).

ASSERTIONS (falsifiable)
  A1  Loads with 0 console errors; importmap resolves lite-depth + peers.
  A2  The scene is built ENTIRELY from lite-depth primitives (box/sphere/heightfield/
      plane/custom + dash material) -- no external mesh/asset, no zdog code.
  A3  The hemisphere toggle visibly changes building shading; the shadow toggle
      switches planar<->blob with no new DRAW_* sentinel kind (blob rides
      DRAW_SHADOW). Dash accents render dashed.
  A4  Orbit is pointer-driven and 0-alloc; the rAF loop allocates nothing
      steady-state (source audit -- no constructor/literal/closure in any loop body).
  A5  #profile in a real browser reports violationCount === 0 across orbit + toggles.
  A6  npm pack --dry-run does NOT include demo/ (no santorini.html); layout-profiler
      only behind #profile; attribution present in header + on page.

NON-GOALS
  - No full HUD / lite-o1 telemetry / stress presets / pick selection panel (ATELIER
    owns those). No pixel-faithful clone of zdog's rounded-stroke look (wrong
    identity) -- a flat-shaded INTERPRETATION of the scene, credited.
  - No core / Depth.js change. No new runtime dep.

DONE WHEN
  demo/santorini.html renders a flat-shaded Santorini from lite-depth primitives
  with orbit, a plain<->hemisphere toggle, a planar<->blob shadow toggle, and dashed
  accents; 0 console errors; #profile violationCount === 0 in a real browser;
  metafizzy attribution present; demo/ stays out of files[].
