// geometry.heightfield boundary suite. Hand-computed oracles throughout (see
// briefs/heightfield.md + briefs/heightfield-plan.md for the verified math).
// The frame-alloc gate lives in test/27-heightfield-zero-gc.test.js (a solo
// file, like test/04-zero-gc.test.js) -- see the note above item 7 below.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStage, geometry, material } from '../Depth.js';

const noop = () => { };
const stubCtx = () => ({ setTransform: noop, clearRect: noop, beginPath: noop, moveTo: noop, lineTo: noop, closePath: noop, fill: noop, stroke: noop, set fillStyle(v) { }, set strokeStyle(v) { }, set lineWidth(v) { } });
const faceIdx = (g, fi) => Array.from(g.faceVerts.slice(g.faceVertOffset[fi], g.faceVertOffset[fi + 1]));

/* ---- 1. fixture: exact verts + faces + radius (3x2 flat grid) ---- */

test('fixture: 3x2 flat grid builds exact verts + faces + radius', () => {
  const g = geometry.heightfield([0, 0, 0, 0, 0, 0], 3, 2);
  assert.equal(g.V, 6);
  assert.equal(g.F, 2);
  const expected = [-.5, 0, .5, 0, 0, .5, .5, 0, .5, -.5, 0, -.5, 0, 0, -.5, .5, 0, -.5];
  for (let i = 0; i < expected.length; i++) assert.equal(g.verts[i], expected[i], 'vert[' + i + ']');
  assert.deepEqual(faceIdx(g, 0), [0, 1, 4, 3]);
  assert.deepEqual(faceIdx(g, 1), [1, 2, 5, 4]);
  assert.ok(Math.abs(g.radius - Math.sqrt(0.5)) < 1e-6, 'radius ' + g.radius);
});

/* ---- 2. vert/face counts: 8x8 flat grid ---- */

test('vert/face counts: 8x8 flat grid -> V=64 F=49', () => {
  const g = geometry.heightfield(new Array(64).fill(3), 8, 8);
  assert.equal(g.V, 64);
  assert.equal(g.F, 49);
});

/* ---- 3. winding: every face normal is +y (the z-sign-inversion guard) ---- */

test('winding: 8x8 flat grid every face normal is +y within 1e-6', () => {
  const g = geometry.heightfield(new Array(64).fill(2.5), 8, 8);
  assert.equal(g.F, 49);
  for (let i = 0; i < g.F; i++) {
    const nx = g.faceNormal[i * 3], ny = g.faceNormal[i * 3 + 1], nz = g.faceNormal[i * 3 + 2];
    assert.ok(Math.abs(nx) < 1e-6, 'face ' + i + ' nx=' + nx);
    assert.ok(Math.abs(ny - 1) < 1e-6, 'face ' + i + ' ny=' + ny);
    assert.ok(Math.abs(nz) < 1e-6, 'face ' + i + ' nz=' + nz);
  }
});

/* ---- 4. yScale / yBase fixture ---- */

test('yScale/yBase: world y = h*yScale + yBase', () => {
  const z = [0, 1, 2, 3, 4, 5];
  const g = geometry.heightfield(z, 3, 2, { yScale: 2, yBase: 10 });
  for (let i = 0; i < z.length; i++) {
    const expected = z[i] * 2 + 10;
    assert.ok(Math.abs(g.verts[i * 3 + 1] - expected) < 1e-3, 'y[' + i + ']=' + g.verts[i * 3 + 1] + ' expected ' + expected);
  }
});

/* ---- 5. holes ---- */

test('holes: NaN at index 5 removes exactly the 4 touching quads', () => {
  const z = new Array(16).fill(0); z[5] = NaN;
  const g = geometry.heightfield(z, 4, 4, { holes: true });
  assert.equal(g.F, 5);
  const cornerA = []; for (let i = 0; i < g.F; i++) cornerA.push(g.faceVerts[g.faceVertOffset[i]]);
  assert.deepEqual(cornerA, [2, 6, 8, 9, 10]);
});

test('holes: +Infinity behaves identically to NaN', () => {
  const z = new Array(16).fill(0); z[5] = Infinity;
  const g = geometry.heightfield(z, 4, 4, { holes: true });
  assert.equal(g.F, 5);
  const cornerA = []; for (let i = 0; i < g.F; i++) cornerA.push(g.faceVerts[g.faceVertOffset[i]]);
  assert.deepEqual(cornerA, [2, 6, 8, 9, 10]);
});

test('holes: -Infinity behaves identically to NaN', () => {
  const z = new Array(16).fill(0); z[5] = -Infinity;
  const g = geometry.heightfield(z, 4, 4, { holes: true });
  assert.equal(g.F, 5);
  const cornerA = []; for (let i = 0; i < g.F; i++) cornerA.push(g.faceVerts[g.faceVertOffset[i]]);
  assert.deepEqual(cornerA, [2, 6, 8, 9, 10]);
});

test('holes:false throws naming the offending index on the same NaN input', () => {
  const z = new Array(16).fill(0); z[5] = NaN;
  assert.throws(() => geometry.heightfield(z, 4, 4, { holes: false }), /lite-depth:.*index 5/);
});

test('holes: a grid-corner missing vertex drops exactly 1 quad (fewer than 4)', () => {
  const z = new Array(16).fill(0); z[0] = NaN;
  const g = geometry.heightfield(z, 4, 4, { holes: true });
  assert.equal(g.F, 8);
  const cornerA = []; for (let i = 0; i < g.F; i++) cornerA.push(g.faceVerts[g.faceVertOffset[i]]);
  assert.deepEqual(cornerA, [1, 2, 4, 5, 6, 8, 9, 10]);
});

test('holes: fully-holed field -> F===0, node still frames without error', () => {
  const g = geometry.heightfield(new Array(16).fill(NaN), 4, 4, { holes: true });
  assert.equal(g.V, 16);
  assert.equal(g.F, 0);
  const stage = createStage(stubCtx(), { width: 200, height: 150, maxNodes: 4, maxVerts: 64, maxDrawFaces: 16 });
  const gid = stage.geometry(g), mid = stage.material(material({}));
  stage.addNode(gid, mid, {});
  assert.doesNotThrow(() => stage.frame(16));
  assert.equal(stage.stats.facesDrawn, 0);
});

/* ---- 6. door matrix ---- */

test('door: non-integer cols throws naming cols', () => {
  assert.throws(() => geometry.heightfield([0, 0, 0, 0], 2.5, 2), /cols/);
});

test('door: cols<2 throws naming cols', () => {
  assert.throws(() => geometry.heightfield([0, 0], 1, 2), /cols/);
});

test('door: rows<2 throws naming rows', () => {
  assert.throws(() => geometry.heightfield([0, 0], 2, 1), /rows/);
});

test('door: non-integer rows throws naming rows', () => {
  assert.throws(() => geometry.heightfield([0, 0, 0, 0, 0, 0], 2, 1.5), /rows/);
});

test('door: cols*rows > z.length throws naming z.length', () => {
  assert.throws(() => geometry.heightfield(new Array(8).fill(0), 3, 3), /z\.length/);
});

test('door: z=null throws', () => {
  assert.throws(() => geometry.heightfield(null, 2, 2), /lite-depth:/);
});

test('door: z with no numeric .length throws', () => {
  assert.throws(() => geometry.heightfield(new Set([1, 2, 3, 4]), 2, 2), /lite-depth:/);
});

/* ---- boundary matrix: 0, 1, N-1, N, N+1, empty, null, undefined, NaN, -0 ---- */

test('boundary 0: cols=0 throws', () => {
  assert.throws(() => geometry.heightfield([0, 0], 0, 2), /cols/);
});

test('boundary 0: rows=0 throws', () => {
  assert.throws(() => geometry.heightfield([0, 0], 2, 0), /rows/);
});

test('boundary 1: cols=1 throws (below the N-1 minimum)', () => {
  assert.throws(() => geometry.heightfield([0, 0], 1, 2), /cols/);
});

test('boundary N: minimal valid 2x2 grid succeeds', () => {
  const g = geometry.heightfield([0, 1, 2, 3], 2, 2);
  assert.equal(g.V, 4);
  assert.equal(g.F, 1);
});

test('boundary N: cols*rows === z.length exactly succeeds (not > )', () => {
  assert.doesNotThrow(() => geometry.heightfield(new Array(9).fill(0), 3, 3));
});

test('boundary N+1: cols*rows === z.length+1 throws', () => {
  assert.throws(() => geometry.heightfield(new Array(8).fill(0), 3, 3), /z\.length/);
});

test('boundary empty: z=[] throws', () => {
  assert.throws(() => geometry.heightfield([], 2, 2), /z\.length/);
});

test('boundary null: z=null throws', () => {
  assert.throws(() => geometry.heightfield(null, 2, 2), /lite-depth:/);
});

test('boundary undefined: z=undefined throws', () => {
  assert.throws(() => geometry.heightfield(undefined, 2, 2), /lite-depth:/);
});

test('boundary undefined: cols=undefined throws naming cols', () => {
  assert.throws(() => geometry.heightfield([0, 0, 0, 0], undefined, 2), /cols/);
});

test('boundary NaN: cols=NaN throws naming cols', () => {
  assert.throws(() => geometry.heightfield([0, 0, 0, 0], NaN, 2), /cols/);
});

test('boundary NaN: rows=NaN throws naming rows', () => {
  assert.throws(() => geometry.heightfield([0, 0, 0, 0], 2, NaN), /rows/);
});

test('boundary -0: cols=-0 throws naming cols (integer, but < 2)', () => {
  assert.throws(() => geometry.heightfield([0, 0, 0, 0], -0, 2), /cols/);
});

test('boundary -0: height -0 is a valid finite value, not a hole', () => {
  const g = geometry.heightfield([-0, 1, 2, 3], 2, 2, { holes: true });
  assert.equal(g.F, 1, 'the single quad must survive: -0 is finite, not a hole');
  assert.equal(g.verts[1], 0);
});

/* ---- duplicate-build / re-entrancy / adversarial (dispose has no analog on a
   pure cold builder with no handle and no iterator -- these substitute the
   closest measurable equivalents) ---- */

test('duplicate-build analog (no dispose exists): two builds from one source are independent objects', () => {
  const z = [0, 1, 2, 3, 4, 5];
  const g1 = geometry.heightfield(z, 3, 2);
  const g2 = geometry.heightfield(z, 3, 2);
  assert.notEqual(g1.verts, g2.verts, 'each build must own an independent Float32Array');
  assert.deepEqual(Array.from(g1.verts), Array.from(g2.verts));
});

test('re-entrant read: a self-mutating getter observed mid-scan does not corrupt or throw', () => {
  // Proxy z: reading index i mutates index i+1 BEFORE the builder reads it --
  // the closest analog to "mutate during iteration" this synchronous, single-
  // pass builder exposes. Proves single-pass, no re-read, no prescan.
  const backing = new Array(16).fill(1);
  const z = new Proxy(backing, {
    get(t, prop) {
      if (typeof prop === 'string' && /^\d+$/.test(prop)) {
        const i = Number(prop);
        if (i + 1 < t.length) t[i + 1] = i + 100;
      }
      return Reflect.get(t, prop);
    },
  });
  let g;
  assert.doesNotThrow(() => { g = geometry.heightfield(z, 4, 4); });
  assert.equal(g.V, 16);
  assert.ok(Math.abs(g.verts[1] - 1) < 1e-6, 'index 0 must see the pre-mutation value');
  // read(i) for i>=1 observes the value the PRECEDING read just wrote via its
  // own side effect (t[i] was set to (i-1)+100 during the read of index i-1) --
  // i.e. read(i) === i+99, one behind the naive "i+100" guess. Hand-traced and
  // reproduced here as the measured oracle, not assumed.
  for (let i = 1; i < 16; i++) assert.ok(Math.abs(g.verts[i * 3 + 1] - (i + 99)) < 1e-6, 'index ' + i + ' got ' + g.verts[i * 3 + 1]);
});

test('re-entrant write: a getter that throws mid-build propagates, no partial geometry escapes', () => {
  const backing = new Array(16).fill(0);
  const z = new Proxy(backing, {
    get(t, prop) { if (prop === '5') throw new Error('boom-mid-scan'); return Reflect.get(t, prop); },
  });
  assert.throws(() => geometry.heightfield(z, 4, 4), /boom-mid-scan/);
});

test('adversarial (not in the brief): sparse-array undefined slots are treated as holes, not a crash', () => {
  // The brief only names NaN / +-Infinity as hole triggers. A sparse JS array's
  // unset slots read back `undefined`, and Number.isFinite(undefined) is false --
  // the SAME hole path silently fires for a footgun the brief never named.
  const z = new Array(16); // fully sparse
  z[0] = 0; z[1] = 0; z[4] = 0; z[5] = 0; // only cell (0,0)'s 4 corners are set
  const g = geometry.heightfield(z, 4, 4, { holes: true });
  assert.equal(g.F, 1);
  assert.equal(g.faceVerts[g.faceVertOffset[0]], 0);
});

test('adversarial: sparse array + holes:false throws naming the first unset index', () => {
  const z = new Array(16); z[0] = 0;
  assert.throws(() => geometry.heightfield(z, 4, 4, { holes: false }), /lite-depth:.*index 1 with/);
});

/* ---- 8. immutability: post-build source mutation must not leak in ---- */

test('immutability: mutating the source z after build does not change g.verts', () => {
  const z = [0, 1, 2, 3, 4, 5];
  const g = geometry.heightfield(z, 3, 2);
  const snapshot = g.verts.slice();
  for (let i = 0; i < z.length; i++) z[i] = 999;
  assert.deepEqual(Array.from(g.verts), Array.from(snapshot));
});

/* ---- 9. checked arena: pre-node builder is unaffected by { checked: true } ---- */

test('checked arena: a heightfield node spawns/frames/despawns under { checked: true }', () => {
  const stage = createStage(stubCtx(), { width: 400, height: 300, maxNodes: 8, maxVerts: 512, maxDrawFaces: 512, checked: true });
  const g = geometry.heightfield([0, 0.5, 1, 0, 0.5, 1], 3, 2);
  const gid = stage.geometry(g), mid = stage.material(material({}));
  const h = stage.addNode(gid, mid, { x: 0 });
  assert.doesNotThrow(() => stage.frame(16));
  assert.doesNotThrow(() => stage.remove(h));
  assert.ok(!stage.arena.isAlive(h));
});

// The frame-alloc gate (item 7 in the plan) lives in its own file --
// test/27-heightfield-zero-gc.test.js -- for the same reason test/04 is a
// solo file: a GcProfiler window measures WHATEVER V8 scavenges while it is
// open, and 38 preceding tests' typed-array/Proxy/throw churn in this file
// leaves young-gen residue that lands as nondeterministic minor GCs (4, 18,
// 18 across three measured tries) inside a tail-of-file window even after a
// 12-tick hard gc()+setImmediate() settle. Reordering the identical test to
// run FIRST in this file (before any other test's garbage exists) passes
// clean at major=0/minor=0 every time -- proof this is cross-test GC-timing
// noise, not a builder allocation. See test/27 for the isolated gate.
