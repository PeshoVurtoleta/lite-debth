// Frame-alloc gate for the D8 sprite path (emitSprite + the paint DRAW_SPRITE
// split), isolated in its own file. It gates on measureAllocs' bytes-per-call --
// the SAME authoritative witness test/torture.mjs uses (`alloc=... B/op`) -- plus
// a major-GC check, NOT on the GcProfiler minor-GC COUNT.
//
// WHY NOT maxMinor:0 here (measured, not assumed): a minor GC (scavenge) fires on
// young-gen fill from ANY source -- V8 self-noise, the profiler's own per-frame
// bookkeeping, JIT -- not just the body. On this runtime GcProfiler heap sampling
// is unsupported (summary.heap.supported === false), so the scavenge count is pure
// timing noise: a 200-node scene drives it to minor=10..37 REGARDLESS of body
// allocation, and a proven-0-alloc pure-FACE scene of the same size trips it
// exactly the same way. So minor-count cannot distinguish a real sprite leak from
// scene size. measureAllocs brackets heapUsed around a synchronous iteration batch
// and reports bytes/call -- a real per-sprite allocation shows up as > 0 there and
// scales with node count; the sprite path measures a hard 0. Major GC (promotion)
// IS a reliable leak signal and stays gated at 0. test/26-heightfield-zero-gc keeps
// the older maxMinor:0 shape only because its 1-node scene is too small to surface
// the noise; the sprite path needs a real scene, so it uses the byte witness.
//
// Skips cleanly without --expose-gc so `npm test` stays green; `npm run test:gc`
// (or `node --expose-gc --test`) engages it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measureAllocs, checkNoGc, GcProfiler } from '@zakkster/lite-gc-profiler';
import { createStage, geometry, material } from '../Depth.js';

const hasGc = typeof globalThis.gc === 'function';
const noop = () => { };
const stubCtx = () => ({ setTransform: noop, clearRect: noop, beginPath: noop, moveTo: noop, lineTo: noop, closePath: noop, fill: noop, stroke: noop, set fillStyle(v) { }, set strokeStyle(v) { }, set lineWidth(v) { } });

// A billboard-only scene: NO real-face draw shares the measured op, so any
// bytes/call is attributable to emitSprite + the DRAW_SPRITE paint split alone.
function buildSpriteStage(N) {
  const stage = createStage(stubCtx(), { width: 1280, height: 720, maxNodes: N + 4, maxVerts: (N + 4) * 8, maxDrawFaces: (N + 4) * 6, camera: { radius: 12, near: 0.5, far: 200 } });
  const g = stage.geometry(geometry.box(1, 1, 1)), m = stage.material(material({}));
  const H = new Array(N);
  for (let i = 0; i < N; i++) {
    const th = (i * 2.4) % 6.28, ph = (i * 0.9) % 3.14, r = 2 + (i % 5);
    H[i] = stage.addNode(g, m, {
      x: r * Math.sin(ph) * Math.cos(th), y: r * Math.cos(ph), z: r * Math.sin(ph) * Math.sin(th),
      billboard: true, spriteW: 12, spriteH: 12,
    });
  }
  let f = 0;
  const body = () => { const t = f * 0.016; for (let i = 0; i < N; i++) stage.setEuler(H[i], t, t * 0.7, 0.3); stage.frame(16); f++; };
  return { stage, body };
}

test('frame-alloc gate: a billboard-only scene renders the sprite path at 0 bytes/call (emitSprite + DRAW_SPRITE paint split), 0 major GC', { skip: hasGc ? false : 'run with --expose-gc (npm run test:gc)' }, async () => {
  const N = 200;
  const { stage, body } = buildSpriteStage(N);

  for (let f = 0; f < 300; f++) body();            // warm the JIT + settle capacity
  assert.equal(stage.stats.spritesDrawn, N, 'precondition: all ' + N + ' billboards must be drawn (the sprite path must be exercised), got ' + stage.stats.spritesDrawn);
  globalThis.gc(); globalThis.gc();

  // Primary gate: the authoritative bytes-per-call witness (same as torture's
  // `alloc=... B/op`). A real per-sprite allocation is > 0 here and scales with N.
  const alloc = measureAllocs(body, { iterations: 4096, warmup: 64 });
  assert.equal(alloc.bytesPerCall, 0, 'the sprite frame op must allocate 0 bytes/call, got ' + alloc.bytesPerCall + ' B/op (emitSprite or the DRAW_SPRITE paint split is allocating)');
  assert.equal(stage.stats.spritesDrawn, N, 'the sprite path must still be fully exercised through the measured op');

  // Secondary gate: no MAJOR GC over a sustained loop (promotion is the reliable
  // leak signal; minor-count is deliberately not gated -- see the file header).
  const gc = new GcProfiler().start();
  for (let f = 0; f < 3000; f++) { body(); gc.markFrame(16); }
  await gc.settle(); const sum = gc.summary(); gc.stop();
  const report = checkNoGc(sum, { maxMajor: 0 });
  assert.equal(report.verdict, 'pass', 'major GC in the sprite render loop (a leak promotes): major=' + sum.gc.major);
  assert.equal(sum.gc.major, 0, 'major GCs in the sprite-only render loop: ' + sum.gc.major);
});
