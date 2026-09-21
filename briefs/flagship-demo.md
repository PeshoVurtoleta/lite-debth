---
package: "@zakkster/lite-depth"
phase: "Capstone Phase 2 -- the flagship integration demo"
status: planned
depends_on: ["Capstone Phase 1 (v3.1.0 polish minor)"]
ships_in: "a demo/docs commit after the v3.1.0 release (demos are not versioned/published; demo/ never enters files[])"
new_dep_in_demo_only: "@zakkster/lite-o1 (via esm.sh importmap; NOT a runtime dep of the package)"
---

# DEPTH // ATELIER -- the one scene that exercises the whole engine

PURPOSE
  The roadmap's flagship "compound demo" (section 8 APPROVED) was buildable only
  in PART before D8, because "the label / HUD / selection-panel pieces depend on
  the billboard draw path." D8 shipped that path (v3.0.0) and Phase 1 adds the
  last presentation features (hemisphere/rim shade, blob shadows, dashes). This is
  the capstone: ONE interactive scene that drives every capability the engine has,
  under demo-audit law, and doubles as the lite-layout-profiler target.

  It is NOT a replacement for test/torture.mjs (that stays the headless GC gate)
  and it does NOT supersede the focused demos (sprites/heightfield/offthread/
  motion). showcase.html already owns the "skyline that doesn't allocate"; this is
  a different, denser scene -- an ATELIER / diorama the viewer orbits, picks, and
  stress-tests -- so it complements rather than duplicates it.

COMPANION (decided 2026-09-21): this flagship ships ALONGSIDE a smaller, focused
zdog head-to-head demo -- see briefs/santorini.md. ATELIER is the abstract
integration capstone (full HUD + lite-o1 + stress); Santorini is the recognizable
"same scene, zero-GC" parity piece. Two demos, not one.

NAME
  "DEPTH // ATELIER" (recommended). Rationale: showcase.html already did the CITY/
  skyline; a workshop/diorama theme differentiates and lends itself to a labelled,
  selectable object set (the selection panel is the whole point of the sprite HUD).
  demo/atelier.html.

FEATURE COVERAGE MATRIX (every row must be visibly exercised in the one scene)
  - Hierarchy: parented node trees (an armature / mobile) so world-matrix lighting
    and reparent are on screen.
  - World lighting: correct hierarchical normals (D2), PLUS the v3.1.0 hemisphere
    and rim shade modes on distinct materials, side by side with plain flat shade.
  - Motion (/motion subpath): keyframe + quaternion-slerp clips animating part of
    the armature (a rotating/orbiting sub-assembly).
  - Ground shadows: the D5 planar flatten shadow AND the v3.1.0 blob shadow, with a
    UI toggle between shadow modes (stage-level, per Phase 1's lane-safe design).
  - Dash / line styles (v3.1.0): a wireframe / outline element using a pre-baked
    dash pattern material.
  - Layers: background / mid / foreground / HUD layers, visibly ordered.
  - Near-plane clip (D4): at least one large object the camera can push through so
    the Sutherland-Hodgman clip fires (watch stats.facesClipped).
  - dirtyRect: opt-in partial repaint, with a debug outline of the merged dirty
    rect (sceneBox U prevSceneBox) toggleable.
  - Picking: click-to-select any node -> highlight via setMaterialOverride +
    a sprite selection panel pinned to the node.
  - Sprites (D8): screen-space labels / markers on key nodes (constant on-screen
    size under zoom) and the selection panel itself.
  - Telemetry HUD: frame time (current / rolling min / max), facesDrawn,
    spritesDrawn, shadowFacesDrawn, facesClipped, pickHits, nodesTotal, drawCalls.
  - Stress presets: buttons that spawn N nodes and run a churn storm.

lite-o1 INTEGRATION (the "may be handy" hint, made concrete -- demo layer only)
  Imported via the importmap as "@zakkster/lite-o1":
  "https://esm.sh/@zakkster/lite-o1@1.3" (peer pattern, same as lite-aabb etc.).
  All three structures are pre-allocated at init and are worst-case/amortized O(1),
  0-GC -- they belong in a frame loop, which is exactly the demo-audit bar.
  - RingLog (worst-case O(1), lossy overwrite-oldest, "keep the last N"): a
    fixed-capacity (e.g. 256) Float64 ring of per-frame frame-times. push() each
    frame -> the HUD sparkline reads its snapshot surface (forEach / iterate). It
    never throws / never blocks on full (overwrites oldest) -- the correct policy
    for a telemetry history that must not allocate or stall.
  - MonoDeque (O(1)-amortized sliding-window min/max): fed the same frame-time
    stream to maintain rolling MIN and MAX frame time over the window without
    re-scanning the ring -- the HUD's min/max readout.
  - RandomSet (O(1) sample() + worst-case O(1) removeRandom()): backs the stress
    presets. The "churn storm" samples random LIVE nodes to despawn/re-tint and
    spawns at random slots -- uniform O(1) sampling with swap-remove, no per-op
    allocation, so the stress loop itself stays 0-GC.
  - OPTIONAL (only if it earns its place, else omit): TimerWheel / BucketQueue to
    schedule timed spawn waves. Default OMIT to keep the demo focused; note it as a
    possible extension, do not build speculatively.

DEMO-AUDIT LAW (mandatory -- see the demo-audit skill; this is the acceptance bar)
  - Cache every getElementById / querySelector once at init in a $-prefixed const;
    never look one up in a handler.
  - Pointer events (pointerdown/move/up, movementX/Y) for camera orbit/dolly;
    `click` only for accessible button + pick activation.
  - No allocation in the rAF loop or pointer handlers: no literals / closures /
    .map / .filter / .slice / template strings / spread in the body. The lite-o1
    structures and every scratch buffer are allocated ONCE at init.
  - No per-frame toFixed / toLocaleString: throttle every HUD text write to ~10 Hz
    via a frame-counter mask.
  - Reads-before-writes: within a synchronous block all layout READS precede any
    layout WRITE; cross a rAF boundary if they must interleave (the invisible
    forced-reflow frame killer the GC torture harness cannot see).
  - ResizeObserver-cached sizing (no getBoundingClientRect in the loop).
  - #profile gate: import @zakkster/lite-layout-profiler ONLY when
    location.hash === '#profile'; window.__layout.summary().violationCount === 0 on
    a clean run; __layout.destroy() to unpatch. NEVER in package.json files[].
  - demo/ never enters package.json files[] (npm pack --dry-run proves it).
  - CSS: hex colors first; wrap every :hover in @media (hover: hover); rem default,
    px only for hairlines; inline styles only for custom properties.

VERIFICATION
  - I verify in the in-app browser pane: 0 console errors, every feature-matrix row
    exercised, click-to-pick + selection panel work, stress presets run, zoom holds
    sprite size, shadow-mode toggle switches planar<->blob.
  - KNOWN LIMIT (memory demo-profile-browser-limit): the in-app browser cannot
    reliably drive lite-layout-profiler. The EXACT #profile violationCount === 0
    check is handed to the user's foreground browser -- I state the URL + steps.

ASSERTIONS (falsifiable)
  A1  Load with 0 console errors; the importmap resolves lite-depth (../Depth.js)
      and lite-o1 (esm.sh) without a network/module error.
  A2  Every feature-matrix row is demonstrably active in one running scene (a
      checklist walk: each produces its stat or visible effect).
  A3  Clicking a node selects it: setMaterialOverride highlight applied AND a
      screen-space sprite selection panel appears pinned to it; clicking empty
      space clears both. stats.pickHits increments only on a hit.
  A4  Zooming the camera leaves every label/marker/panel at constant on-screen
      pixel size (sprite invariance) while meshes scale with perspective.
  A5  The shadow-mode toggle switches the ground shadow between D5 planar and the
      v3.1.0 blob with no console error and no new DRAW_* sentinel kind (blob rides
      the DRAW_SHADOW path per Phase 1).
  A6  #profile run in the user's foreground browser reports
      __layout.summary().violationCount === 0 across every scene + pointer path.
  A7  The rAF loop and pointer handlers allocate nothing steady-state: the lite-o1
      RingLog/MonoDeque/RandomSet and all scratch are constructed at init only
      (source audit -- no constructor / literal / closure in any loop body).
  A8  npm pack --dry-run does NOT include demo/atelier.html (or any demo/), and the
      layout-profiler is imported only behind #profile.

NON-GOALS
  - No new core / Depth.js change (all core work is Phase 1). If the demo surfaces
    a core gap, that is a NEW finding, not scope creep here.
  - lite-o1 does NOT become a runtime dependency of the package -- demo-only import,
    the 3-dep ceiling (arena / fastbit32 / aabb) is untouched.
  - Not a replacement for torture.mjs, showcase.html, or the focused demos.
  - No speculative lite-o1 members beyond RingLog / MonoDeque / RandomSet unless one
    earns its place while building.

DONE WHEN
  demo/atelier.html runs every feature-matrix row in one scene with 0 console
  errors; click-to-pick drives a sprite selection panel; the lite-o1 HUD shows live
  frame-time history + rolling min/max and the stress presets churn via RandomSet;
  the #profile gate reports violationCount === 0 in a real browser; demo/ stays out
  of files[].
