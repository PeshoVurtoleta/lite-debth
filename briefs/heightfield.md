# Brief: geometry.heightfield -- a grid-surface primitive

Origin: cross-package, raised from the @zakkster/lite-charts side (2026-09-17).
lite-charts computes scalar FIELDS over scattered data -- a `gridW x gridH`
sampled grid with a value ramp (its v1.16.0 field raster + v1.17.0 contours).
Extruding that grid as relief needs a heightfield mesh, and lite-depth is the
natural renderer (zero-GC pseudo-3D on Canvas2D). Today that mesh must be
hand-rolled with `geometry.custom`. A first-class `geometry.heightfield` closes
a real gap in lite-depth's primitive set (terrain, surface plots, relief maps,
any grid surface) and makes the charts relief demo -- and any future
charts<->depth adapter -- a few lines. Win-win: the primitive stands on its own
merits; the charts composition is just the first consumer.

Written against `@zakkster/lite-depth@2.0.0`. Additive and NON-breaking.

## Grounding (verified 2026-09-17 against Depth.js@2.0.0)

- `geometry` (Depth.js:201) is a plain object of cold builders, each returning
  `buildGeometry(verts, faces, kind)`: box, plane, sphere, cylinder, cone,
  polyline, custom. **No heightfield / grid-surface builder exists.**
- `buildGeometry(verts, faces, kind)` (Depth.js:158) takes a FLAT `verts`
  array `[x,y,z, ...]` and `faces` as an array of index arrays (tris or quads),
  and computes a robust per-face normal via Newell's method -- so a heightfield
  built as quads gets correct FLAT shading (normal-dot-light) automatically,
  with no extra work.
- Coordinate convention (from `plane`, Depth.js:211): the grid lies in the XZ
  plane at y=0, height extrudes along **+y** (up). This means a heightfield sits
  on the y=0 ground plane, so existing ground shadows (`setShadowMaterial` +
  `setCastShadow`, v1.7.0) project under it for free.
- Geometry is PRE-NODE: a builder produces a Geometry consumed at
  `stage.geometry(g)` / `addNode`. It does NOT touch the frozen per-node lane
  layout, so **LANE_VERSION and LANES.md are untouched** -- no freeze bump, no
  FORMAT_VERSION change. This is a pure additive builder in the box/sphere class.

## Design

Add to the `geometry` object:

```
heightfield(z, cols, rows, opts?) -> Geometry
```

- `z`: a length-`cols*rows` numeric source (Array or numeric TypedArray) of
  heights in ROW-MAJOR order (index = row*cols + col). COPIED into the built
  mesh (like SparseTable's immutability discipline elsewhere in the suite) --
  a later caller mutation cannot invalidate the geometry.
- `cols`, `rows`: integer grid dimensions, each `>= 2` (a surface needs at least
  one quad). Fail-closed: non-integer / `< 2` / `cols*rows > z.length` throws a
  `[lite-depth]`-tagged error naming the offending arg -- matching the v2.0.0
  door discipline (out-of-range now throws, not silently wraps/clamps).
- `opts` (all optional):
  - `width` (default 1), `depth` (default 1): world-space extent of the grid
    footprint in X and Z; vertices spread evenly, centered on the origin (like
    `plane`), so a heightfield drops into a scene at the same scale as `plane`.
  - `yScale` (default 1): multiplies each height. `yBase` (default 0): added
    after scaling. So world y = `z[i]*yScale + yBase`.
  - `holes` (default true): a **non-finite** height (NaN / +-Infinity) marks a
    MISSING vertex; any quad touching a missing vertex is SKIPPED, leaving a
    hole. This is the load-bearing feature for the charts consumer -- field
    cells outside the convex hull sample to NaN and must not render. With
    `holes:false`, a non-finite height throws at construction (fail-closed).

Build: emit `cols*rows` vertices (x from column, z from row, y from height),
then one quad `[a, a+1, a+cols+1, a+cols]` per grid cell, skipping any cell with
a non-finite corner. Delegate to `buildGeometry(verts, faces, 'fill')`.
Winding must match `plane`'s (top face visible from +y) so shading and
back-face behavior agree with the rest of the library.

Everything is COLD (build-once, like every sibling builder) -- there is no
hot-path or per-frame allocation concern. A heightfield node frames through the
existing transform->project->sort->paint pipeline byte-identically to a `custom`
mesh of the same face count.

## Tasks

- `geometry.heightfield(z, cols, rows, opts)` per the design above.
- Fail-closed doors: bad `cols`/`rows`/length, and non-finite heights when
  `holes:false`, throw `[lite-depth]`-tagged errors naming the arg.
- `Depth.d.ts`: add the `heightfield` signature + an `opts` interface to the
  `geometry` type.
- README: a short "Height fields / relief" note under the geometry section
  (grid-surface use, the +y/ground-plane convention, holes via NaN); llms.txt
  one-liner; CHANGELOG entry (a new geometry builder, additive, no LANE bump).
- ROADMAP: note the cross-package origin (charts relief composition) so the
  provenance is on the ledger.

## Assertions (node:test, lite-depth's harness)

- A `cols x rows` flat grid builds `cols*rows` verts and `(cols-1)*(rows-1)`
  quads; a known small grid matches a hand-computed vert/face fixture.
- All-equal heights produce a flat surface whose every face normal is +y (to an
  epsilon) -- proves winding + Newell normals agree with `plane`.
- `yScale`/`yBase` place vertices at the computed world y (fixture).
- A single non-finite cell removes exactly the (up to 4) quads that touch it and
  no others; `holes:false` throws on the same input.
- Door matrix: non-integer cols, cols<2, rows<2, `cols*rows > z.length` each
  throw with the arg named.
- A built heightfield added to a stage frames at **0 B/frame** across N frames
  (reuse the existing frame alloc gate) -- proves it is an ordinary cold mesh
  with no hot-path cost. A caller mutation of the source `z` after build does
  NOT change the rendered surface (immutability).
- `checked:true` arena path unaffected (builder is pre-node).

## Non-goals
- No smooth/per-vertex normals (lite-depth is flat-shaded by identity -- one
  normal per face is the product; smooth shading is a separate, larger call).
- No per-cell material / vertex colors (one material per node is the model; a
  ramp-colored relief is the CONSUMER banding K sub-meshes, not this builder's
  job -- keep the primitive one-mesh and general).
- No dynamic per-frame height updates (rebuild to change data, like every cold
  builder; a mutable heightfield lane would touch the frozen layout and is out).
- No LOD / decimation.

## Done when
a heightfield builds from a row-major scalar grid with NaN holes, flat-shades
and ground-shadows like any other mesh, frames at 0 B/frame, and its doors
throw fail-closed -- with the charts relief demo as the first consumer proving
the shape end to end.
