// v3.1.0 "polish" -- hemisphere (mode 1) + rim (mode 2) shade modes.
// briefs/polish.md A1: hand-verified oracles, never a reimplementation of
// modeFrac/collectShadedNode. Every expected shadeL index below is computed
// from PUBLIC, documented facts only:
//   - geometry.box's face vertex winding (independently re-derived here via
//     Newell's method, the same well-known polygon-normal algorithm Depth.js
//     uses, but computed by hand in this file, not copy-pasted from it).
//   - the documented hemisphere formula (dot(worldNormal, up) mapped [-1,1]
//     -> [0,1] shadeL) and rim formula (diffuse + rim*(1-|dot(worldNormal,
//     cameraZ)|)) straight from briefs/polish.md's ATOMIC TASKS section.
//   - the documented camera.{theta,phi,radius} spherical-orbit contract
//     (Depth.js's own public option shape), independently re-derived as
//     eye = target + radius*(sin(phi)sin(theta), cos(phi), sin(phi)cos(theta)),
//     cameraZ = normalize(eye - target).
//
// Shade indices are read the same way test/12-shading-world.test.js does: a
// materialFromRamp LUT whose i-th hex entry hex-encodes i itself, captured at
// the real ctx.moveTo() calls a real frame() makes -- an exact, allocation-
// cheap parseInt recovers the baked shadeL index. No internal Depth.js state
// is read directly.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { createStage, geometry, material, materialFromRamp } from '../Depth.js';

const DT = 1 / 60;
const K = 64;                 // shade-lane steps; matK1 = 63
const WORKER_URL = new URL('../DepthWorker.js', import.meta.url);

function idxLut(n) { const a = new Array(n); for (let i = 0; i < n; i++) a[i] = '#' + i.toString(16).padStart(6, '0'); return a; }
function styleToIndex(s) { return s === null || s === undefined ? null : parseInt(s.slice(1), 16); }
const LUT = idxLut(K);

// Same capture idiom as test/12: record the fillStyle in effect at every
// moveTo() (== once per drawn face for a fill/box/sphere geometry).
function mkCapture() {
  const moves = [];
  let curFill = null;
  return {
    moves,
    ctx: {
      setTransform() {}, clearRect() {}, beginPath() {},
      moveTo() { moves.push(curFill); }, lineTo() {}, closePath() {},
      fill() {}, stroke() {},
      set fillStyle(v) { curFill = v; }, set strokeStyle(v) {}, set lineWidth(v) {},
    },
  };
}

// Draw-order (faceIndex, capturedShadeIndex) pairs for a SINGLE-node scene,
// aligned 1:1 the same way test/12's referenceIndicesForFrame is aligned to
// cap.moves: stage._order/_draw.face is public, documented surface (test/24
// reads the same lanes to reconstruct the sort key).
function drawnFaces(stage, cap) {
  const order = stage._order, dc = stage._drawCount, face = stage._draw.face;
  const out = new Array(dc);
  for (let i = 0; i < dc; i++) out[i] = { face: face[order[i]], shade: styleToIndex(cap.moves[i]) };
  return out;
}

/* ============================================================================
 * A1 -- hemisphere exact oracle: normal.y=+1 -> shadeL=K-1, normal.y=-1 -> 0.
 * ============================================================================
 * geometry.box's TOP face ([3,2,6,7]) and BOTTOM face ([4,5,1,0]) local
 * normals were hand-verified via Newell's method (by hand, see brief) to be
 * EXACTLY (0,1,0) and (0,-1,0) for an unrotated box -- so with an identity
 * node pose, world normal === local normal exactly (no floating rounding: the
 * world matrix is a pure translate+uniform-scale of the identity rotation).
 * geometry.box's face array is [front,back,left,right,top,bottom], so the top
 * face is face index 4 and the bottom face is index 5.
 */
const TOP_FACE = 4, BOTTOM_FACE = 5;

test('A1 hemisphere exact: world normal.y=+1 -> shadeL===K-1 (full sky), normal.y=-1 -> shadeL===0 (full ground)', () => {
  const mid = materialFromRamp(LUT, { mode: 1 }); // default up = (0,1,0)

  // camera nearly straight above -> the TOP face (local/world normal (0,1,0))
  // dominates the screen and must be present in the draw list.
  const above = mkCapture();
  const sAbove = createStage(above.ctx, { maxNodes: 4, width: 800, height: 600, camera: { theta: 0, phi: 0.05, radius: 10, near: 0.5, far: 100 } });
  sAbove.addNode(sAbove.geometry(geometry.box(1, 1, 1)), sAbove.material(mid), {});
  sAbove.frame(DT);
  const facesAbove = drawnFaces(sAbove, above);
  const top = facesAbove.find((f) => f.face === TOP_FACE);
  assert.ok(top, 'precondition: the top face must be in the draw list when viewed from nearly directly above');
  assert.equal(top.shade, K - 1, 'a face whose world normal.y=+1 must shade at the full-sky step (K-1=' + (K - 1) + '), got ' + top.shade);

  // camera nearly straight below -> the BOTTOM face (world normal (0,-1,0)).
  const below = mkCapture();
  const sBelow = createStage(below.ctx, { maxNodes: 4, width: 800, height: 600, camera: { theta: 0, phi: Math.PI - 0.05, radius: 10, near: 0.5, far: 100 } });
  sBelow.addNode(sBelow.geometry(geometry.box(1, 1, 1)), sBelow.material(mid), {});
  sBelow.frame(DT);
  const facesBelow = drawnFaces(sBelow, below);
  const bottom = facesBelow.find((f) => f.face === BOTTOM_FACE);
  assert.ok(bottom, 'precondition: the bottom face must be in the draw list when viewed from nearly directly below');
  assert.equal(bottom.shade, 0, 'a face whose world normal.y=-1 must shade at the full-ground step (0), got ' + bottom.shade);
});

/* ============================================================================
 * A1 -- intermediate normal + monotonicity, over a full sphere (a continuum
 * of normal.y values from -1 to +1), exact match to the hand-derived formula
 * for EVERY drawn face, plus a monotonic-in-normal.y ordering check.
 * ============================================================================
 */
test('A1 hemisphere: intermediate normals match the hand-derived formula exactly for every drawn face, and shadeL is monotonic in normal.y', () => {
  const sphereGeom = geometry.sphere(0.5, 12, 8);
  const cap = mkCapture();
  const s = createStage(cap.ctx, { maxNodes: 4, width: 800, height: 600, camera: { theta: 0.6, phi: 1.0, radius: 3, near: 0.1, far: 20 } });
  s.addNode(s.geometry(sphereGeom), s.material(materialFromRamp(LUT, { mode: 1 })), {}); // identity pose
  s.frame(DT);
  const faces = drawnFaces(s, cap);
  assert.ok(faces.length >= 10, 'precondition: the sphere must draw a healthy number of faces, got ' + faces.length);

  for (const f of faces) {
    const ny = sphereGeom.faceNormal[f.face * 3 + 1]; // identity pose: world normal === local normal exactly
    const expected = (((ny + 1) * 0.5) * (K - 1)) | 0;
    assert.equal(f.shade, expected, 'face ' + f.face + ' (normal.y=' + ny + '): shadeL ' + f.shade + ' != hand-derived ' + expected);
  }

  // monotonic: sort the SAME drawn faces by normal.y descending; shadeL must
  // never increase along that order (ties allowed -- many faces share a row).
  const sorted = faces.slice().sort((a, b) => sphereGeom.faceNormal[b.face * 3 + 1] - sphereGeom.faceNormal[a.face * 3 + 1]);
  for (let i = 1; i < sorted.length; i++) {
    assert.ok(sorted[i].shade <= sorted[i - 1].shade,
      'shadeL must be non-increasing as normal.y decreases: index ' + i + ' shade ' + sorted[i].shade + ' > previous ' + sorted[i - 1].shade);
  }
  const distinct = new Set(faces.map((f) => f.shade));
  assert.ok(distinct.size > 1, 'sanity: the sphere sweep must actually produce varying shadeL, not a constant');
});

/* ============================================================================
 * A1 -- plain-path parity: a PLAIN material on an identical scene produces
 * shadeL EXACTLY equal to a hand-computed dot(normal,light) LUT index -- the
 * plain path must be byte-identical / unchanged by the mode dispatch.
 * ============================================================================
 */
test('A1 plain-path parity: shadeL for a PLAIN (mode 0) material matches a hand-computed dot(normal, light) LUT index for every drawn face', () => {
  const sphereGeom = geometry.sphere(0.5, 12, 8);
  const cap = mkCapture();
  const s = createStage(cap.ctx, { maxNodes: 4, width: 800, height: 600, camera: { theta: 0.6, phi: 1.0, radius: 3, near: 0.1, far: 20 } });
  s.addNode(s.geometry(sphereGeom), s.material(materialFromRamp(LUT)), {}); // mode omitted -> plain
  s.frame(DT);
  const faces = drawnFaces(s, cap);
  assert.ok(faces.length >= 10, 'precondition: the sphere must draw a healthy number of faces');

  // stage.light default [0.4, 0.8, 0.5], hand-normalized here (documented
  // default, re-derived independently rather than read off the stage).
  const lx0 = 0.4, ly0 = 0.8, lz0 = 0.5, inv = 1 / Math.hypot(lx0, ly0, lz0);
  const lx = lx0 * inv, ly = ly0 * inv, lz = lz0 * inv;

  for (const f of faces) {
    const nx = sphereGeom.faceNormal[f.face * 3], ny = sphereGeom.faceNormal[f.face * 3 + 1], nz = sphereGeom.faceNormal[f.face * 3 + 2];
    let ndl = nx * lx + ny * ly + nz * lz;
    if (ndl < 0) ndl = 0; else if (ndl > 1) ndl = 1;
    const expected = (ndl * (K - 1)) | 0;
    assert.equal(f.shade, expected, 'PLAIN face ' + f.face + ': shadeL ' + f.shade + ' != hand-computed dot(normal,light) index ' + expected);
  }
});

test('A1 plain-path parity: mode omitted and mode explicitly 0 produce byte-identical shadeL sequences (null is not zero, but both bake to the same plain path)', () => {
  const box = geometry.box(1, 1, 1);
  const camOpts = { theta: 0.5, phi: 0.9, radius: 6, near: 0.5, far: 100 };

  const capA = mkCapture();
  const sA = createStage(capA.ctx, { maxNodes: 4, width: 800, height: 600, camera: camOpts });
  sA.addNode(sA.geometry(box), sA.material(materialFromRamp(LUT)), {}); // mode omitted (null)
  sA.frame(DT);

  const capB = mkCapture();
  const sB = createStage(capB.ctx, { maxNodes: 4, width: 800, height: 600, camera: camOpts });
  sB.addNode(sB.geometry(box), sB.material(materialFromRamp(LUT, { mode: 0 })), {}); // mode explicit 0
  sB.frame(DT);

  assert.deepEqual(capA.moves, capB.moves, 'an unset mode (null) and an explicit mode:0 must paint byte-identically');
});

/* ============================================================================
 * A1 -- rim (mode 2): a concrete camera + normal oracle proving the view-
 * dependent term behaves per the documented sign (edge-on brighter than
 * face-on, for a positive rim weight), isolated from the diffuse term by
 * pointing the light straight along world +Y (perpendicular to both probed
 * normals, so their diffuse contribution is exactly 0).
 * ============================================================================
 */
test('A1 rim: edge-on face is brighter than face-on face, exact hand-derived shadeL for both', () => {
  const theta = 0.3; // radians; phi = PI/2 so sp=1,cp=0 -> eye=(R sin(theta),0,R cos(theta))
  const rim = 1.0;
  const mid = materialFromRamp(LUT, { mode: 2, rim });
  const cap = mkCapture();
  const s = createStage(cap.ctx, { maxNodes: 4, width: 800, height: 600, camera: { theta, phi: Math.PI / 2, radius: 8, near: 0.5, far: 100 } });
  // Isolate the rim term: light perpendicular to both the front (0,0,1) and
  // right (1,0,0) box-face normals hand-verified in test/30's header comment.
  s.light[0] = 0; s.light[1] = 1; s.light[2] = 0;
  s.addNode(s.geometry(geometry.box(1, 1, 1)), s.material(mid), {}); // identity pose at origin
  s.frame(DT);
  const faces = drawnFaces(s, cap);

  const FRONT_FACE = 0, RIGHT_FACE = 3; // hand-verified via Newell's method, see file header
  const front = faces.find((f) => f.face === FRONT_FACE);
  const right = faces.find((f) => f.face === RIGHT_FACE);
  assert.ok(front, 'precondition: the front face must be visible from this camera pose');
  assert.ok(right, 'precondition: the right face must be visible (grazing angle) from this camera pose');

  // camera z-axis (documented spherical-orbit formula), independently derived.
  const sinT = Math.sin(theta), cosT = Math.cos(theta);
  const camZ = [sinT, 0, cosT];
  const frontNormal = [0, 0, 1], rightNormal = [1, 0, 0];

  function expectedRim(n) {
    const nd = Math.max(0, n[0] * s.light[0] + n[1] * s.light[1] + n[2] * s.light[2]); // 0 for both by construction
    const rdl = n[0] * camZ[0] + n[1] * camZ[1] + n[2] * camZ[2];
    let ndl = nd + rim * (1 - Math.abs(rdl));
    if (ndl < 0) ndl = 0; else if (ndl > 1) ndl = 1;
    return (ndl * (K - 1)) | 0;
  }

  const expFront = expectedRim(frontNormal), expRight = expectedRim(rightNormal);
  assert.equal(front.shade, expFront, 'face-on (front) face shadeL ' + front.shade + ' != hand-derived ' + expFront);
  assert.equal(right.shade, expRight, 'edge-on (right) face shadeL ' + right.shade + ' != hand-derived ' + expRight);
  assert.ok(right.shade > front.shade,
    'rim must brighten the edge-on face relative to the face-on face (front=' + front.shade + ', right=' + right.shade + ')');
});

/* ============================================================================
 * Fail-closed: mode / up / rim / dash boundary matrix, material() AND
 * materialFromRamp() (both bake the same cold fields).
 * ============================================================================
 */
test('fail-closed: material mode boundary matrix (0,1,2 valid; -1,3,NaN,Infinity,-Infinity invalid; null/undefined/-0 valid-as-plain)', () => {
  for (const v of [0, 1, 2]) assert.doesNotThrow(() => material({ mode: v }), 'mode=' + v + ' must be accepted');
  assert.doesNotThrow(() => material({ mode: -0 }), 'mode=-0 must be accepted as plain (boundary: -0 is not a distinct value from 0)');
  assert.equal(material({ mode: -0 }).mode, 0);
  assert.doesNotThrow(() => material({ mode: null }), 'mode=null must be accepted (unset -> plain; null is not zero, but it is a valid "unset" sentinel here)');
  assert.equal(material({ mode: null }).mode, 0);
  assert.doesNotThrow(() => material({}), 'mode omitted (undefined) must default to plain');
  assert.equal(material({}).mode, 0);

  for (const v of [-1, 3, NaN, Infinity, -Infinity, 1.5]) {
    assert.throws(() => material({ mode: v }), /lite-depth: material mode must be/, 'mode=' + v + ' must throw colon-form');
  }
  // ADVERSARIAL (type coercion, not in the plan's literal wording): a stringly-
  // typed value that LOOKS like a valid mode must still fail closed -- bakeMode's
  // `mm !== m` check is strict-typed, so "1" (mm=1, m="1") is rejected even
  // though Number("1")===1. A permissive `==` here would silently accept it.
  assert.throws(() => material({ mode: '1' }), /lite-depth: material mode must be/, 'ADVERSARIAL: a stringly-typed mode="1" must throw (strict-typed validation), not be coerced to 1');
  assert.throws(() => materialFromRamp(LUT, { mode: '2' }), /lite-depth: material mode must be/, 'materialFromRamp must apply the same strict-typed mode validation');
});

test('fail-closed: material up-vector must be finite [x,y,z]; NaN/Infinity in any component throws colon-form', () => {
  assert.doesNotThrow(() => material({ up: [0, 1, 0] }));
  assert.doesNotThrow(() => material({ up: null }), 'up=null must default to world +Y');
  assert.deepEqual(Array.from(material({ up: null }).up), [0, 1, 0]);
  for (const bad of [[NaN, 0, 0], [0, Infinity, 0], [0, 0, -Infinity], [NaN, NaN, NaN]]) {
    assert.throws(() => material({ up: bad }), /lite-depth: material up-vector must be finite/, 'up=' + JSON.stringify(bad) + ' must throw');
    assert.throws(() => materialFromRamp(LUT, { up: bad }), /lite-depth: material up-vector must be finite/);
  }
});

test('fail-closed: material rim boundary matrix (0..4 valid inclusive; below 0, above 4, NaN/Infinity invalid; null/undefined default 0.6)', () => {
  for (const v of [0, 0.6, 4]) assert.doesNotThrow(() => material({ rim: v }), 'rim=' + v + ' (boundary or default) must be accepted');
  assert.doesNotThrow(() => material({ rim: -0 }), 'rim=-0 must be accepted (boundary: not a distinct value from 0)');
  assert.doesNotThrow(() => material({ rim: null }));
  assert.equal(material({ rim: null }).rim, 0.6);
  assert.equal(material({}).rim, 0.6);

  for (const v of [-1, 4.0000001, 5, NaN, Infinity, -Infinity]) {
    assert.throws(() => material({ rim: v }), /lite-depth: material rim must be a finite weight/, 'rim=' + v + ' must throw (boundary N+1 at 4.0000001)');
  }
  // ADVERSARIAL: a numeric-looking string must still fail closed (Number.isFinite
  // does not coerce strings).
  assert.throws(() => material({ rim: '0.5' }), /lite-depth: material rim must be a finite weight/, 'ADVERSARIAL: rim="0.5" (stringly-typed) must throw, not be coerced');
  assert.throws(() => materialFromRamp(LUT, { rim: -1 }), /lite-depth: material rim must be a finite weight/);
});

test('fail-closed: material dash must be an array of finite >=0 segment lengths; non-array/negative/non-finite throws colon-form; mutating the source array after creation does not alias the baked copy', () => {
  assert.doesNotThrow(() => material({ dash: null }), 'dash=null (no dash) must be accepted');
  assert.equal(material({ dash: null }).dash, null);
  assert.doesNotThrow(() => material({}), 'dash omitted must default to null (no dash)');
  assert.equal(material({}).dash, null);
  assert.doesNotThrow(() => material({ dash: [] }), 'dash=[] (empty pattern) must be accepted');
  assert.deepEqual(material({ dash: [0, 5] }).dash, [0, 5], 'dash segment 0 (boundary: >=0 inclusive) must be accepted');

  for (const bad of ['not-an-array', 42, {}]) {
    assert.throws(() => material({ dash: bad }), /lite-depth: material dash must be an array/, 'dash=' + JSON.stringify(bad) + ' must throw');
  }
  for (const seg of [-1, NaN, Infinity, -Infinity]) {
    assert.throws(() => material({ dash: [4, seg] }), /lite-depth: material dash segments must be finite and >= 0/, 'dash segment ' + seg + ' must throw');
  }

  // re-entrant/aliasing boundary: bakeDash must defensively copy, not alias.
  const src = [6, 3];
  const m = material({ dash: src });
  src[0] = 999; src.push(1);
  assert.deepEqual(m.dash, [6, 3], 'mutating the caller-owned source array after material() must NOT change the baked dash (no aliasing)');
});

/* ============================================================================
 * Worker parity (lightweight, mirrors test/28's A6 harness): a hemisphere-
 * mode node shades identically on-thread vs off-thread. The transform pass is
 * what moves off-thread (DepthWorker.js); collectShadedNode/modeFrac run in
 * the SAME main-thread closures on both backends (_frame vs _offthreadFrame),
 * so this is a real, not a vacuous, parity proof: it catches a routing bug
 * where the off-thread dispatch (Depth.js's second `mrec.mode !== 0` compare)
 * drifted from the on-thread one. torture.mjs's phaseH gates the combined
 * polish path's 0-GC/0-alloc property on the real bound Worker separately.
 * ============================================================================
 */
test('Worker parity: a hemisphere-mode node paints byte-identical fillStyle sequence on-thread vs a real bound Worker', async () => {
  const camOpts = { theta: 0.5, phi: 0.9, radius: 8, near: 0.5, far: 100 };
  function build(cap) {
    const s = createStage(cap.ctx, { maxNodes: 8, width: 800, height: 600, camera: camOpts });
    s.addNode(s.geometry(geometry.box(1, 1, 1)), s.material(materialFromRamp(LUT, { mode: 1 })), {});
    return s;
  }

  const refCap = mkCapture();
  const ref = build(refCap);
  ref.frame(DT);
  const refMoves = refCap.moves.slice();
  assert.ok(refMoves.length > 0, 'sanity: the on-thread hemisphere node must paint something');

  const wkCap = mkCapture();
  const wk = build(wkCap);
  const worker = new Worker(WORKER_URL);
  let pending = null;
  wk.useWorker(worker);
  worker.on('message', () => { const r = pending; pending = null; if (r) r(); });
  const roundTrip = () => new Promise((res) => { pending = res; wk.frame(DT); });

  await roundTrip();               // frame 1: bootstrap stall (sends, primes matrices)
  wkCap.moves.length = 0;
  await roundTrip();               // frame 2: primed -- projects (off-thread transform) + shades + paints
  const wkMoves = wkCap.moves.slice();
  await worker.terminate();

  assert.deepEqual(wkMoves, refMoves, 'off-thread hemisphere shading must match on-thread exactly (fillStyle sequence)');
});
