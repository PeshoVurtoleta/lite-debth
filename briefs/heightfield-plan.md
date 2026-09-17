# Session plan: geometry.heightfield

Companion to `briefs/heightfield.md`. Target: `@zakkster/lite-depth@2.0.0` ->
next minor. Additive, NON-breaking. **No LANE bump** (pre-node builder, does not
touch the frozen per-node lane layout / LANES.md / LANE_VERSION / FORMAT_VERSION).

Pipeline: planner -> coder -> reviewer -> qa. Reviewer REJECTED -> back to coder.
Prove with `node --expose-gc test/torture.mjs` (must print `ok`) + `npm run test:gc`.

## Grounding (re-verified this session against Depth.js @ HEAD)
- `geometry` object: Depth.js:201. Builders return `buildGeometry(verts, faces, kind)`.
- `buildGeometry(verts, faces, kind)`: Depth.js:158. Flat `verts` `[x,y,z,...]`,
  `faces` = array of index arrays (quads first-class), Newell per-face normal,
  cold bounding radius. `kind:'fill'` -> drawSlots === F.
- `plane(w,d)`: Depth.js:211. Verts `[-x,0,z, x,0,z, x,0,-z, -x,0,-z]`, face
  `[0,1,2,3]`. Hand-verified: Newell normal = +y. This is the winding to match.
- Error convention is `throw new Error('lite-depth: <msg naming arg>')` (colon
  form, NOT the `[lite-depth]` brackets the brief prose uses). Match the code.
- Frame-alloc gate to reuse/extend: test/04-zero-gc.test.js (GcProfiler +
  checkNoGc + compareGc; skips cleanly without --expose-gc).
- No existing 02-geometry.test.js (README table drift; do NOT try to extend it).
  New tests go in a new numbered file.

## The one correctness pin: vertex mapping (locks winding to plane)
Row-major index i = row*cols + col. For col in [0,cols-1], row in [0,rows-1]:
```
stepX = width / (cols - 1)          // cols>=2 guaranteed by the door
stepZ = depth / (rows - 1)          // rows>=2 guaranteed by the door
x = -width/2 + col * stepX
z =  depth/2 - row * stepZ          // z DECREASES as row increases  <-- critical
y = z_src[i] * yScale + yBase
```
Quad per cell (col,row), col in [0,cols-2], row in [0,rows-2], a = row*cols+col:
```
[a, a+1, a+cols+1, a+cols]
```
This traces +x -> -z -> -x, identical to plane's `[0,1,2,3]` -> Newell = +y.
Any other z sign or quad order flips the surface; the "all-equal heights -> every
normal +y" assertion is the guard.

## Task 1 -- implement geometry.heightfield (coder)
Add to the `geometry` object (Depth.js, near plane, after cone/before polyline is
fine; keep it grouped with the surface builders). Signature:
```
heightfield(z, cols, rows, opts = {})
```
Steps, all COLD (build-once), no hot path:
1. Doors, in order, each throws `lite-depth:`-tagged naming the arg:
   - `Number.isInteger(cols)` and `cols >= 2` else throw naming `cols`.
   - `Number.isInteger(rows)` and `rows >= 2` else throw naming `rows`.
   - `z` has a numeric `.length`; `cols*rows <= z.length` else throw naming the
     length mismatch (report cols*rows vs z.length).
   - Read `opts`: `width=1, depth=1, yScale=1, yBase=0, holes=true`. (Consider a
     door on unknown opts keys? Siblings don't; keep it lenient -- do NOT add.)
2. Emit verts: allocate a plain `verts` array (or Float64/Array) length
   `3*cols*rows`, fill per the mapping above. COPY heights in (read each z[i]
   into the computed y) -- the source array is never retained, satisfying the
   immutability assertion for free (buildGeometry also does `new Float32Array(verts)`).
3. Non-finite handling (`holes`):
   - Precompute per-vertex finiteness OR test corners at quad-emit time.
   - For a missing vertex y: if `holes:true`, still emit the vertex (its y can be
     anything finite -- use 0 or yBase; it is never referenced by a face so it
     cannot affect normals/radius... BUT it DOES affect bounding radius since
     buildGeometry scans all V verts. Set missing y to yBase so radius stays
     sane, and it is orphaned by faces). If `holes:false`, THROW naming the
     first non-finite index.
   - Emit a quad only if all four corners are finite. A single non-finite vertex
     removes up to 4 quads (interior) / fewer at edges/corners -- the assertion
     checks exactly-the-touching-quads.
4. `return buildGeometry(verts, faces, 'fill')`.

Watch: `faces` must be a JS array of 4-length arrays; buildGeometry reads
`faces[i].length`. Empty faces (every cell holed) -> F===0, drawSlots===0 --
acceptable (a fully-holed field draws nothing); do not special-case unless a
door is desired (brief does not ask for one).

## Task 2 -- Depth.d.ts (coder)
Add to the `geometry` type (Depth.d.ts:272) after `cone`:
```
heightfield(z: ArrayLike<number>, cols: number, rows: number, opts?: HeightfieldOptions): Geometry;
```
And export/define the interface:
```
export interface HeightfieldOptions {
  width?: number;   // X footprint, default 1
  depth?: number;   // Z footprint, default 1
  yScale?: number;  // height multiplier, default 1
  yBase?: number;   // height offset after scale, default 0
  holes?: boolean;  // non-finite height -> skipped quad (default true); false throws
}
```
Match the ASCII + comment style of the surrounding decls.

## Task 3 -- tests (qa) -- new file test/26-heightfield.test.js
Cover every brief assertion:
1. `cols*rows` verts and `(cols-1)*(rows-1)` quads for a full grid; a small
   fixture (e.g. 3x2) matches hand-computed verts + face index lists exactly.
2. All-equal heights -> every faceNormal ~= (0,1,0) within epsilon (winding proof).
3. yScale/yBase: a fixture asserts vertex world-y = z*yScale + yBase.
4. One non-finite cell removes exactly the touching quads (count + identity),
   others intact; `holes:false` on the same input THROWS.
5. Door matrix: non-integer cols; cols<2; rows<2; cols*rows>z.length -- each
   throws and the message names the offending arg (assert.throws w/ regex).
6. Frame gate: build a heightfield, add to a stage, frame N times at 0 B/frame
   (mirror test/04 structure; skip w/o --expose-gc). Mutating source `z` AFTER
   build does NOT change rendered output (immutability).
7. `checked:true` arena path unaffected (a heightfield node spawns/frames/despawns
   under the checked stage like any mesh).

Also fold a heightfield spawn/despawn cycle intuition into torture only if cheap;
the brief only requires the frame-alloc gate, so 04-style coverage is enough --
do NOT rewrite torture.mjs.

## Task 4 -- reviewer pass
Adversarial read of the diff: hidden allocation in the builder is fine (cold), but
confirm (a) no retention of the `z` source, (b) doors fail CLOSED (throw, never
clamp/wrap -- matches v2.0.0 door discipline), (c) winding matches plane, (d) the
holed-vertex y feeds bounding radius sanely, (e) nothing touches lane layout.

## Task 5 -- docs (coder, after APPROVED)
- README.md: short "Height fields / relief" note under the Geometry section
  (~line 109-114). Cover: grid-surface use, +y / y=0 ground-plane convention
  (ground shadows project for free via setShadowMaterial+setCastShadow), holes
  via NaN. Update the "Six primitives" -> "Seven primitives" line at README:39
  and the primitive list at README:111. ASCII only.
- llms.txt: one-liner for heightfield.
- CHANGELOG.md: new entry -- new geometry builder, additive, NO LANE bump.
- ROADMAP.md: note cross-package origin (charts v1.16.0 field raster / v1.17.0
  contours -> relief composition) so provenance is on the ledger. This is an
  interrupt ahead of the declared D8 "Sprites"; note it as such.
- Confirm README already in package.json files[] (it is).

## Task 6 -- charts relief demo (done-when consumer)  [DECIDED: self-contained here]
Add a self-contained `demo/heightfield.html` (or relief.html) that builds a
heightfield from a SYNTHETIC scalar grid with a NaN hole region -- proves the
shape end-to-end with ZERO lite-charts dependency. Load the `demo-audit` skill
FIRST (forced-reflow / hot-path rules the GC torture harness cannot see). Note
the real charts<->depth adapter (consuming lite-charts' v1.16.0 field raster) as
a follow-up to be done on the charts side.

## Priority  [DECIDED: heightfield next]
This cross-package interrupt runs BEFORE the declared D8 "Sprites" roadmap work.
D8 stays queued behind it. Reflect in ROADMAP.md (Task 5).

## Version
Additive builder -> MINOR bump. Current 2.0.0 -> 2.1.0. Ship via `/release 2.1.0`
(version sync, changelog, prepublish gate) AFTER qa green.

## Gate checklist (no gate output === FAIL)
- [ ] `npm run test:gc` green (incl. new 26-heightfield)
- [ ] `node --expose-gc test/torture.mjs` prints `ok`
- [ ] `npm run bench` clean
- [ ] grep new files for stray tool-call tags before trusting them
- [ ] ASCII-only source (U+00D7, U+00B5 excepted)
