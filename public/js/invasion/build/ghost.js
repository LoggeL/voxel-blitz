// World-space presentation of the build mode: segment ghosts, the build-zone fence, the outline of
// the looked-at structure and the ground markers of support targeting.
import { ALONG, MAX_ROW, cellBounds } from './placement.js';
import { BELL, DECOYS, FREIGHT } from '../../../../shared/invasion/extras/calls.js';
import { BUILD_CATALOG, buildFootprint } from '../../../../shared/invasion/build.js';
import { WRECKARM } from '../../../../shared/invasion/extras/contraptions.js';

const OK = 0x3fe8b0, BAD = 0xff4f43, ZONE = 0x4cc4ff, WORK = 0x4cc4ff, SELL = 0xffa53a, CORNER = 0x5be7ff, MOUNT = 0xffd25a;
const MAX_GHOST_SEGS = 16;
/** Ground footprint of each support call, as support/calls/<id>.js lays it out. */
const STRIPS = { airstrike: { marks: 7, spacing: 6, radius: 7 }, napalm: { marks: 7, spacing: 7.25, radius: 4.5 },
  freight: { marks: 7, spacing: FREIGHT.half / 3 - 0.6, radius: FREIGHT.gauge.half + 0.4 } };
const RINGS = { lance: 12, resupply: 8, sentry: 4, emp: 18, bell: BELL.radius, decoys: DECOYS.tank.radius, hornets: 3 };
/** What a contraption reaches: metres ahead of its middle, half extents along and across its facing. */
const REACH = { springplate: { ahead: 20, along: 2.2, across: 2.2 }, wreckarm: { ahead: WRECKARM.reach, along: 1.7, across: 11 } };
const CALL_COLORS = { airstrike: 0xff8a2a, lance: 0xff5a3c, resupply: 0x3fe8b0, sentry: 0x4cc4ff, napalm: 0xff5f0a, emp: 0x8f9bff,
  bell: 0xffc05a, freight: 0xffb021, decoys: 0x9ccf6a, hornets: 0xffe14a };

export function createGhost(THREE, root, groundAt) {
  const group = new THREE.Group();
  group.name = 'invasion-build-ghost';
  root.add(group);
  const owned = [];
  const own = thing => { owned.push(thing); return thing; };
  const fillMat = (color, opacity, depthTest = true) => own(new THREE.MeshBasicMaterial({
    color, transparent: true, opacity, depthWrite: false, depthTest, side: THREE.DoubleSide, fog: false, toneMapped: false,
  }));
  const lineMat = (color, opacity = 0.95, depthTest = true) => own(new THREE.LineBasicMaterial({
    color, transparent: true, opacity, depthWrite: false, depthTest, fog: false, toneMapped: false,
  }));

  const box = own(new THREE.BoxGeometry(1, 1, 1));
  const edges = own(new THREE.EdgesGeometry(box));
  const mats = {
    ok: { fill: fillMat(OK, 0.26), line: lineMat(OK), ghost: lineMat(OK, 0.22, false) },
    bad: { fill: fillMat(BAD, 0.26), line: lineMat(BAD), ghost: lineMat(BAD, 0.22, false) },
  };

  // Front marker: a chevron on the ground, pointing where the structure faces.
  const arrowShape = new THREE.Shape();
  arrowShape.moveTo(0.95, 0); arrowShape.lineTo(-0.1, 0.8); arrowShape.lineTo(-0.1, 0.28); arrowShape.lineTo(-0.75, 0.28);
  arrowShape.lineTo(-0.75, -0.28); arrowShape.lineTo(-0.1, -0.28); arrowShape.lineTo(-0.1, -0.8); arrowShape.closePath();
  const arrowGeo = own(new THREE.ShapeGeometry(arrowShape));
  arrowGeo.rotateX(-Math.PI / 2);
  const arrow = new THREE.Mesh(arrowGeo, fillMat(OK, 0.75));
  arrow.renderOrder = 5;
  arrow.visible = false;
  group.add(arrow);

  const segments = [];
  for (let i = 0; i < MAX_GHOST_SEGS; i++) {
    const holder = new THREE.Group();
    const fill = new THREE.Mesh(box, mats.ok.fill);
    const line = new THREE.LineSegments(edges, mats.ok.line);
    const through = new THREE.LineSegments(edges, mats.ok.ghost);
    fill.renderOrder = line.renderOrder = through.renderOrder = 4;
    holder.add(fill, line, through);
    holder.visible = false;
    group.add(holder);
    segments.push({ holder, fill, line, through });
  }

  // Corner pillar ("Eckpunkt") highlight when snapping or turning a wall corner.
  const cornerHolder = new THREE.Group();
  const cornerFill = new THREE.Mesh(box, fillMat(CORNER, 0.32));
  const cornerLine = new THREE.LineSegments(edges, lineMat(CORNER, 0.98, false));
  cornerFill.renderOrder = cornerLine.renderOrder = 6;
  cornerHolder.add(cornerFill, cornerLine);
  cornerHolder.visible = false;
  group.add(cornerHolder);

  // Wall-mount base deck highlight when previewing a turret directly on top of a wall.
  const mountHolder = new THREE.Group();
  const mountFill = new THREE.Mesh(box, fillMat(MOUNT, 0.38));
  const mountLine = new THREE.LineSegments(edges, lineMat(MOUNT, 0.98, false));
  mountFill.renderOrder = mountLine.renderOrder = 6;
  mountHolder.add(mountFill, mountLine);
  mountHolder.visible = false;
  group.add(mountHolder);

  const focusMat = lineMat(WORK, 0.95, false);
  const focus = new THREE.LineSegments(edges, focusMat);
  focus.renderOrder = 6;
  focus.visible = false;
  group.add(focus);

  // Plans of what fell: one line mesh and one translucent fill, rewritten only when the plans change.
  const PLANS = 80;
  const planLineMat = lineMat(SELL, 0.8), planFillMat = fillMat(SELL, 0.1);
  const planFill = new THREE.InstancedMesh(box, planFillMat, PLANS);
  const planPoints = new Float32Array(PLANS * edges.attributes.position.count * 3);
  const planGeo = own(new THREE.BufferGeometry());
  planGeo.setAttribute('position', new THREE.BufferAttribute(planPoints, 3));
  const planLines = new THREE.LineSegments(planGeo, planLineMat);
  planFill.renderOrder = planLines.renderOrder = 3;
  planFill.frustumCulled = planLines.frustumCulled = false;
  planFill.visible = planLines.visible = false;
  group.add(planFill, planLines);
  const planMatrix = new THREE.Matrix4();
  let planRows = null;
  function layPlans(rows) {
    const corner = edges.attributes.position;
    let n = 0, at = 0;
    for (const [kind, x, y, z, facing] of rows) {
      const cells = n < PLANS ? buildFootprint(kind, { x, y, z }, facing) : [];
      if (!cells.length) continue;
      const b = cellBounds(cells), h = BUILD_CATALOG[kind].block === null ? 0.3 : b.y1 - b.y0;
      const w = b.x1 - b.x0 - 0.06, d = b.z1 - b.z0 - 0.06, cx = (b.x0 + b.x1) / 2, cy = b.y0 + h / 2, cz = (b.z0 + b.z1) / 2;
      planFill.setMatrixAt(n++, planMatrix.makeScale(w, h, d).setPosition(cx, cy, cz));
      for (let i = 0; i < corner.count; i++) {
        planPoints[at++] = cx + corner.getX(i) * w; planPoints[at++] = cy + corner.getY(i) * h; planPoints[at++] = cz + corner.getZ(i) * d;
      }
    }
    planFill.count = n;
    planFill.instanceMatrix.needsUpdate = true;
    planGeo.setDrawRange(0, at / 3);
    planGeo.attributes.position.needsUpdate = true;
  }

  // Build zone border: a low translucent fence that follows the ground.
  const fenceMat = fillMat(ZONE, 0.14);
  const fenceTopMat = lineMat(ZONE, 0.75);
  let fence = null, fenceKey = '';
  function dropFence() {
    if (!fence) return;
    group.remove(fence);
    for (const child of fence.children) child.geometry.dispose();
    fence = null;
    fenceKey = '';
  }
  function buildFence(zone, baseY) {
    const x0 = zone.x0, z0 = zone.z0, x1 = zone.x1 + 1, z1 = zone.z1 + 1;
    const points = [];
    const side = (ax, az, bx, bz) => {
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 3));
      for (let i = 0; i < n; i++) points.push([ax + (bx - ax) * i / n, az + (bz - az) * i / n]);
    };
    side(x0, z0, x1, z0); side(x1, z0, x1, z1); side(x1, z1, x0, z1); side(x0, z1, x0, z0);
    const heights = points.map(([x, z]) => groundAt(x, baseY + 14, z));
    const wall = [], top = [], index = [];
    points.forEach(([x, z], i) => {
      wall.push(x, heights[i] + 0.02, z, x, heights[i] + 0.95, z);
      top.push(x, heights[i] + 0.95, z);
      const a = i * 2, b = ((i + 1) % points.length) * 2;
      index.push(a, a + 1, b, a + 1, b + 1, b);
    });
    const wallGeo = new THREE.BufferGeometry();
    wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wall, 3));
    wallGeo.setIndex(index);
    const topGeo = new THREE.BufferGeometry();
    topGeo.setAttribute('position', new THREE.Float32BufferAttribute(top, 3));
    fence = new THREE.Group();
    fence.add(new THREE.Mesh(wallGeo, fenceMat), new THREE.LineLoop(topGeo, fenceTopMat));
    for (const child of fence.children) { child.frustumCulled = false; child.renderOrder = 3; }
    group.add(fence);
  }

  // Support targeting: rings for the point calls, a bomb corridor for the airstrike.
  const ringGeo = own(new THREE.RingGeometry(0.93, 1, 72));
  ringGeo.rotateX(-Math.PI / 2);
  const discGeo = own(new THREE.CircleGeometry(1, 72));
  discGeo.rotateX(-Math.PI / 2);
  const callMats = { ring: fillMat(0xffffff, 0.9, false), disc: fillMat(0xffffff, 0.16, false) };
  // The ground one order to level it covers (EARTHWORKS.radius).
  const earth = new THREE.Mesh(ringGeo, fillMat(WORK, 0.85, false));
  earth.scale.set(4.3, 1, 4.3);
  earth.renderOrder = 8;
  earth.visible = false;
  group.add(earth);
  const target = new THREE.Group();
  target.visible = false;
  group.add(target);
  const marks = [];
  for (let i = 0; i < STRIPS.airstrike.marks; i++) {
    const mark = new THREE.Group();
    const ring = new THREE.Mesh(ringGeo, callMats.ring), disc = new THREE.Mesh(discGeo, callMats.disc);
    ring.renderOrder = disc.renderOrder = 8;
    mark.add(ring, disc);
    target.add(mark);
    marks.push(mark);
  }
  const heading = new THREE.Mesh(arrowGeo, callMats.ring);
  heading.renderOrder = 9;
  target.add(heading);
  const beamGeo = own(new THREE.CylinderGeometry(0.12, 0.12, 30, 6, 1, true));
  beamGeo.translate(0, 15, 0);
  const beam = new THREE.Mesh(beamGeo, callMats.disc);
  beam.renderOrder = 8;
  target.add(beam);

  // Broad and drawn over the grass: it is read from twenty metres away.
  const reachGeo = own(new THREE.RingGeometry(0.7, 1, 48));
  reachGeo.rotateX(-Math.PI / 2);
  const reach = new THREE.Mesh(reachGeo, fillMat(OK, 0.6, false));
  reach.renderOrder = 7;
  reach.visible = false;
  group.add(reach);

  return {
    group,
    /** plan: placement.planRow / planWallChain result, or null to hide. */
    showPlan(plan) {
      let cornerSpot = null, cornerY0 = Infinity, cornerY1 = -Infinity;
      let mountSeg = null;
      for (let i = 0; i < segments.length; i++) {
        const seg = plan?.segs[i], slot = segments[i];
        slot.holder.visible = !!seg;
        if (!seg) continue;
        const b = cellBounds(seg.cells), flat = BUILD_CATALOG[plan.kind].block === null;
        const height = flat ? 0.3 : b.y1 - b.y0;
        slot.holder.position.set((b.x0 + b.x1) / 2, b.y0 + height / 2, (b.z0 + b.z1) / 2);
        slot.holder.scale.set(b.x1 - b.x0 + 0.04, height + 0.04, b.z1 - b.z0 + 0.04);
        const set = seg.ok ? mats.ok : mats.bad;
        slot.fill.material = set.fill; slot.line.material = set.line; slot.through.material = set.ghost;
        if (seg.corner) {
          cornerSpot = seg.corner;
          cornerY0 = Math.min(cornerY0, b.y0);
          cornerY1 = Math.max(cornerY1, b.y0 + height);
        }
        if (seg.wallMount && !mountSeg) mountSeg = seg;
      }
      if (!cornerSpot && plan?.corner && plan.segs.length) {
        cornerSpot = plan.corner;
        const b = cellBounds(plan.segs[0].cells);
        cornerY0 = b.y0;
        cornerY1 = b.y0 + (BUILD_CATALOG[plan.kind].block === null ? 0.3 : b.y1 - b.y0);
      }
      cornerHolder.visible = !!cornerSpot;
      if (cornerSpot) {
        const h = Math.max(0.5, cornerY1 - cornerY0);
        cornerHolder.position.set(cornerSpot[0] + 0.5, cornerY0 + h / 2, cornerSpot[1] + 0.5);
        cornerHolder.scale.set(1.26, h + 0.22, 1.26);
      }
      mountHolder.visible = !!mountSeg;
      if (mountSeg) {
        const b = cellBounds(mountSeg.cells);
        mountHolder.position.set((b.x0 + b.x1) / 2, b.y0 - 0.08, (b.z0 + b.z1) / 2);
        mountHolder.scale.set(b.x1 - b.x0 + 0.24, 0.22, b.z1 - b.z0 + 0.24);
      }
      arrow.visible = !!plan?.segs.length;
      const far = arrow.visible ? REACH[plan.kind] : null;
      reach.visible = !!far;
      if (!arrow.visible) return;
      let x = 0, z = 0, y = Infinity, x1 = -Infinity, x0 = Infinity, z1 = -Infinity, z0 = Infinity;
      for (const seg of plan.segs) {
        const b = cellBounds(seg.cells);
        x0 = Math.min(x0, b.x0); x1 = Math.max(x1, b.x1); z0 = Math.min(z0, b.z0); z1 = Math.max(z1, b.z1); y = Math.min(y, b.y0);
      }
      const leadFacing = plan.segs[0]?.facing ?? plan.facing;
      const [dx, dz] = ALONG[leadFacing];
      x = (x0 + x1) / 2 + dx * ((x1 - x0) / 2 + 1.25);
      z = (z0 + z1) / 2 + dz * ((z1 - z0) / 2 + 1.25);
      arrow.position.set(x, mountSeg ? y + 0.08 : groundAt(x, y + 3, z) + 0.06, z);
      arrow.rotation.y = -leadFacing * Math.PI / 2;
      arrow.material.color.setHex(plan.ok ? OK : BAD);
      if (!far) return;
      const rx = (x0 + x1) / 2 + dx * far.ahead, rz = (z0 + z1) / 2 + dz * far.ahead;
      reach.material.color.setHex(plan.ok ? OK : BAD);
      reach.position.set(rx, groundAt(rx, y + 2, rz) + 0.12, rz);
      reach.rotation.y = arrow.rotation.y;
      reach.scale.set(far.along, 1, far.across);
    },
    /** rows [[kind, x, y, z, facing]] of fallen structures that one order puts back, or null. */
    showPlans(rows, strong = false) {
      planFill.visible = planLines.visible = !!rows?.length;
      if (!rows?.length) return;
      if (rows !== planRows) { planRows = rows; layPlans(rows); }
      planLineMat.opacity = strong ? 0.95 : 0.45;
      planFillMat.opacity = strong ? 0.16 : 0.07;
    },
    /** zone: {x0, z0, x1, z1} or null. */
    showZone(zone, baseY) {
      if (!zone) { if (fence) fence.visible = false; return; }
      const key = `${zone.x0},${zone.z0},${zone.x1},${zone.z1}`;
      if (key !== fenceKey) { dropFence(); buildFence(zone, baseY); fenceKey = key; }
      fence.visible = true;
    },
    /** spot {x, y, z}: the cell the ground is being levelled around, or null. */
    showEarth(spot) {
      earth.visible = !!spot;
      if (spot) earth.position.set(spot.x + 0.5, spot.y + 0.15, spot.z + 0.5);
    },
    /** cells of the looked-at structure, or null. */
    showFocus(cells, selling) {
      focus.visible = !!cells?.length;
      if (!focus.visible) return;
      const b = cellBounds(cells);
      focus.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
      focus.scale.set(b.x1 - b.x0 + 0.12, b.y1 - b.y0 + 0.12, b.z1 - b.z0 + 0.12);
      focusMat.color.setHex(selling ? SELL : WORK);
    },
    /** call: { id, x, y, z, dx, dz, ok, locked } or null. `now` in ms drives the pulse. */
    showCall(call, now) {
      target.visible = !!call;
      if (!call) return;
      const color = call.ok ? CALL_COLORS[call.id] ?? OK : BAD;
      callMats.ring.color.setHex(color);
      callMats.disc.color.setHex(color);
      callMats.disc.opacity = 0.13 + 0.06 * Math.sin(now / 240);
      const strip = STRIPS[call.id] ?? null, strike = !!strip;
      const count = strike ? strip.marks : 1, radius = strike ? strip.radius : RINGS[call.id] ?? 6;
      for (let i = 0; i < marks.length; i++) {
        const mark = marks[i];
        mark.visible = i < count;
        if (!mark.visible) continue;
        const k = strike ? (i - (count - 1) / 2) * strip.spacing : 0;
        const x = call.x + call.dx * k, z = call.z + call.dz * k;
        mark.position.set(x, groundAt(x, call.y + 8, z) + 0.18, z);
        mark.scale.set(radius, 1, radius);
      }
      heading.visible = strike;
      if (strike) {
        const reach = (count - 1) / 2 * strip.spacing + strip.radius + 3;
        const x = call.x + call.dx * reach, z = call.z + call.dz * reach;
        heading.position.set(x, groundAt(x, call.y + 8, z) + 0.3, z);
        heading.rotation.y = Math.atan2(-call.dz, call.dx);
        heading.scale.setScalar(4);
      }
      beam.position.set(call.x, call.y, call.z);
    },
    hide() {
      for (const slot of segments) slot.holder.visible = false;
      cornerHolder.visible = mountHolder.visible = false;
      arrow.visible = reach.visible = focus.visible = target.visible = earth.visible = false;
      if (fence) fence.visible = false;
    },
    dispose() {
      dropFence();
      planFill.dispose();
      group.parent?.remove(group);
      for (const thing of owned) thing.dispose();
    },
  };
}
