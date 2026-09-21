# D8 Sprites -- session plan (v3.0.0, LANE_VERSION 1->2)

Source of truth: `briefs/sprites.md`. Locked: (1) flat camera-facing quad, no
textures; (2) allow lane growth, cut v3.0.0. Capability earning the major:
screen-space (pixel) sizing.

## Spec (crux)

Hot body gains exactly ONE masked test per node, inserted after the frustum-cull
line (`Depth.js` ~:1309 on-thread / ~:1643 off-thread), BEFORE the overflow door:

    if ((flags[d] & F_BILLBOARD) !== 0) { dc = emitSprite(dc, d, ...); continue; }

Paint's only hot edit is the sentinel compare constant `fi >= DRAW_SHADOW` ->
`fi >= DRAW_SPRITE` (still ONE compare, now routing 4 cold kinds).

Cold `emitSprite`: 4 explicit screen verts into the clipXY scratch, `clipRef =
(w0 << 5) | 4`, shade = material fully-lit LUT step (`matK1`; a sprite reads at its
designed color -- a camera-facing quad has no meaningful world normal, so NOT
dot(normal,light) -- stated as a design decision), sort key = frozen
`packKey(layer, quantize(centerViewZ + bias))`. Screen quad =
`[cx +/- spriteW/2, cy +/- spriteH/2]`, so it does NOT scale with depth. Fills the
node screen-box lane so pick/nearest/pickSet resolve sprites. Skip (fail closed) if
`centerViewZ > -near` or the projected center is non-finite.

## Tasks (atomic, ordered)

1. `Depth.js` DRAW_SPRITE = `0xFFFFFFFC` below DRAW_SHADOW; SPRITE_DEFAULT_PX = 16.
2. `Depth.js` F_BILLBOARD reserved->consumed comment (ordinal unchanged).
3. `Depth.js` arena lanes: add `spriteW`, `spriteH` Float32Array; NOT in `_sendLaneKeys`.
4. `Depth.js` addNode: seed 16/16; `{ spriteW, spriteH }` init, fail-closed door.
5. `Depth.js` setSpriteSize(h,w,h): colon-form throw on dead handle / non-finite / <=0.
6. `Depth.js` emitSprite: quad build, nodeBox fill, skip if `cvz > -near` or non-finite.
7. `Depth.js` _frame node loop: insert the branch.
8. `Depth.js` _offthreadFrame node loop: identical insert (lockstep).
9. `Depth.js` paint: compare constant + `st.spritesDrawn` stat.
10. `Depth.js` LANE_VERSION 1->2; `version` 3.0.0; banner re-freeze note.
11. `LANES.md`: Table A (add 2 lanes -> 31), sentinel row DRAW_SPRITE, FLAGS row
    BILLBOARD reserved->consumed, header LANE_VERSION 2, policy note; Table B stays 23.
12. `Depth.d.ts`: setSpriteSize + addNode billboard/size opts.
13. Tests: `test/27-sprites.test.js`; update `test/24-lane-freeze.test.js` +
    `test/25-migration.test.js` to the v2 snapshot.

Docs (after code green): README (feature list + Sprites subsection w/ runnable
example), llms.txt (`## Sprites (D8)` block), CHANGELOG 3.0.0 (Added/Changed/
BREAKING), ROADMAP D8 SHIPPED + LANES freeze note. Demo: self-contained
`demo/sprites.html` (screen-sized markers/labels constant under orbit/zoom,
pick-to-select, `#profile` gate, demo-audit law).

## Assertions (oracles verified by hand)

- A1/A2 (money): 800x600, near=1, node at origin projecting to screen center
  (400,300), spriteW=32/spriteH=16 -> quad === [384,292,416,308] at camera radius 10
  AND radius 40 (f32 eq). A same-pose cube's projected width ratio between the two
  radii === 4.00. (Center +/-16 / +/-8; independent of depth -- the capability.)
- A3 (routing): mixed scene (1 billboard + 1 cube) -> exactly 1 entry with
  `drawFace === 0xFFFFFFFC`; 0 entries with `drawNode === billboardDense &&
  fi < DRAW_SPRITE` (no face entries for the billboard).
- A4 (fail-closed): dead handle / non-finite / w|h <= 0 throw colon-form naming the
  arg; center behind near or non-finite -> skipped, never a phantom quad.
- A5 (pick): a screen point in the quad resolves via pick/nearest; pickSet includes
  a pickable non-culled billboard.
- A6 (worker parity): bound Worker output identical to on-thread (sprite lanes not
  transferred; f64-exact center).
- A7 (zero-GC): torture -> ok, major===0, maxPause<=4ms, 0 bytes/op; a no-billboard
  scene is drawCount/keys byte-identical to v2.1.0.
- A8 (contract): LANE_VERSION===2; version==='3.0.0'===pkg.version;
  `_sendLaneKeys.length===23`; LANES.md lists both lanes + DRAW_SPRITE; migration
  test asserts the 1->2 delta. 4096 add/remove cycles: Billboard.count()===0,
  arena count 0 (no retention).

## Risks

- **FLAGS is 8/8 FULL** -- never add a bit; reuse BILLBOARD. Adding a bit invalidates
  the cut.
- Keep the `fi >= DRAW_SPRITE` compare a single op; keep the real-face fast path
  byte-identical when no billboard exists.
- Worker fail-closed: sprite lanes stay home (never detached), like matEff.
- demo-audit obligations on demo/sprites.html.
