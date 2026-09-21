---
package: "@zakkster/lite-depth"
phase: "Capstone Phase 1 -- presentation-polish additive minor"
version_target: 3.1.0
status: planned
gc_maxMajor: 0
gc_maxPauseMs: 4
alloc_bytes_per_op: 0
leak_cycles: 4096
lane_version: 2   # UNCHANGED -- this is what makes it a MINOR, not a major
findings: []   # ROADMAP section 8 APPROVED items, not defect findings
depends_on: [D8]
blocks: ["Capstone Phase 2 (flagship demo)"]
---

# lite-depth -- hemisphere/rim shade, blob shadows, dashes (additive, no LANE bump)

PURPOSE
  Three ROADMAP section-8 APPROVED presentation items, shipped as one additive
  minor. Each was D7-gated (it consumes the frozen shade path, the frozen shadow
  pass, or the material store) and each is provably additive: LANE_VERSION stays 2,
  LANES.md is byte-identical, no per-node lane / FLAGS bit / DRAW_* sentinel /
  sort-key / Worker-transfer-set change. A plain flat-shaded fill+light material's
  per-face hot body is byte-identical to v3.0.0.

LANE-SAFETY CRUX (why each is a minor, not a major)
  - Hemisphere / rim: new state (`mode`, up-vector, rim weights) is baked onto the
    MATERIAL object at creation (cold) -- material-store fields are NOT
    LANE_VERSION-covered. The shade lane stays Uint8; there is still ONE shadeL
    write per node. A mode!==0 node is routed to a COLD clone of the shade collect
    kernel; the plain path is untouched.
  - Blob shadows: reuse the EXISTING DRAW_SHADOW emission -- one 12-gon
    (unit-circle) polygon per caster on the SAME draw path, keyed by the SAME D5
    shadow keying. Selected by a STAGE-level `setShadowMode` (cold), NOT per-node.
    No new sentinel, no new lane.
  - Dashes: a dash pattern array baked onto the MATERIAL at creation (cold,
    pre-allocated), applied with `ctx.setLineDash` once per stroke style-run flush
    -- same lifecycle as the existing per-run lineWidth. 0 alloc/frame.

HOT PATH
  The ONLY hot-body addition is one per-node compare on the already-hoisted
  material record (Depth.js:1464 on-thread, :1789 off-thread) that routes
  `mode !== 0` nodes to the cold shade clone. The per-face shade kernel
  (Depth.js:1544-1557) and paint's per-face run-break (Depth.js:2330) are
  byte-identical for a plain material. Diff both bodies and prove it.

ATOMIC TASKS (each names a function; each independently verifiable)
  1. Depth.js `material()` (:340,:354): bake `mode` (0 plain / 1 hemisphere /
     2 rim), the `up` vector, and rim weights. Uint8 shade cap unchanged.
  2. Depth.js `materialFromRamp()`: same fields; default null (null is not zero --
     an unset mode is plain, not mode 0-by-accident).
  3. Depth.js `collectShadedNode` (NEW cold fn): a clone of the per-node shade
     collect (:1492-1559) adding a SECOND back-rotated dot -- world up-vector for
     hemisphere, the view row V[8..10] for rim -- combined into the single shadeL
     write. No second lane.
  4. Depth.js `frame` + off-thread frame: the per-node dispatch compare at
     :1464 / :1789 ONLY (route mode!==0 -> collectShadedNode).
  5. Depth.js `clipFace` (:2095): route mode nodes to the same combiner so a
     near-clipped mode face shades identically to an unclipped one.
  6. Depth.js `material()`: bake the `dash` array once (pre-allocated; null = none).
  7. Depth.js `paint`: assign `curDash` in the EXISTING style-run break body (same
     semantics as curLineWidth) and call `c.setLineDash` in the stroke flush only.
  8. Depth.js `shadowPass` (:2226,:2261-2264): a `_shadowMode === 1` (blob) branch
     emitting ONE 12-gon from a module-const unit-circle Float64Array(24) per
     caster, reusing the existing DRAW_SHADOW keying (:2261-2264). `setShadowMode`
     setter beside `setShadowMaterial` (:692).
  9. Depth.d.ts + llms.txt + README + CHANGELOG (Added) + ROADMAP (mark the three
     section-8 items shipped). VERSION const 3.0.0 -> 3.1.0. LANES.md UNTOUCHED.

TESTS (mirror existing test/NN-*.test.js numbering; next free = 30+)
  - test/30-shade-modes.test.js  -- hemisphere/rim oracles + plain-path parity.
  - test/31-blob-dash.test.js     -- blob shadow emission + setLineDash accounting.
  - test/32-polish-zero-gc.test.js -- the isolated 0-B/op + major-GC gate (gate on
    measureAllocs bytesPerCall like test/29, NOT scavenge count).
  - Extend test/24-lane-freeze to assert LANE_VERSION===2 and lane counts UNCHANGED
    (31 lanes Table A, 23 keys Table B) -- the proof this minor did not re-cut.

ASSERTIONS (falsifiable; hand-verified oracles)
  A1  Hemisphere material: a face whose world normal.y = +1 gets shadeL === K-1
      (full sky); normal.y = -1 gets shadeL === 0 (full ground). A PLAIN material's
      shadeL on an identical scene is byte-identical to v3.0.0.
  A2  Blob mode: 1 caster over a 12-face mesh -> shadowFacesDrawn === 1 (planar
      mode on the same scene -> 12); the drawFace kind set === {DRAW_SHADOW} only;
      ZERO new sentinel kinds appear.
  A3  setLineDash is called exactly ONCE per dashed style-run and ZERO times for a
      scene with no dashed material (stub-ctx counter).
  A4  LANE_VERSION === 2; Table A === 31 lanes; Table B === 23 keys; LANES.md is
      byte-identical to v3.0.0 (the freeze held).
  A5  20000 frames of a mixed mode+blob+dash scene: maxMajor 0, maxPauseMs 4,
      0 B/op; after 4096 clear() cycles the conservation law holds and
      tracker.size() === 0.

KNOWN LIMITATION (decided, documented -- do NOT hot-patch)
  Dash inherits the PRE-EXISTING style-run aliasing: two materials with equal
  fill/stroke/lineWidth but DIFFERENT dash patterns share one style run. `curDash`
  is reassigned only when a run OPENS, so in back-to-front paint order the
  FIRST-PAINTED (farthest) node's dash wins for the whole run -- NOT "whichever was
  set last in time" (qa measured this: [4,2] wins over [9,1], the farther node's).
  Documenting this matches the package's refusal to add a hot compare for a
  cold-avoidable case (use distinct stroke styles if distinct dashes must coexist
  in one run). It is a CHANGELOG note, not a runtime guard.

NON-GOALS
  No textured sprites (deferred stretch). No soft / multi-light shadows (blob is
  the approved pragmatic answer). No per-face material lane. No LANE_VERSION bump,
  no LANES.md edit, no FLAGS / sentinel / sort-key / Worker-wire change. No new
  runtime dependency (3-dep ceiling: arena / fastbit32 / aabb).

DONE WHEN
  hemisphere + rim shade modes read the world normal and cost the plain path
  nothing; blob shadows ride DRAW_SHADOW under a stage-level toggle; dashes bake on
  the material and set once per run; LANE_VERSION is still 2 and LANES.md unchanged;
  torture "ok" at 0 B/op; `/release 3.1.0` gate green.
