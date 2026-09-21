// v3.1.0 "polish" -- blob ground shadows (setShadowMode) + dash line styles.
// briefs/polish.md A2 (blob) and A3 (dash). Every count below reads REAL
// runtime state (stats.shadowFacesDrawn, a stub ctx's setLineDash call
// counter, the public stage._draw.face lane) -- never a reimplementation of
// shadowPass/paint's own math.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStage, geometry, material } from '../Depth.js';

const DT = 1 / 60;
const DRAW_STROKE = 0xFFFFFFFF, DRAW_CLIP = 0xFFFFFFFE, DRAW_SHADOW = 0xFFFFFFFD, DRAW_SPRITE = 0xFFFFFFFC;
const KNOWN_SENTINELS = new Set([DRAW_STROKE, DRAW_CLIP, DRAW_SHADOW, DRAW_SPRITE]);

function makeCtx() {
  let dashCalls = 0, strokeCalls = 0, fillCalls = 0, lastDash = undefined;
  return {
    setTransform() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
    fill() { fillCalls++; }, stroke() { strokeCalls++; },
    setLineDash(a) { dashCalls++; lastDash = a; },
    get dashCalls() { return dashCalls; }, get strokeCalls() { return strokeCalls; }, get fillCalls() { return fillCalls; },
    get lastDash() { return lastDash; },
    fillStyle: '', strokeStyle: '', lineWidth: 1,
  };
}

// A ctx WITHOUT setLineDash -- exercises the `_dashCap` capability-detect door
// (setLineDash is universal on real Canvas2D, but the door must still fail
// closed to "no dash" rather than throw on a ctx that lacks it).
function makeCtxNoDash() {
  return {
    setTransform() {}, clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
    fill() {}, stroke() {},
    fillStyle: '', strokeStyle: '', lineWidth: 1,
  };
}

/* ============================================================================
 * A2 -- blob vs planar shadow emission count.
 * ============================================================================
 */
function buildShadowScene(ctx, mode, casters = 1) {
  const s = createStage(ctx, { maxNodes: casters + 4, width: 800, height: 600, camera: { theta: 0.5, phi: 0.9, radius: 26, near: 0.5, far: 200 } });
  const boxGeom = geometry.box(1, 1, 1);
  const g = s.geometry(boxGeom), m = s.material(material({ r: 200, g: 120, b: 90 }));
  const sm = s.material(material({ r: 20, g: 20, b: 24 }));
  s.setShadowMaterial(sm);
  s.setShadowMode(mode);
  const side = Math.ceil(Math.sqrt(casters));
  for (let i = 0; i < casters; i++) {
    s.addNode(g, m, { x: (i % side - side / 2) * 2, y: 3, z: ((i / side | 0) - side / 2) * 2, castShadow: true });
  }
  return { stage: s, boxGeom, m };
}

test('A2 blob: 1 caster over an F-face box -> shadowFacesDrawn===1; planar mode on the SAME scene -> F (===boxGeom.F); face-kind set is {DRAW_SHADOW} only, zero new sentinels', () => {
  const planar = buildShadowScene(makeCtx(), 0, 1);
  planar.stage.frame(DT);
  const F = planar.boxGeom.F;
  assert.ok(F >= 3, 'sanity: box geometry must have a positive face count');
  assert.equal(planar.stage.stats.shadowFacesDrawn, F, 'planar mode (0) on a 1-caster box scene must emit exactly F=' + F + ' shadow faces, got ' + planar.stage.stats.shadowFacesDrawn);

  const blob = buildShadowScene(makeCtx(), 1, 1);
  blob.stage.frame(DT);
  assert.equal(blob.stage.stats.shadowFacesDrawn, 1, 'blob mode (1) on the SAME scene must emit exactly 1 shadow face (one 12-gon per caster), got ' + blob.stage.stats.shadowFacesDrawn);

  // face-kind set: every draw entry attributed to the shadow material must be
  // EXACTLY DRAW_SHADOW; zero OTHER sentinel values appear anywhere (no new
  // sentinel kind was introduced by the blob path).
  for (const built of [planar, blob]) {
    const s = built.stage, order = s._order, dc = s._drawCount, face = s._draw.face;
    let shadowEntries = 0; const sentinelsSeen = new Set();
    for (let i = 0; i < dc; i++) {
      const e = order[i], fi = face[e];
      if (fi >= DRAW_SPRITE) {
        assert.ok(KNOWN_SENTINELS.has(fi >>> 0), 'a face-kind sentinel outside the known set {STROKE,CLIP,SHADOW,SPRITE} appeared: ' + (fi >>> 0).toString(16));
        sentinelsSeen.add(fi >>> 0);
      }
      if (fi === DRAW_SHADOW) shadowEntries++;
    }
    assert.ok(shadowEntries > 0, 'sanity: at least one DRAW_SHADOW entry must exist');
    for (const seen of sentinelsSeen) assert.ok(seen === DRAW_SHADOW, 'the only sentinel kind expected in this scene is DRAW_SHADOW, saw 0x' + seen.toString(16));
  }
});

test('A2 blob boundary: 0 casters -> 0 shadow faces (no throw); N casters -> N blob shadow faces', () => {
  const zero = buildShadowScene(makeCtx(), 1, 0);
  assert.doesNotThrow(() => zero.stage.frame(DT));
  assert.equal(zero.stage.stats.shadowFacesDrawn, 0, '0 casters must draw 0 shadow faces');

  for (const n of [1, 2, 5]) {
    const built = buildShadowScene(makeCtx(), 1, n);
    built.stage.frame(DT);
    assert.equal(built.stage.stats.shadowFacesDrawn, n, n + ' casters (blob) must draw exactly ' + n + ' shadow faces, got ' + built.stage.stats.shadowFacesDrawn);
  }
});

test('setShadowMode fail-closed: 0 and 1 (and -0) accepted; every other value throws colon-form; idempotent re-set does not throw', () => {
  const s = createStage(makeCtx(), { maxNodes: 4 });
  assert.doesNotThrow(() => s.setShadowMode(0));
  assert.doesNotThrow(() => s.setShadowMode(1));
  assert.doesNotThrow(() => s.setShadowMode(-0), 'setShadowMode(-0) must be accepted (boundary: -0 is not distinct from 0)');
  assert.doesNotThrow(() => s.setShadowMode(1), 'duplicate setShadowMode(1) (idempotent re-set) must not throw');
  assert.doesNotThrow(() => s.setShadowMode(1), 'a THIRD consecutive identical call must also not throw');

  for (const bad of [2, -1, NaN, Infinity, -Infinity, null, undefined, '0', '1', 0.5]) {
    assert.throws(() => s.setShadowMode(bad), /lite-depth: setShadowMode\(mode\) takes 0 \(planar\) or 1 \(blob\)/, 'setShadowMode(' + JSON.stringify(bad) + ') must throw colon-form');
  }
  // ADVERSARIAL: "0" (stringly-typed) LOOKS valid but must be rejected --
  // strict-typed validation, not a truthiness/loose-equality check.
});

test('blob mode with NO shadow material set runs no shadow pass: shadowFacesDrawn===0, no throw', () => {
  const s = createStage(makeCtx(), { maxNodes: 4, width: 800, height: 600, camera: { theta: 0.5, phi: 0.9, radius: 26, near: 0.5, far: 200 } });
  const g = s.geometry(geometry.box(1, 1, 1)), m = s.material(material({}));
  s.setShadowMode(1); // blob, but setShadowMaterial was never called
  s.addNode(g, m, { x: 0, y: 3, z: 0, castShadow: true });
  assert.doesNotThrow(() => s.frame(DT));
  assert.equal(s.stats.shadowFacesDrawn, 0, 'no shadow material set -> the whole shadow pass must be skipped, 0 shadow faces');
});

/* ============================================================================
 * A3 -- setLineDash accounting.
 * ============================================================================
 */
test('A3 dash: setLineDash is called exactly ONCE for a single dashed fill+stroke style-run', () => {
  const ctx = makeCtx();
  const s = createStage(ctx, { maxNodes: 4, width: 800, height: 600, camera: { theta: 0.3, phi: 1.0, radius: 6, near: 0.5, far: 100 } });
  const g = s.geometry(geometry.plane(2, 2)); // single face -> exactly one style run
  const m = s.material(material({ stroke: '#f00', lineWidth: 2, dash: [4, 2] }));
  s.addNode(g, m, { x: 0, y: 0, z: 0 });
  const st = s.frame(DT);
  assert.ok(st.facesDrawn > 0, 'precondition: the plane face must survive cull and actually draw');
  assert.equal(ctx.dashCalls, 1, 'a single dashed stroke style-run must call setLineDash exactly ONCE, got ' + ctx.dashCalls);
  assert.ok(ctx.strokeCalls > 0, 'a dashed material must actually stroke (>0 stroke() calls)');
});

test('A3 dash: setLineDash is called exactly ONCE for a dashed DRAW_STROKE polyline (the explicit-polyline path)', () => {
  const ctx = makeCtx();
  const s = createStage(ctx, { maxNodes: 4, width: 800, height: 600, camera: { theta: 0.3, phi: 1.0, radius: 6, near: 0.5, far: 100 } });
  const g = s.geometry(geometry.polyline([[-1, 0, 0], [0, 1, 0], [1, 0, 0]]));
  const m = s.material(material({ stroke: '#0af', lineWidth: 2, dash: [5, 3], fill: false }));
  s.addNode(g, m, { x: 0, y: 0, z: 0 });
  const st = s.frame(DT);
  assert.ok(st.facesDrawn > 0, 'precondition: the polyline must draw');
  assert.equal(ctx.dashCalls, 1, 'a single dashed polyline entry must call setLineDash exactly ONCE, got ' + ctx.dashCalls);
  assert.ok(ctx.strokeCalls > 0, 'a dashed polyline must stroke (>0 stroke() calls)');
});

test('A3 dash: ZERO setLineDash calls for a scene with no dashed material (both a plain fill-only path and a stroked-but-undashed path share the run break, but a fill-only material never opens a stroke flush at all)', () => {
  const ctx = makeCtx();
  const s = createStage(ctx, { maxNodes: 4, width: 800, height: 600, camera: { theta: 0.5, phi: 0.9, radius: 6, near: 0.5, far: 100 } });
  const g = s.geometry(geometry.box(1, 1, 1)), m = s.material(material({ r: 200, g: 120, b: 90 })); // default: fill only, stroke:null, dash:null
  s.addNode(g, m, {});
  const st = s.frame(DT);
  assert.ok(st.facesDrawn > 0, 'precondition: the box must draw');
  assert.equal(ctx.dashCalls, 0, 'the plain fill-only fast path (no stroke material at all) must call setLineDash ZERO times, got ' + ctx.dashCalls);
});

test('A3 dash boundary: TWO dashed style-runs (differing stroke colour forces a run break) -> exactly TWO setLineDash calls', () => {
  const ctx = makeCtx();
  const s = createStage(ctx, { maxNodes: 8, width: 800, height: 600, camera: { theta: 0.3, phi: 1.0, radius: 8, near: 0.5, far: 100 } });
  const g1 = s.geometry(geometry.plane(2, 2));
  const g2 = s.geometry(geometry.plane(2, 2));
  const m1 = s.material(material({ stroke: '#f00', lineWidth: 2, dash: [4, 2] }));
  const m2 = s.material(material({ stroke: '#0f0', lineWidth: 2, dash: [4, 2] })); // different stroke colour -> different style run
  s.addNode(g1, m1, { x: -1, y: 0, z: 0 });
  s.addNode(g2, m2, { x: 1, y: 0, z: 0 });
  const st = s.frame(DT);
  assert.ok(st.facesDrawn >= 2, 'precondition: both planes must draw');
  assert.equal(ctx.dashCalls, 2, 'two style-runs with different stroke colours must call setLineDash exactly TWICE, got ' + ctx.dashCalls);
});

test('dash capability door: a ctx without setLineDash never throws and simply skips the dash apply (fail closed to no-dash, not an exception)', () => {
  const s = createStage(makeCtxNoDash(), { maxNodes: 4, width: 800, height: 600, camera: { theta: 0.3, phi: 1.0, radius: 6, near: 0.5, far: 100 } });
  const g = s.geometry(geometry.plane(2, 2));
  const m = s.material(material({ stroke: '#f00', lineWidth: 2, dash: [4, 2] }));
  s.addNode(g, m, {});
  assert.doesNotThrow(() => s.frame(DT), 'a ctx lacking setLineDash must not throw even with a dashed material in the scene');
});

// KNOWN LIMITATION (documented in briefs/polish.md, decided, do NOT hot-patch):
// two materials with equal fill/stroke/lineWidth but DIFFERENT dash patterns
// share ONE style run (the run-break predicate never compares dash). MEASURED
// mechanism (this is the part the brief's prose gets imprecise about): curDash
// is assigned ONLY in the branch that OPENS a new run; a same-style entry that
// does NOT trigger a break never re-assigns it. Paint visits entries in the
// SORTED (back-to-front) draw order, so the dash actually applied is the
// FIRST-in-paint-order (farthest) member's dash, not literally "whichever was
// set last in time" -- for THIS fixture that is the node the brief/plan would
// call "first", m1 (x=-1, farther from this camera's eye than x=+1). This test
// pins the ACTUAL measured winner (not the brief's paraphrase) so a future
// change to the run-break predicate is a deliberate, visible diff here rather
// than a silent behavior change.
test('KNOWN LIMITATION (documented, not a defect): two same-style-but-different-dash materials share one run; setLineDash is called once, with the run-OPENING member\'s dash (the farther, first-painted node here)', () => {
  const ctx = makeCtx();
  const s = createStage(ctx, { maxNodes: 8, width: 800, height: 600, camera: { theta: 0.3, phi: 1.0, radius: 8, near: 0.5, far: 100 } });
  const g1 = s.geometry(geometry.plane(2, 2));
  const g2 = s.geometry(geometry.plane(2, 2));
  // SAME fill absence / stroke colour / lineWidth -- only dash differs.
  const m1 = s.material(material({ stroke: '#f00', lineWidth: 2, dash: [4, 2] }));
  const m2 = s.material(material({ stroke: '#f00', lineWidth: 2, dash: [9, 1] }));
  s.addNode(g1, m1, { x: -1, y: 0, z: 0 });
  s.addNode(g2, m2, { x: 1, y: 0, z: 0 });
  s.frame(DT);
  assert.equal(ctx.dashCalls, 1, 'documented aliasing: same fill/stroke/lineWidth with differing dash must still collapse to ONE style run (ONE setLineDash call)');
  assert.deepEqual(Array.from(ctx.lastDash || []), [4, 2], 'MEASURED: the single applied dash pattern is the run-OPENING (first-painted, farthest) member\'s dash -- m1 (x=-1) here, not m2 -- because curDash is only reassigned when a NEW run opens');
});
