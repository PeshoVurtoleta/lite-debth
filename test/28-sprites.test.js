/**
 * D8 "Sprites" -- v3.0.0 falsifiable-assertion suite (briefs/sprites-plan.md
 * A1-A8, briefs/sprites.md). Every assertion reads REAL runtime state (the
 * actual draw list / clipXY scratch / nodeBox lane a real frame() produced),
 * mirroring test/24-lane-freeze.test.js's "measure the real shape" discipline
 * -- never a reimplementation of emitSprite's own math.
 *
 * DRAW_SPRITE (0xFFFFFFFC) is not exported; it is a documented constant
 * (LANES.md "Draw sentinels" table), reproduced here the same way test/24
 * reproduces DEPTH_BITS/DEPTH_MAX -- a frozen contract value, not an
 * implementation guess.
 *
 * @license MIT
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import {
  createStage, geometry, material, LANE_VERSION, version,
} from '../Depth.js';

const DT = 1 / 60;
const DRAW_SPRITE = 0xFFFFFFFC;
const WORKER_URL = new URL('../DepthWorker.js', import.meta.url);
const SPRITE_DEFAULT_PX = 16;

function makeCtx() {
  return {
    fillStyle: '', strokeStyle: '', lineWidth: 1,
    setTransform() {}, clearRect() {}, beginPath() {},
    moveTo() {}, lineTo() {}, closePath() {}, fill() {}, stroke() {},
  };
}

// Reads the ONE DRAW_SPRITE entry for a given billboard handle out of a real,
// already-framed stage's draw list -- key + explicit-vertex quad, straight
// from the clipXY/clipRef scratch emitSprite itself writes into.
function spriteEntry(stage, bbHandle) {
  const d = stage.nodes.idx(bbHandle);
  const order = stage._order, dc = stage._drawCount;
  const face = stage._draw.face, node = stage._draw.node, key = stage._draw.key;
  for (let i = 0; i < dc; i++) {
    const e = order[i];
    if (face[e] === DRAW_SPRITE && node[e] === d) {
      const ref = stage._draw.clipRef[e], w0 = ref >>> 5, cw = stage._draw.clipXY;
      return {
        e, key: key[e],
        quad: [cw[w0 * 2], cw[w0 * 2 + 1], cw[(w0 + 2) * 2], cw[(w0 + 2) * 2 + 1]], // [x0,y0,x1,y1]
      };
    }
  }
  return null;
}

// ============================================================================
// A1 / A3 -- routing: a billboard draws NO geometry faces, exactly ONE
// DRAW_SPRITE entry; a real cube in the same scene draws its faces normally.
// ============================================================================

test('A1/A3 routing: mixed scene (1 billboard + 1 cube) -> exactly 1 DRAW_SPRITE entry, ZERO real-face entries for the billboard, spritesDrawn counts only the sprite', () => {
  const s = createStage(makeCtx(), { maxNodes: 8, width: 800, height: 600, camera: { theta: 0.4, phi: 1.0, radius: 12, near: 0.5, far: 200 } });
  const gid = s.geometry(geometry.box(1, 1, 1));
  const mid = s.material(material({}));
  const cube = s.addNode(gid, mid, { x: -1, y: 0, z: 0 });
  const bb = s.addNode(gid, mid, { x: 1, y: 0, z: 0, billboard: true, spriteW: 20, spriteH: 20 });
  void cube;
  s.frame(DT);

  const bd = s.nodes.idx(bb);
  const order = s._order, dc = s._drawCount, face = s._draw.face, node = s._draw.node;
  let spriteEntries = 0, faceEntriesForBillboard = 0, faceEntriesTotal = 0;
  for (let i = 0; i < dc; i++) {
    const e = order[i];
    if (face[e] === DRAW_SPRITE) spriteEntries++;
    else { faceEntriesTotal++; if (node[e] === bd) faceEntriesForBillboard++; }
  }
  assert.equal(spriteEntries, 1, 'exactly one DRAW_SPRITE entry');
  assert.equal(faceEntriesForBillboard, 0, 'zero real-face entries for the billboard dense index -- its geometry faces must never appear');
  assert.equal(s.stats.spritesDrawn, 1, 'spritesDrawn must count exactly the one sprite');
  assert.ok(faceEntriesTotal > 0, 'sanity: the cube must have drawn SOME real faces');
  assert.equal(s.stats.facesDrawn, faceEntriesTotal, 'facesDrawn must count only the cube faces, never the sprite');
});

// ============================================================================
// A2 (MONEY) -- screen-space sizing is invariant to camera radius; a same-
// pose cube's projected width scales by the radius ratio instead.
// ============================================================================

test('A2 MONEY: billboard screen quad is IDENTICAL at camera radius 10 and 40 (f64-close); a same-pose cube scales ~4x', () => {
  const CANVAS_W = 800, CANVAS_H = 600, NEAR = 1, FAR = 200;

  function build(radius) {
    const s = createStage(makeCtx(), { maxNodes: 8, width: CANVAS_W, height: CANVAS_H, camera: { theta: 0.7, phi: 1.05, radius, near: NEAR, far: FAR } });
    s.dirtyRect = true;
    const gid = s.geometry(geometry.box(1, 1, 1));
    const mid = s.material(material({}));
    const cube = s.addNode(gid, mid, { x: 0, y: 0, z: 0 });
    // Shrunk well below the radius (0.05 vs radius>=10): a full-size 1x1x1 cube's
    // own DEPTH EXTENT (its near/far corners sit at meaningfully different view-z)
    // skews a screen-AABB-width ratio away from the pure 1/radius law by several
    // percent -- real perspective, not a bug, but noise for THIS oracle. Shrinking
    // the cube keeps its corners at effectively one depth so the measured ratio
    // isolates the radius scaling this assertion is about.
    s.setScale(cube, 0.05, 0.05, 0.05);
    const bb = s.addNode(gid, mid, { x: 0, y: 0, z: 0, billboard: true, spriteW: 32, spriteH: 16 });
    s.frame(DT);
    return { s, cube, bb };
  }

  const r10 = build(10), r40 = build(40);

  // Independent geometric oracle (not a reimplementation of emitSprite): the
  // camera always looks AT its target (0,0,0) and the node sits exactly AT
  // the target, so the eye offset is parallel to the view z-axis and
  // orthogonal to the view x/y axes by construction of the look-at basis --
  // the projected view-space x/y of the target are EXACTLY zero at any
  // radius, so the projected screen center is exactly the canvas half-extent
  // regardless of radius.
  const cx = CANVAS_W / 2, cy = CANVAS_H / 2;

  const q10 = spriteEntry(r10.s, r10.bb), q40 = spriteEntry(r40.s, r40.bb);
  assert.ok(q10 && q40, 'both rigs must have emitted a sprite entry');

  const EPS = 1e-6;
  for (let i = 0; i < 4; i++) {
    assert.ok(Math.abs(q10.quad[i] - q40.quad[i]) < EPS,
      'sprite quad[' + i + '] must be IDENTICAL at radius 10 vs 40 -- got ' + q10.quad[i] + ' vs ' + q40.quad[i]);
  }
  assert.ok(Math.abs(q10.quad[0] - (cx - 16)) < 1e-3, 'x0 must be center-16');
  assert.ok(Math.abs(q10.quad[1] - (cy - 8)) < 1e-3, 'y0 must be center-8');
  assert.ok(Math.abs(q10.quad[2] - (cx + 16)) < 1e-3, 'x1 must be center+16');
  assert.ok(Math.abs(q10.quad[3] - (cy + 8)) < 1e-3, 'y1 must be center+8');

  // Contrast: the same-pose CUBE's projected screen width DOES scale, by the
  // radius ratio (40/10 = 4.00) -- measured from the real per-node screen box
  // (nodeBox) a real frame() wrote, never re-derived analytically.
  const cd10 = r10.s.nodes.idx(r10.cube), cd40 = r40.s.nodes.idx(r40.cube);
  const b10 = r10.s._draw.box, b40 = r40.s._draw.box;
  const w10 = b10[(cd10 << 2) + 2] - b10[cd10 << 2];
  const w40 = b40[(cd40 << 2) + 2] - b40[cd40 << 2];
  assert.ok(w10 > 0 && w40 > 0, 'both cubes must have a real projected width');
  const ratio = w10 / w40;
  assert.ok(Math.abs(ratio - 4.0) < 0.05, 'cube projected width ratio (r10/r40) must be ~4.00 (world-space shrink-with-depth), got ' + ratio);
});

// ============================================================================
// A4 -- fail-closed doors.
// ============================================================================

// Boundary matrix for the size doors: 0, negative, NaN, -0 (finite but not >0),
// +/-Infinity (not finite), null (not zero / not finite).
const BAD_SIZES = [0, -1, NaN, -0, Infinity, -Infinity, null];

test('A4 fail-closed: setSpriteSize throws colon-form naming the arg, for a dead handle and every non-finite/<=0 w or h', () => {
  const s = createStage(makeCtx(), { maxNodes: 4 });
  const gid = s.geometry(geometry.box(1, 1, 1));
  const mid = s.material(material({}));
  const h = s.addNode(gid, mid, {});

  for (const v of BAD_SIZES) {
    assert.throws(() => s.setSpriteSize(h, v, 10), /lite-depth: setSpriteSize: w=/, 'w=' + v + ' must throw colon-form naming w');
    assert.throws(() => s.setSpriteSize(h, 10, v), /lite-depth: setSpriteSize: h=/, 'h=' + v + ' must throw colon-form naming h');
    assert.equal(s.nodes.data.spriteW[s.nodes.idx(h)], SPRITE_DEFAULT_PX, 'a refused setSpriteSize must not have mutated spriteW');
    assert.equal(s.nodes.data.spriteH[s.nodes.idx(h)], SPRITE_DEFAULT_PX, 'a refused setSpriteSize must not have mutated spriteH');
  }

  s.remove(h);
  assert.throws(() => s.setSpriteSize(h, 10, 10), /lite-depth: setSpriteSize\(h, w, h\) refused/,
    'a dead/recycled handle must be refused (colon-form, isAlive check) before any lane write');
});

test('A4 fail-closed: addNode({ billboard, spriteW/spriteH }) rejects the same non-finite/<=0 boundary values, colon-form naming the arg', () => {
  // maxNodes generously oversized: per the ADVERSARIAL finding below, EVERY one
  // of these throws also leaks one orphaned arena slot (addNode spawns before
  // validating), so a tight capacity here would itself run out of memory and
  // mask the per-value message assertion this test is actually checking. The
  // leak itself is isolated in its own ADVERSARIAL test, not re-asserted here.
  const s = createStage(makeCtx(), { maxNodes: 64 });
  const gid = s.geometry(geometry.box(1, 1, 1));
  const mid = s.material(material({}));
  for (const v of BAD_SIZES) {
    assert.throws(() => s.addNode(gid, mid, { billboard: true, spriteW: v }), /lite-depth: addNode: spriteW=/, 'addNode spriteW=' + v + ' must throw');
    assert.throws(() => s.addNode(gid, mid, { billboard: true, spriteH: v }), /lite-depth: addNode: spriteH=/, 'addNode spriteH=' + v + ' must throw');
  }
});

// ADVERSARIAL FINDING (not in the plan's literal wording, but implied by the
// package law "fail closed on every unverified state"): addNode calls
// arena.spawn() + nodes.add() BEFORE validating spriteW/spriteH, so a REJECTED
// addNode({ billboard, spriteW: <bad> }) still leaves a live, unreachable
// arena node behind -- the caller never receives a handle to clean it up. This
// is a genuine partial-mutation-before-throw defect, not a measurement gap.
// Left RED deliberately: reviewer/coder must decide whether to validate before
// spawn or roll back on throw.
test('ADVERSARIAL A4: a REJECTED addNode (bad spriteW) must leave NO orphaned live node behind (arena.activeCount unchanged)', () => {
  const s = createStage(makeCtx(), { maxNodes: 8 });
  const gid = s.geometry(geometry.box(1, 1, 1));
  const mid = s.material(material({}));
  const before = s.arena.activeCount;
  assert.throws(() => s.addNode(gid, mid, { billboard: true, spriteW: -1 }));
  assert.equal(s.arena.activeCount, before,
    'a thrown addNode must not leave an unreachable live arena slot behind (found: activeCount went from ' +
    before + ' to ' + s.arena.activeCount + ')');
});

test('A4 fail-closed: a billboard center behind the near plane is SKIPPED -- no entry, no crash, never a phantom quad', () => {
  const s = createStage(makeCtx(), { maxNodes: 4, width: 800, height: 600, camera: { theta: 0, phi: Math.PI / 2, radius: 12, near: 0.5, far: 200 } });
  const gid = s.geometry(geometry.box(1, 1, 1));
  const mid = s.material(material({}));
  // DOWN_Z camera: cvz = worldZ - 12. z=12.3 -> cvz=+0.3 (behind near=0.5).
  // Scale inflated so the bounding-sphere coarse door does not reject the
  // whole node first -- isolating emitSprite's OWN `cvz <= -near` fail-closed
  // door (the coarse door and the sprite door answer different questions).
  const h = s.addNode(gid, mid, { x: 0, y: 0, z: 12.3, billboard: true, spriteW: 20, spriteH: 20 });
  s.setScale(h, 20, 20, 20);
  s.frame(DT);
  assert.equal(s.stats.nodesCulled, 0, 'sanity: the coarse bounding-sphere door must NOT have rejected this node');
  assert.equal(s.stats.spritesDrawn, 0, 'a behind-near billboard center must draw nothing');
  assert.equal(s._drawCount, 0, 'no phantom draw entry for a behind-near billboard');
});

test('A4 fail-closed: a non-finite projected center is SKIPPED -- no entry, no crash, never a phantom quad', () => {
  const s = createStage(makeCtx(), { maxNodes: 4, width: 800, height: 600, camera: { theta: 0.3, phi: 1.0, radius: 10, near: 1, far: 200 } });
  const gid = s.geometry(geometry.box(1, 1, 1));
  const mid = s.material(material({}));
  s.addNode(gid, mid, { x: 0, y: 0, z: 0, billboard: true, spriteW: 20, spriteH: 20 });
  s.frame(DT);
  assert.equal(s.stats.spritesDrawn, 1, 'sanity: this billboard draws normally first');

  // Corrupt ONLY the view x-translation (V[3]) -- cvz (built from V[8..11]) stays
  // finite, so the coarse per-node door still passes the node through; emitSprite's
  // OWN `Number.isFinite(cx)` door is what must catch this.
  s.camera.view[3] = NaN;
  s.frame(DT);
  assert.equal(s.stats.nodesInvalid, 0, 'a corrupted VIEW matrix is not a pose-lane NaN -- the per-node pose finiteness gate must not fire');
  assert.equal(s.stats.spritesDrawn, 0, 'a non-finite projected center must be skipped');
  assert.equal(s._drawCount, 0, 'no phantom entry for a NaN projected center');
});

// ============================================================================
// A5 -- pick / nearest / pickSet resolve a billboard's screen quad.
// ============================================================================

test('A5 pick: a point inside the quad resolves via pick()/nearest(); a point just outside the edge does not; the EXACT edge hits; pickSet includes it', () => {
  const s = createStage(makeCtx(), { maxNodes: 4, width: 800, height: 600, camera: { theta: 0.2, phi: 1.0, radius: 10, near: 1, far: 200 } });
  s.dirtyRect = true;
  const gid = s.geometry(geometry.box(1, 1, 1));
  const mid = s.material(material({}));
  const h = s.addNode(gid, mid, { x: 0, y: 0, z: 0, billboard: true, spriteW: 32, spriteH: 16, pickable: true });
  s.frame(DT);

  const d = s.nodes.idx(h);
  const box = s._draw.box, j = d << 2;
  const x0 = box[j], y0 = box[j + 1], x1 = box[j + 2], y1 = box[j + 3];
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;

  const out = new Int32Array(1);
  assert.equal(s.pick(cx, cy, out), 1, 'a point at the quad center must hit');
  assert.equal(out[0], d);

  // Exact-edge pick (froundOut/wantBox parity: the f32 box is expanded OUTWARD
  // from the f64 truth, so an exact-edge query must never miss).
  assert.equal(s.pick(x0, y0, out), 1, 'exact top-left edge must hit (inclusive box compare)');
  assert.equal(out[0], d);
  assert.equal(s.pick(x1, y1, out), 1, 'exact bottom-right edge must hit');
  assert.equal(out[0], d);

  assert.equal(s.pick(x0 - 1, cy, out), 0, 'a point 1px outside the left edge must NOT hit');
  assert.equal(s.pick(x1 + 1, cy, out), 0, 'a point 1px outside the right edge must NOT hit');
  assert.equal(s.pick(cx, y0 - 1, out), 0, 'a point 1px outside the top edge must NOT hit');
  assert.equal(s.pick(cx, y1 + 1, out), 0, 'a point 1px outside the bottom edge must NOT hit');

  assert.equal(s.nearest(cx, cy, 5), d, 'nearest() must resolve the same node from inside the quad');
  assert.equal(s.nearest(x0 - 100, cy, 5), -1, 'nearest() must return -1 far outside the radius');

  const pset = new Int32Array(4);
  const n = s.pickSet(pset);
  assert.ok(n >= 1 && Array.from(pset.slice(0, n)).includes(d), 'pickSet must include the pickable non-culled billboard');
});

// ============================================================================
// A6 -- Worker parity: sprite quad + sort key + spritesDrawn match on-thread.
// ============================================================================

function buildParityScene(ctx) {
  const s = createStage(ctx, { maxNodes: 8, width: 800, height: 600, camera: { theta: 0.5, phi: 1.0, radius: 14, near: 1, far: 200 } });
  const g = s.geometry(geometry.box(1, 1, 1)), m = s.material(material({ r: 180, g: 120, b: 90 }));
  const cube = s.addNode(g, m, { x: -2, y: 0, z: 0 });
  const bb = s.addNode(g, m, { x: 1, y: 0.5, z: 0, billboard: true, spriteW: 24, spriteH: 18 });
  void cube;
  return { stage: s, bb };
}

test('A6 Worker parity: bound-Worker sprite output (quad + sort key + spritesDrawn) is identical to the on-thread path', async () => {
  const ref = buildParityScene(makeCtx());
  ref.stage.frame(DT);

  const wk = buildParityScene(makeCtx());
  const worker = new Worker(WORKER_URL);
  let pending = null;
  wk.stage.useWorker(worker);
  worker.on('message', () => { const r = pending; pending = null; if (r) r(); });
  const roundTrip = () => new Promise((res) => { pending = res; wk.stage.frame(DT); });
  await roundTrip();   // frame 1: bootstrap stall (sends, primes matrices)
  await roundTrip();   // frame 2: primed -- projects + paints

  const refInfo = spriteEntry(ref.stage, ref.bb);
  const wkInfo = spriteEntry(wk.stage, wk.bb);
  await worker.terminate();

  assert.ok(refInfo, 'sanity: on-thread must have emitted a sprite entry');
  assert.ok(wkInfo, 'the bound-Worker backend must have emitted a sprite entry too');
  assert.equal(wk.stage.stats.spritesDrawn, ref.stage.stats.spritesDrawn, 'spritesDrawn must match across backends');
  assert.equal(wkInfo.key, refInfo.key, 'the sort key (frozen packKey path) must match -- sprite lanes are consumed main-thread-only, but the pose that FEEDS it round-trips');
  for (let i = 0; i < 4; i++) {
    assert.ok(Math.abs(wkInfo.quad[i] - refInfo.quad[i]) < 1e-9,
      'quad[' + i + '] must match f64-exact-ish across backends -- got ' + wkInfo.quad[i] + ' vs ' + refInfo.quad[i]);
  }
});

// ============================================================================
// A8 -- contract + retention.
// ============================================================================

test('A8 contract: LANE_VERSION===2, version==="3.1.0", the Worker wire stays 23 keys with a live billboard; 4096 add/remove billboard cycles leave Billboard tag + arena counts at 0; reserve() growth seeds the documented default', () => {
  assert.equal(LANE_VERSION, 2);
  assert.equal(version, '3.1.0');

  const s = createStage(makeCtx(), { maxNodes: 8, width: 800, height: 600 });
  const gid = s.geometry(geometry.box(1, 1, 1));
  const mid = s.material(material({}));
  const wireProbe = s.addNode(gid, mid, { billboard: true, spriteW: 12, spriteH: 12 });

  const fw = { posted: [], on() {}, postMessage(msg) { this.posted.push(msg); } };
  s.useWorker(fw);
  s.frame(DT);
  const sent = fw.posted.find((m) => m && m.kind === 'f');
  assert.ok(sent && sent.lanes, 'precondition: a per-frame lane message was sent');
  assert.equal(Object.keys(sent.lanes).length, 23, 'the transfer set must stay exactly 23 keys with a live billboard in the scene');
  s.useWorker(null);
  s.remove(wireProbe);   // clear the wire-check node before the retention loop's own count assertions

  // 4096 add/remove billboard cycles -> no retention (Billboard tag + arena).
  for (let i = 0; i < 4096; i++) {
    const h = s.addNode(gid, mid, { billboard: true, spriteW: 12, spriteH: 12 });
    s.remove(h);
  }
  assert.equal(s._tags.Billboard.count, 0, 'Billboard tag must drain to 0 -- no member outlives its node');
  assert.equal(s.arena.activeCount, 0, 'arena must report 0 live nodes after 4096 add/remove cycles');
  assert.equal(s.nodes.count, 0, 'nodes.count (dense) must be 0 after 4096 add/remove cycles');

  // reserve() growth: a sprite created in a freshly grown slot reads the
  // documented default (16px), never garbage from the grow's fresh tail.
  s.reserve(64);
  const grown = s.addNode(gid, mid, { billboard: true });
  const dg = s.nodes.idx(grown);
  assert.equal(s.nodes.data.spriteW[dg], SPRITE_DEFAULT_PX, 'a sprite in a post-reserve() slot must default to SPRITE_DEFAULT_PX (16), not garbage');
  assert.equal(s.nodes.data.spriteH[dg], SPRITE_DEFAULT_PX, 'a sprite in a post-reserve() slot must default to SPRITE_DEFAULT_PX (16), not garbage');
});
