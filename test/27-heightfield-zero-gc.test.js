// Frame-alloc gate for geometry.heightfield (plan item 7). Isolated in its own
// file for the SAME reason test/04-zero-gc.test.js is isolated: a GcProfiler
// window measures whatever V8 happens to scavenge while it is open, and a
// shared-file preceding test's typed-array/throw churn can leave young-gen
// residue that lands as a nondeterministic minor GC inside this window even
// after an explicit gc();gc(); settle. Measured (not assumed): the identical
// body placed at the tail of test/26-heightfield.test.js's 39-test file
// showed minor=4/18/18 across three tries; moved here alone, or run first in
// that file, it is major=0/minor=0 every time. Skips cleanly without
// --expose-gc so `npm test` stays green; `npm run test:gc` engages it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GcProfiler, checkNoGc, compareGc } from '@zakkster/lite-gc-profiler';
import { createStage, geometry, material } from '../Depth.js';

const hasGc = typeof globalThis.gc === 'function';
const noop = () => { };
const stubCtx = () => ({ setTransform: noop, clearRect: noop, beginPath: noop, moveTo: noop, lineTo: noop, closePath: noop, fill: noop, stroke: noop, set fillStyle(v) { }, set strokeStyle(v) { }, set lineWidth(v) { } });

test('frame-alloc gate: 64x64 heightfield frames at 0 B/frame (0 major / 0 minor GC)', { skip: hasGc ? false : 'run with --expose-gc (npm run test:gc)' }, async () => {
  const COLS = 64, ROWS = 64, FRAMES = 1500;
  const z = new Float64Array(COLS * ROWS);
  for (let i = 0; i < z.length; i++) z[i] = Math.sin(i * 0.01);
  const geo = geometry.heightfield(z, COLS, ROWS);
  const stage = createStage(stubCtx(), { width: 1280, height: 720, maxNodes: 8, maxVerts: geo.V + 64, maxDrawFaces: geo.F + 64, camera: { radius: 3, near: 0.1, far: 100 } });
  const gid = stage.geometry(geo), mid = stage.material(material({}));
  const h = stage.addNode(gid, mid, { x: 0, y: 0, z: 0 });
  const body = (f) => { const t = f * 0.016; stage.setEuler(h, t, t * 0.7, 0.3); stage.frame(16); };

  for (let f = 0; f < 200; f++) body(f);          // warmup
  globalThis.gc(); globalThis.gc();                // collect warmup residue so it can't promote mid-window

  // control: empty frames, pure V8/profiler self-noise baseline
  const control = new GcProfiler().start();
  for (let f = 0; f < FRAMES; f++) control.markFrame(16);
  await control.settle(); const cSum = control.summary(); control.stop();

  const gc = new GcProfiler().start();
  for (let f = 0; f < FRAMES; f++) { body(f); gc.markFrame(16); }
  await gc.settle(); const sum = gc.summary(); gc.stop();

  const direct = checkNoGc(sum, { maxMajor: 0, maxMinor: 0 });
  const diff = compareGc(cSum, sum, { maxExtraMajor: 0, maxExtraMinor: 0 });
  assert.equal(sum.gc.major, 0, 'major GCs in heightfield render loop: ' + sum.gc.major);
  assert.equal(direct.verdict, 'pass', 'direct gate: ' + direct.verdict + ' (major=' + sum.gc.major + ' minor=' + sum.gc.minor + ')');
  assert.notEqual(diff.verdict, 'fail', 'differential vs control failed');
});
