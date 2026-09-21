// Frame-alloc gate for the v3.1.0 "polish" path (hemisphere/rim shade modes +
// blob ground shadows + dashed strokes, all mixed in one scene), isolated in
// its own file -- MODELED ON test/29-sprites-zero-gc.test.js.
//
// WHY NOT maxMinor:0 here (measured, not assumed -- same reasoning as
// test/29's header): a minor GC (scavenge) fires on young-gen fill from ANY
// source -- V8 self-noise, the profiler's own per-frame bookkeeping, JIT --
// not just the body under test. On this runtime GcProfiler heap sampling is
// unsupported (summary.heap.supported === false), so the scavenge COUNT is
// pure timing noise: a real scene drives it to some nonzero minor count
// REGARDLESS of body allocation, and a proven-0-alloc scene of the same size
// trips it exactly the same way. So minor-count cannot distinguish a real
// polish-path leak from scene size. measureAllocs brackets heapUsed around a
// synchronous iteration batch and reports bytes/call -- a real per-frame
// allocation (a stray hemisphere/rim/blob/dash object) shows up as > 0 there;
// the polish path measures a hard 0. Major GC (promotion) IS a reliable leak
// signal and stays gated at 0, same as test/29 and torture.mjs's phaseH.
//
// Skips cleanly without --expose-gc so `npm test` stays green; `npm run
// test:gc` (or `node --expose-gc --test`) engages it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measureAllocs, checkNoGc, GcProfiler } from '@zakkster/lite-gc-profiler';
import { createStage, geometry, material } from '../Depth.js';

const hasGc = typeof globalThis.gc === 'function';
const DT = 1 / 60;
const noop = () => {};
// A ctx that ALSO implements setLineDash (a no-op) so the dash flush path runs
// in the measured window WITHOUT allocating -- omitting it would silently
// route the dash apply through the `_dashCap` capability door and never
// exercise the code this gate exists to prove.
const stubCtx = () => ({
  setTransform: noop, clearRect: noop, beginPath: noop, moveTo: noop, lineTo: noop, closePath: noop,
  fill: noop, stroke: noop, setLineDash: noop,
  set fillStyle(v) {}, set strokeStyle(v) {}, set lineWidth(v) {},
});

// A mixed hemisphere+rim+blob+dash scene: half the box population hemisphere-
// shaded, half rim-shaded, every box a blob-mode shadow caster, plus a handful
// of dashed stroke polylines -- so ONE measured frame op exercises every new
// v3.1.0 term at once, mirroring torture.mjs's buildPolishStage.
function buildPolishStage(N) {
  const stage = createStage(stubCtx(), {
    width: 1280, height: 720, maxNodes: N + 16, maxVerts: (N + 16) * 8, maxDrawFaces: (N + 16) * 8,
    camera: { theta: 0.5, phi: 0.9, radius: 30, near: 0.5, far: 200 },
  });
  const gid = stage.geometry(geometry.box(1, 1, 1));
  const lid = stage.geometry(geometry.polyline([[0, 0, 0], [1, 1, 0], [2, 0, 0], [3, 1, 0]]));
  const hemi = stage.material(material({ r: 120, g: 160, b: 200, mode: 1 }));
  const rim = stage.material(material({ r: 200, g: 120, b: 90, mode: 2, rim: 0.7 }));
  const dash = stage.material(material({ stroke: '#00aaff', lineWidth: 2, dash: [6, 3], fill: false }));
  const smid = stage.material(material({ r: 20, g: 20, b: 24 }));
  stage.setShadowMaterial(smid);
  stage.setShadowMode(1); // blob
  const H = new Array(N);
  const side = Math.ceil(Math.cbrt(N));
  for (let i = 0; i < N; i++) {
    const gx = i % side, gy = (i / side | 0) % side, gz = (i / (side * side) | 0);
    H[i] = stage.addNode(gid, (i % 2) === 0 ? hemi : rim, {
      x: (gx - side / 2) * 1.6, y: (gy - side / 2) * 1.6 + 4, z: (gz - side / 2) * 1.6,
      castShadow: true,
    });
  }
  for (let i = 0; i < 8; i++) stage.addNode(lid, dash, { x: (i - 4) * 1.2, y: -6, z: 0 });
  let f = 0;
  const body = () => { const t = f * 0.016; for (let i = 0; i < N; i++) stage.setEuler(H[i], t, t * 0.7, 0.3); stage.frame(16); f++; };
  return { stage, body };
}

test('frame-alloc gate: a mixed hemisphere+rim+blob+dash scene renders the whole polish path at 0 bytes/call, 0 major GC', { skip: hasGc ? false : 'run with --expose-gc (npm run test:gc)' }, async () => {
  const N = 200;
  const { stage, body } = buildPolishStage(N);

  for (let f = 0; f < 300; f++) body();            // warm the JIT + settle capacity
  assert.ok(stage.stats.facesDrawn > 0, 'precondition: the polish scene must draw real faces');
  assert.ok(stage.stats.shadowFacesDrawn > 0, 'precondition: the blob shadow pass must be exercised (shadowFacesDrawn > 0)');
  globalThis.gc(); globalThis.gc();

  // Primary gate: the authoritative bytes-per-call witness (same as torture's
  // `polishAlloc=... B/op`). A real per-frame allocation is > 0 here.
  const alloc = measureAllocs(body, { iterations: 4096, warmup: 64 });
  assert.equal(alloc.bytesPerCall, 0, 'the mixed polish frame op must allocate 0 bytes/call, got ' + alloc.bytesPerCall + ' B/op (a hemisphere/rim/blob/dash term is allocating)');
  assert.ok(stage.stats.facesDrawn > 0, 'the polish path must still be fully exercised through the measured op');
  assert.ok(stage.stats.shadowFacesDrawn > 0, 'the blob shadow pass must still be exercised through the measured op');

  // Secondary gate: no MAJOR GC over a sustained loop (promotion is the
  // reliable leak signal; minor-count is deliberately not gated -- see header).
  const gc = new GcProfiler().start();
  for (let f = 0; f < 3000; f++) { body(); gc.markFrame(16); }
  await gc.settle(); const sum = gc.summary(); gc.stop();
  const report = checkNoGc(sum, { maxMajor: 0 });
  assert.equal(report.verdict, 'pass', 'major GC in the polish render loop (a leak promotes): major=' + sum.gc.major);
  assert.equal(sum.gc.major, 0, 'major GCs in the polish-only render loop: ' + sum.gc.major);
});

test('frame-alloc gate: a scene with NO polish materials (plain fill only) stays at 0 bytes/call too (the plain path costs nothing)', { skip: hasGc ? false : 'run with --expose-gc (npm run test:gc)' }, async () => {
  const N = 200;
  const stage = createStage(stubCtx(), { width: 1280, height: 720, maxNodes: N + 4, maxVerts: (N + 4) * 8, maxDrawFaces: (N + 4) * 6, camera: { radius: 20 } });
  const gid = stage.geometry(geometry.box(1, 1, 1));
  const mid = stage.material(material({ r: 200, g: 120, b: 90 })); // plain, mode omitted
  const H = new Array(N);
  const side = Math.ceil(Math.cbrt(N));
  for (let i = 0; i < N; i++) {
    const gx = i % side, gy = (i / side | 0) % side, gz = (i / (side * side) | 0);
    H[i] = stage.addNode(gid, mid, { x: (gx - side / 2) * 1.6, y: (gy - side / 2) * 1.6, z: (gz - side / 2) * 1.6 });
  }
  let f = 0;
  const body = () => { const t = f * 0.016; for (let i = 0; i < N; i++) stage.setEuler(H[i], t, t * 0.7, 0.3); stage.frame(16); f++; };

  for (let i = 0; i < 300; i++) body();
  assert.ok(stage.stats.facesDrawn > 0, 'precondition: the plain scene must draw real faces');
  globalThis.gc(); globalThis.gc();

  const alloc = measureAllocs(body, { iterations: 4096, warmup: 64 });
  assert.equal(alloc.bytesPerCall, 0, 'the plain-only frame op must allocate 0 bytes/call, got ' + alloc.bytesPerCall + ' B/op');
});
