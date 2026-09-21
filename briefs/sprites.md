---
package: "@zakkster/lite-depth"
version_target: 3.0.0
milestone: D8 "Sprites"
status: planned
breaking: true
lane_version: 2          # 1 -> 2 (frozen binary contract re-cut)
gc_maxMajor: 0
gc_maxPauseMs: 4
alloc_bytes_per_op: 0
leak_cycles: 4096
peers: ["@zakkster/lite-gc-profiler", "@zakkster/lite-leak"]
depends_on: [D7]
---

# D8 -- lite-depth v3.0.0 -- Sprites (the billboard draw path)

The D7 freeze (v2.0.0) reserved FLAGS bit 4 `BILLBOARD` with a milestone comment
`reserved: D8 Sprites`: the bit, the `Billboard` arena tag, `setBillboard`, and the
`addNode({ billboard })` init are all maintained in lockstep, but **nothing draws
them** (`Depth.js:85-90`). D8 is the draw consumer.

## Locked decisions (user, 2026-09-17)

1. **Content model: flat camera-facing quad.** A billboard renders as a
   screen-aligned quad centered on the node's projected position, flat-filled by
   its own material. NO textures, NO `drawImage`, NO affine/perspective-mapped
   quads (those stay in the rejection ledger; a textured sprite via
   `lite-sprite-cache` remains a future stretch, out of scope here).
2. **Contract posture: allow lane growth -> v3.0.0 (BREAKING).** `LANE_VERSION`
   goes 1 -> 2 and a second major is cut. This is what buys the one capability a
   billboard genuinely cannot express from existing lanes:
   **screen-space sizing** -- a sprite that holds a constant pixel size instead of
   shrinking with world perspective. The existing pose `scale` lanes are
   world-space; a HUD label / marker pinned at a node needs a size in screen px.

## The capability that earns the major

Existing scale is world-space (shrinks with depth). A sprite is sized in **screen
pixels** and stays that size at any distance. That requires new per-node data, and
new per-node lanes are a `LANE_VERSION` change by LANES.md policy -- hence v3.0.0.

## GOALS

- **New per-node lanes** (`Depth.js` arena lane set, LANES.md Table A):
  `spriteW`, `spriteH` -- `Float32Array`, the sprite's full width/height in
  **screen pixels**. NON-MEMBERS of the D6 Worker transfer set (Table B): they are
  consumed on the main thread in collect/project, never in the off-thread compose,
  exactly like `matEff`. The 23-key transfer set is UNCHANGED (call this out).
- **New public surface** (cold, fail-closed):
  - `stage.setSpriteSize(h, w, h)` -- set the screen-px size. Throws (colon-form
    `lite-depth:` message naming the arg) on a dead handle or a non-finite /
    negative w or h. `null`/`NaN` is not zero.
  - `addNode(geomId, matId, { billboard: true, spriteW, spriteH })` -- init the
    size at creation, same fail-closed door. Defaults: a sensible non-zero size
    (planner to pin; e.g. 16x16 px) when `billboard` is set without a size.
  - A billboard node's **geometry faces are NOT drawn** -- the bit routes the node
    out of the face loop and into the sprite emit. `geomId` is still required by the
    signature but unused for a billboard (document it; do not special-case away).
- **New DRAW sentinel** `DRAW_SPRITE = 0xFFFFFFFC`, ordered directly below
  `DRAW_SHADOW` so a single `fi >= DRAW_SPRITE` compare routes all FOUR cold entry
  kinds out of the fill fast path (preserve the existing branch-cost discipline:
  the fully-front real-face path stays byte-identical). Split inside the cold
  branch as the shadow/clip/stroke kinds already do.
- **Draw path (both frame bodies + pick):**
  - In collect, a VISIBLE billboard node emits ONE `DRAW_SPRITE` entry: compute the
    node's projected screen center + its view-space z (for the sort key), build a
    screen-space quad `[cx +/- spriteW/2, cy +/- spriteH/2]` in the explicit-vertex
    scratch (same clipXY mechanism `DRAW_CLIP`/`DRAW_SHADOW` use), and key it with
    `packKey(layer, quantize(centerViewZ + bias))` -- the SAME frozen key path, no
    key-format change. Screen size does NOT scale with depth.
  - The insertion is a single `if ((flags[d] & F_BILLBOARD) !== 0) { emit sprite;
    continue; }` placed BEFORE the per-face loop, mirrored in BOTH `_frame`
    (on-thread, ~`Depth.js:1293`) and `_offthreadFrame` (~`Depth.js:1627`). Keep the
    two paths structurally identical (they already mirror each other).
  - Behind-near / non-finite center -> the sprite is SKIPPED (fail closed; a
    billboard with no valid projected center draws nothing), never a phantom quad.
  - Paint: fill the screen quad at the material color. Shade rule for a
    camera-facing quad (no meaningful world normal): planner to pin -- default to
    the material's fully-lit LUT step (a sprite reads at its designed color), stated
    explicitly as a design decision, NOT dot(normal,light).
- **Picking:** a billboard's screen quad populates its per-node screen-box lane so
  `pick`/`nearest`/`pickSet` resolve sprites (the label/marker/HUD use case). Same
  fail-closed lane requirement as today (bound index OR `dirtyRect`).
- **Contract (v3.0.0 / LANE_VERSION 2):**
  - `LANE_VERSION` const 1 -> 2. LANES.md: add `spriteW`/`spriteH` to Table A
    (no `W` transfer mark), add `DRAW_SPRITE` to the sentinel table, flip the FLAGS
    freeze row for `BILLBOARD` from RESERVED to CONSUMED (ordinal UNCHANGED), bump
    the `LANE_VERSION = 1` header to 2, extend the policy/rejection notes.
  - `Depth.js:85-90` reserved-bit comment -> "consumed by the D8 sprite pass."
  - Version sites -> 3.0.0 (package.json, the `version` const, the banner, llms.txt).
    Banner "contract frozen at v2.0.0 Freeze" -> re-frozen at v3.0.0 (LANE_VERSION 2).
- **Docs:** README (primitive/feature list + a Sprites subsection with runnable
  example), llms.txt (a `## Sprites (D8)` block: lanes, setSpriteSize, DRAW_SPRITE,
  screen-space sizing, pick interaction, fail-closed doors), CHANGELOG 3.0.0
  (Added / Changed / BREAKING), ROADMAP D8 marked SHIPPED + LANES freeze note.
- **Demo:** self-contained `demo/sprites.html` -- a scene mixing meshes with
  screen-sized billboard markers/labels that stay constant size while the camera
  orbits/zooms; pick-to-select a sprite; `#profile` gate; obey demo-audit law
  (cached DOM, pointer events, no per-frame toFixed/reflow, pre-allocated buffers).

## NON-GOALS

- No textures / `drawImage` / sprite-cache integration (deferred stretch).
- No world-sized billboards in this cut (screen-px only; world-sizing is a possible
  follow-up -- note it, do not build it).
- No anchor control beyond center (bottom-center etc. is a documented follow-up).
- No rotation of the billboard quad (always axis-aligned to screen).
- No new FLAGS bit (FLAGS is full at 8/8; do NOT widen it -- reuse BILLBOARD).
- No sort-key format change (reuse the frozen packKey/quantize exactly).
- No change to the 23-key Worker transfer set (sprite lanes stay main-thread).

## Falsifiable assertions (planner to formalize + expand)

- A1: `setBillboard(h,true)` + `setSpriteSize(h, W, H)` -> the node draws ONE
  `DRAW_SPRITE` entry and ZERO face entries; its geometry faces never appear.
- A2: **Screen-space sizing** -- the same billboard at two different camera radii
  paints a screen quad of the SAME pixel W x H (within f32 epsilon); a normal mesh
  at the same positions changes projected size. This is the money assertion.
- A3: Sort/layer -- a billboard keys via the frozen packKey at its center viewZ+bias;
  it obeys layer ordering and depth ordering against real faces identically to a
  same-centroid mesh face.
- A4: Fail-closed doors -- dead handle / non-finite / negative w|h throw a
  `lite-depth:` colon-form error naming the arg; a billboard whose center is behind
  near or non-finite is SKIPPED, never a phantom quad.
- A5: Pick -- a screen point inside a billboard's quad resolves it via
  `pick`/`nearest`; `pickSet` includes a pickable non-culled billboard.
- A6: Worker parity -- with a bound Worker the sprite output is identical to the
  on-thread path (sprite lanes are not transferred; f64-exact center parity).
- A7: Zero-GC -- `spriteW`/`spriteH` reads + the sprite emit are 0 B/frame; torture
  `ok`, major=0. Frame body byte-identical to v2.1.0 when NO node is a billboard.
- A8: Contract -- `LANE_VERSION === 2`; `version === '3.0.0'` === package.json;
  LANES.md lists the two lanes + `DRAW_SPRITE`; a migration test asserts the 1->2
  delta (the v2.x lane-freeze snapshot no longer matches, by design).

## DONE WHEN

Pipeline clean (planner -> coder -> reviewer APPROVED -> qa PASS). All assertions
green. `LANE_VERSION=2` / `version=3.0.0` synced. `npm test` (--expose-gc) all pass,
`node --expose-gc test/torture.mjs` -> `ok` (0 B/op, major 0, Worker parity holds).
`npm pack --dry-run` excludes test/ + demo/, includes llms.txt + CHANGELOG + LANES.md.
Nothing outside the declared v3.0.0 contract surface has moved.
