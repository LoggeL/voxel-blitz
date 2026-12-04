import * as THREE from '../vendor/three.module.js';
import { BastionStructureView } from './bastion-structures.js';
import { bastionSurfaces, mergeParts, tiledBox } from './bastion-surfaces.js';

// Visual peers of the authoritative Bastion layout (`mapMeta.bastion`): one
// objective model per stage, ingress fields, lane beacons, the active build
// zone, the extraction ring and the player-built structures. Everything reads
// `match.bastion` defensively so a partial snapshot never throws.
const COLOR = { future: 0x5a6670, held: 0x3f8f5a, teal: 0x55ead0, amber: 0xffae45, red: 0xff4d40, zone: 0x46ddb1, laneOff: 0x332315, laneOn: 0xff6a1f, laneWarn: 0xff2a2a };
const LANE_WARNING_MS = 5000, EXTRACT_FINAL_MS = 15000;
const EMPTY_LAYOUT = Object.freeze({ ingress: [], solids: [], lanes: [], stages: [] });
// The scene blends in linear light (combat-post-process renders into a linear
// target), where the old sRGB-tuned alphas read about three times as strong over
// dark walls but weaker over pale concrete. The volumetric field only needs a hint;
// the floor cues (build zone, extraction ring) keep enough alpha to read on light floors.
const OVERLAY_OPACITY = Object.freeze({ field: 0.025, zone: 0.1, ring: 0.16, ringIdle: 0.1, ringPulse: [0.12, 0.07] });
// Distance every overlay keeps from the integer voxel planes it would otherwise share.
const OVERLAY_INSET = 0.05;

export class BastionWorld {
  constructor(scene, layout) {
    this.layout = layout && typeof layout === 'object' ? layout : EMPTY_LAYOUT;
    this.group = new THREE.Group(); this.group.name = 'bastion-objectives'; scene?.add(this.group);
    this.materials = []; this.geometries = []; this.textures = []; this.lanes = new Map(); this.stages = [];
    this.clock = 0; this.lastWave = null; this.laneRedUntil = 0; this.holdRemainingMs = null; this.phase = null;
    this.structures = new BastionStructureView(); this.group.add(this.structures.group);
    const surfaces = this.surfaces = bastionSurfaces();
    this.textures.push(...Object.values(surfaces).filter(Boolean));
    this.metal = this.painted(0x566b7a, surfaces.steel); this.pale = this.painted(0xc4cdc7, surfaces.steel);
    this.dark = this.painted(0x343c43, surfaces.steel); this.hazard = this.painted(0xffffff, surfaces.hazard, 0.1);
    this.olive = this.painted(0x6d784b, surfaces.steel, 0.25); this.red = this.painted(0xa8382c, surfaces.steel, 0.3);
    this.stencil = this.painted(0xffffff, surfaces.stencil, 0.1);
    const stages = Array.isArray(this.layout.stages) ? this.layout.stages : [];
    const floorY = stages[0]?.objective?.y ?? 15.02;
    // Ingress fields sit OVERLAY_INSET inside every block plane, so walls hide them
    // by depth instead of z-fighting with them; only the openings stay tinted.
    const field = this.overlay(0xff9d4b, OVERLAY_OPACITY.field, 1), fieldBase = Math.floor(floorY);
    for (const b of this.layout.ingress ?? []) this.box(this.group, [(b.minX + b.maxX) / 2, fieldBase + 4, (b.minZ + b.maxZ) / 2],
      [b.maxX - b.minX - 2 * OVERLAY_INSET, 8 - 2 * OVERLAY_INSET, b.maxZ - b.minZ - 2 * OVERLAY_INSET], field);
    for (const lane of this.layout.lanes ?? []) {
      const e = lane.entry ?? { x: 0, y: floorY, z: 0 }, material = this.material(0x80684f, COLOR.laneOff);
      this.box(this.group, [e.x, e.y + 5.5, e.z], [0.4, 2, 0.4], material);
      const label = this.label(lane.name ?? lane.id ?? 'LANE', [e.x, e.y + 7, e.z], 0xffcf70, 6);
      this.lanes.set(lane.id, { material, label });
    }
    for (const stage of stages) if (stage?.objective) this.stages.push(this.buildStage(stage));
  }

  buildStage(stage) {
    const o = stage.objective, root = new THREE.Group(); root.position.set(o.x, o.y, o.z); this.group.add(root);
    const glow = this.material(COLOR.future, COLOR.future), s = { id: stage.id, stage, root, glow, discs: [], strobe: null, ring: null, ringMat: null, state: 'future' };
    let top = 3.6;
    const parts = new Map(), add = this.collect(parts);
    switch (o.model) {
      case 'pump': {
        add(this.hazard, tiledBox(2.8, 0.16, 2.8), [0, 0.08, 0]);
        add(this.dark, tiledBox(2.5, 0.18, 2.5), [0, 0.24, 0]);
        this.mesh(root, new THREE.CylinderGeometry(1.0, 1.0, 1.5, 24), glow, [0, 1.1, 0]);
        // Bolted flanges and tie rods cage the lit pump casing.
        for (const y of [0.42, 1.1, 1.8]) add(this.metal, new THREE.CylinderGeometry(1.12, 1.12, 0.13, 24), [0, y, 0]);
        for (let i = 0; i < 8; i++) {
          const a = i * Math.PI / 4;
          add(this.dark, new THREE.CylinderGeometry(0.05, 0.05, 1.55, 8), [Math.cos(a) * 1.08, 1.1, Math.sin(a) * 1.08]);
        }
        for (const z of [-0.9, 0.9]) {
          add(this.metal, new THREE.CylinderGeometry(0.2, 0.2, 3.0, 12).rotateZ(Math.PI / 2), [0, 1.2, z * 1.25]);
          for (const x of [-1.45, 1.45]) add(this.dark, new THREE.CylinderGeometry(0.29, 0.29, 0.14, 12).rotateZ(Math.PI / 2), [x, 1.2, z * 1.25]);
        }
        add(this.pale, new THREE.CylinderGeometry(0.62, 0.72, 0.26, 20), [0, 1.99, 0]);
        add(this.dark, new THREE.CylinderGeometry(0.06, 0.06, 0.34, 8), [0, 2.28, 0]);
        add(this.red, new THREE.TorusGeometry(0.34, 0.045, 8, 24).rotateX(Math.PI / 2), [0, 2.44, 0]);
        for (const turn of [0, Math.PI / 2]) add(this.red, tiledBox(0.66, 0.04, 0.06).rotateY(turn), [0, 2.44, 0]);
        top = 2.5; break;
      }
      case 'generator':
        add(this.hazard, tiledBox(2.5, 0.14, 2.5), [0, 0.07, 0]);
        add(this.olive, tiledBox(2.2, 1.65, 2.2), [0, 0.96, 0]);
        // Radiator louvres, corner posts and an exhaust stack.
        for (const z of [-1.12, 1.12]) for (let n = 0; n < 6; n++) add(this.dark, tiledBox(1.5, 0.08, 0.06), [0, 0.55 + n * 0.17, z]);
        for (const x of [-1.1, 1.1]) for (const z of [-1.1, 1.1]) add(this.dark, tiledBox(0.14, 1.75, 0.14), [x, 1.0, z]);
        for (const x of [-1.2, 1.2]) { const g = new THREE.CylinderGeometry(0.62, 0.62, 0.15, 24); g.rotateZ(Math.PI / 2); s.discs.push(this.mesh(root, g, glow, [x, 1.0, 0]));
          add(this.dark, new THREE.TorusGeometry(0.7, 0.07, 8, 28).rotateY(Math.PI / 2), [x, 1.0, 0]); }
        add(this.pale, tiledBox(1.6, 0.2, 1.6), [0, 1.9, 0]);
        add(this.dark, new THREE.CylinderGeometry(0.13, 0.13, 0.7, 12), [0.55, 2.3, 0.55]);
        add(this.metal, new THREE.CylinderGeometry(0.19, 0.19, 0.08, 12), [0.55, 2.66, 0.55]);
        top = 2.7; break;
      case 'tower':
        add(this.hazard, tiledBox(2.4, 0.14, 2.4), [0, 0.07, 0]);
        add(this.dark, tiledBox(1.7, 0.2, 1.7), [0, 0.24, 0]);
        add(this.pale, tiledBox(0.3, 6, 0.3), [0, 3.0, 0]);
        // Lattice mast: four legs with ring braces every metre.
        for (const x of [-0.34, 0.34]) for (const z of [-0.34, 0.34]) add(this.metal, tiledBox(0.08, 5.6, 0.08), [x, 3.0, z]);
        for (let n = 0; n < 6; n++) {
          const y = 0.8 + n * 0.98;
          for (const side of [-0.34, 0.34]) { add(this.metal, tiledBox(0.76, 0.06, 0.06), [0, y, side]); add(this.metal, tiledBox(0.06, 0.06, 0.76), [side, y, 0]); }
        }
        { const dish = new THREE.ConeGeometry(0.9, 0.5, 24, 1, true); dish.rotateZ(-Math.PI / 2); this.mesh(root, dish, this.pale, [0.85, 5.2, 0]); }
        add(this.red, tiledBox(0.46, 0.3, 0.46), [0, 5.9, 0]);
        this.box(root, [0, 6.2, 0], [0.3, 0.3, 0.3], glow); top = 6.6; break;
      case 'beacon':
        add(this.hazard, tiledBox(1.6, 0.14, 1.6), [0, 0.07, 0]);
        add(this.olive, tiledBox(0.8, 0.5, 0.8), [0, 0.38, 0]);
        add(this.pale, new THREE.CylinderGeometry(0.14, 0.2, 3.0, 14), [0, 2.0, 0]);
        for (const y of [1.2, 2.2, 3.1]) add(this.dark, new THREE.CylinderGeometry(0.23, 0.23, 0.12, 14), [0, y, 0]);
        add(this.dark, new THREE.CylinderGeometry(0.3, 0.24, 0.14, 14), [0, 3.6, 0]);
        { const torus = new THREE.TorusGeometry(0.6, 0.06, 8, 24); torus.rotateX(Math.PI / 2); s.strobe = this.mesh(root, torus, glow, [0, 3.4, 0]); }
        { const r = stage.extractRadius ?? 8; s.ringMat = this.overlay(COLOR.amber, OVERLAY_OPACITY.ring, -1);
          const ring = new THREE.RingGeometry(Math.max(0.5, r - 0.35), r, 48); ring.rotateX(-Math.PI / 2); s.ring = this.mesh(root, ring, s.ringMat, [0, Math.floor(o.y) - o.y + OVERLAY_INSET, 0]); s.ring.visible = false; }
        top = 3.9; break;
      default: // 'core': the reactor stack
        add(this.hazard, tiledBox(2.8, 0.18, 2.8), [0, 0.09, 0]);
        add(this.dark, tiledBox(2.55, 0.26, 2.55), [0, 0.31, 0]);
        this.mesh(root, new THREE.CylinderGeometry(0.82, 0.82, 2.8, 24), glow, [0, 1.7, 0]);
        // Containment rings and rods keep the glow readable between them.
        for (const y of [0.6, 1.3, 2.1, 2.9]) add(this.metal, new THREE.CylinderGeometry(0.93, 0.93, 0.15, 24), [0, y, 0]);
        for (let i = 0; i < 6; i++) {
          const a = i * Math.PI / 3;
          add(this.dark, new THREE.CylinderGeometry(0.055, 0.055, 2.8, 8), [Math.cos(a) * 0.93, 1.7, Math.sin(a) * 0.93]);
        }
        for (const x of [-1.15, 1.15]) for (const z of [-1.15, 1.15]) {
          add(this.pale, tiledBox(0.3, 3.2, 0.3), [x, 1.8, z]);
          add(this.dark, tiledBox(0.42, 0.22, 0.42), [x, 0.52, z]);
        }
        add(this.metal, tiledBox(2.8, 0.4, 2.8), [0, 3.4, 0]);
        this.box(root, [0, 3.68, 0], [1.8, 0.16, 1.8], glow); top = 4.2;
    }
    this.flush(root, parts);
    s.label = this.label(stage.name ?? o.name ?? 'OBJECTIVE', [o.x, o.y + top + 1.2, o.z], 0x66ffdc, 3);
    if (stage.supply) {
      const p = stage.supply, supply = new THREE.Group(); supply.position.set(p.x, p.y, p.z); this.group.add(supply);
      const kit = new Map(), add = this.collect(kit);
      // An olive field locker on skids: lid, straps, latches, corner guards and a stencil.
      for (const z of [-0.55, 0.55]) add(this.dark, tiledBox(2.0, 0.12, 0.2), [0, 0.06, z]);
      add(this.olive, tiledBox(1.9, 0.72, 1.4), [0, 0.48, 0]);
      add(this.olive, tiledBox(1.98, 0.2, 1.48), [0, 0.95, 0]);
      add(this.dark, tiledBox(1.94, 0.05, 1.44), [0, 0.84, 0]);
      for (const x of [-0.62, 0.62]) add(this.dark, tiledBox(0.12, 0.96, 1.52), [x, 0.57, 0]);
      for (const x of [-0.95, 0.95]) for (const z of [-0.7, 0.7]) add(this.metal, tiledBox(0.11, 0.95, 0.11), [x, 0.58, z]);
      for (const z of [-0.76, 0.76]) for (const x of [-0.35, 0.35]) add(this.pale, tiledBox(0.14, 0.18, 0.05), [x, 0.82, z]);
      for (const x of [-0.99, 0.99]) add(this.dark, tiledBox(0.07, 0.09, 0.55), [x, 0.64, 0]);
      for (const [z, turn] of [[0.706, 0], [-0.706, Math.PI]]) add(this.stencil, new THREE.PlaneGeometry(0.98, 0.37).rotateY(turn), [0, 0.45, z]);
      this.flush(supply, kit);
      s.supplyGlow = this.material(0x45716c, 0x102b29); this.box(supply, [0, 1.09, 0], [0.9, 0.08, 0.9], s.supplyGlow);
      for (const z of [-0.6, 0.6]) this.box(supply, [0, 1.08, z], [1.6, 0.05, 0.06], s.supplyGlow);
      s.supplyLabel = this.label('SUPPLY', [p.x, p.y + 3.2, p.z], 0x83f0dd, 3.5);
    }
    const z = stage.buildZone;
    if (z && [z.minX, z.maxX, z.minZ, z.maxZ].every(Number.isFinite)) {
      const w = z.maxX - z.minX + 1, d = z.maxZ - z.minZ + 1;
      const zoneMat = this.overlay(COLOR.zone, OVERLAY_OPACITY.zone, -1);
      const plane = new THREE.PlaneGeometry(w, d); plane.rotateX(-Math.PI / 2);
      s.zone = this.mesh(this.group, plane, zoneMat, [z.minX + w / 2, Math.floor(o.y) + OVERLAY_INSET, z.minZ + d / 2]); s.zone.visible = false;
    }
    return s;
  }

  /** Low-alpha zone cue; `offset` 1 yields to coplanar-adjacent geometry, -1 wins over the floor below it. */
  overlay(color, opacity, offset) {
    const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: offset, polygonOffsetUnits: offset });
    this.materials.push(m); return m;
  }
  material(color, emissive = 0) { const m = new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: 0.8, roughness: 0.55, metalness: 0.4 }); this.materials.push(m); return m; }
  painted(color, map, metalness = 0.45) {
    const m = new THREE.MeshStandardMaterial({ color, map, roughness: 0.62, metalness }); this.materials.push(m); return m;
  }
  /** Gathers static detail by material; `flush` draws each group as one mesh. */
  collect(parts) {
    return (material, geometry, pos) => {
      geometry.translate(...pos);
      if (!parts.has(material)) parts.set(material, []);
      parts.get(material).push(geometry);
    };
  }
  flush(parent, parts) { for (const [material, list] of parts) this.mesh(parent, mergeParts(list), material, [0, 0, 0]); }
  mesh(parent, geometry, material, pos) { this.geometries.push(geometry); const mesh = new THREE.Mesh(geometry, material); mesh.position.set(...pos); parent.add(mesh); return mesh; }
  box(parent, pos, size, material) { return this.mesh(parent, new THREE.BoxGeometry(...size), material, pos); }
  label(text, pos, color, width) {
    const material = new THREE.SpriteMaterial({ depthTest: true, transparent: true }); this.materials.push(material);
    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 80;
      const ctx = canvas.getContext('2d'); ctx.fillStyle = 'rgba(10,20,30,0.88)'; ctx.fillRect(0, 0, 512, 80);
      ctx.strokeStyle = '#' + color.toString(16).padStart(6, '0'); ctx.lineWidth = 4; ctx.strokeRect(2, 2, 508, 76);
      ctx.fillStyle = ctx.strokeStyle; ctx.font = 'bold 31px monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(text), 256, 40);
      const texture = new THREE.CanvasTexture(canvas); this.textures.push(texture); material.map = texture;
    } else material.color.setHex(color);
    const sprite = new THREE.Sprite(material); sprite.position.set(...pos); sprite.scale.set(width, width * 80 / 512, 1); this.group.add(sprite); return sprite;
  }

  /** Optional event hook (main.js may forward `bastion_lane`); wave changes light the lane on their own. */
  event(kind, now = Date.now()) { if (kind === 'bastion_lane') this.laneRedUntil = now + LANE_WARNING_MS; }

  /** `serverNow` is the snapshot's server clock; `holdEndsAt` lives in that domain, never in the local one. */
  sync(match, now = Date.now(), serverNow = now) {
    this.group.visible = match?.mode === 'bastion'; const b = match?.bastion; if (!b || typeof b !== 'object') return;
    const phase = this.phase = match.phase, index = Number.isFinite(b.stage?.index) ? b.stage.index : 0;
    const held = new Set(Array.isArray(b.held) ? b.held : []);
    if (b.wave !== this.lastWave) { if (this.lastWave !== null && phase === 'live') this.laneRedUntil = now + LANE_WARNING_MS; this.lastWave = b.wave; }
    const active = this.stages[index] ?? null;
    const maxHp = b.core?.maxHp ?? active?.stage.objective.hp ?? 1, hp = Number.isFinite(b.core?.hp) ? b.core.hp : maxHp;
    const activeColor = hp <= maxHp * 0.25 ? COLOR.red : hp <= maxHp * 0.5 ? COLOR.amber : COLOR.teal;
    this.holdRemainingMs = Number.isFinite(b.stage?.holdEndsAt) && Number.isFinite(serverNow) ? b.stage.holdEndsAt - serverNow : null;
    for (const [i, s] of this.stages.entries()) {
      const state = s.state = i === index ? 'active' : held.has(s.id) || i < index ? 'held' : 'future';
      const color = state === 'active' ? activeColor : state === 'held' ? COLOR.held : COLOR.future;
      s.glow.color.setHex(color); s.glow.emissive.setHex(color); s.glow.emissiveIntensity = state === 'active' ? 0.8 : 0.3;
      s.label.material.opacity = state === 'active' ? 1 : 0.35;
      if (s.zone) s.zone.visible = state === 'active' && (phase === 'prep' || phase === 'supply');
      if (s.ring) s.ring.visible = state === 'active' && s.stage.kind === 'extract' && phase !== 'post';
      if (s.supplyGlow) {
        const open = state === 'active' && !!b.supply?.active;
        s.supplyGlow.emissive.setHex(open ? 0x22ddaa : 0x102b29); s.supplyLabel.material.opacity = open ? 1 : state === 'active' ? 0.4 : 0.15;
      }
    }
    const activeLane = active?.stage.lane ?? null, lanes = Array.isArray(b.lanes) ? b.lanes : [];
    for (const [id, lane] of this.lanes) {
      const lit = phase !== 'post' && (activeLane ? id === activeLane : lanes.includes(id));
      lane.material.emissive.setHex(!lit ? COLOR.laneOff : now < this.laneRedUntil ? COLOR.laneWarn : COLOR.laneOn);
      lane.label.material.opacity = lit ? 1 : 0.3;
    }
    this.structures.sync(Array.isArray(b.structures) ? b.structures : []);
  }

  /** Per-frame motion: turbine discs, beacon strobe and the pulsing extraction ring. */
  update(dt = 0) {
    this.clock += dt; this.structures.update(dt);
    if (this.holdRemainingMs !== null) this.holdRemainingMs -= dt * 1000;
    for (const s of this.stages) {
      for (const disc of s.discs) disc.rotation.x += dt * (s.state === 'active' ? 4 : s.state === 'held' ? 1 : 0);
      if (s.strobe) { s.strobe.rotation.y += dt * (s.state === 'active' ? 3 : 0.5); s.glow.emissiveIntensity = s.state === 'active' ? 0.7 + 0.5 * Math.abs(Math.sin(this.clock * 4)) : 0.3; }
      if (s.ring?.visible) {
        const live = this.phase === 'live', final = live && this.holdRemainingMs !== null && this.holdRemainingMs <= EXTRACT_FINAL_MS;
        s.ringMat.color.setHex(final ? COLOR.zone : COLOR.amber);
        s.ringMat.opacity = live ? OVERLAY_OPACITY.ringPulse[0] + OVERLAY_OPACITY.ringPulse[1] * Math.sin(this.clock * (final ? 6 : 2.5)) : OVERLAY_OPACITY.ringIdle;
      }
    }
  }

  dispose() {
    this.structures.dispose(); this.group.removeFromParent(); this.group.clear();
    for (const g of this.geometries) g.dispose(); for (const m of this.materials) m.dispose(); for (const t of this.textures) t.dispose();
    this.geometries = []; this.materials = []; this.textures = []; this.stages = []; this.lanes.clear();
  }
}
