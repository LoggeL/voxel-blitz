// World view of the Conquest Recon gadgets (docs/conquest.md "Recon gadgets"):
// laid SPAWN BEACONS and settled MOTION SENSORS drawn where the authority
// says they are (match.conquest.recon, decoded by shared/recon-gadgets.js).
// Everyone sees every gadget in the world (they are physical objects); the
// lamp is team-relative: cyan for the viewer's team, red for the enemy. A
// beacon's lamp blinks while it is ready and stays dim while it cools down.
// The same models serve the in-flight sensor and the beacon placement ghost
// (public/js/weapons/projectiles.js) through buildReconGadgetModel.
import * as THREE from '../vendor/three.module.js';
import { decodeReconGadgets } from '../../../shared/recon-gadgets.js';
import { reconBodyMeshes, reconLampGeometry } from './gadget-models.js';
import { teamMain } from '../ui/team-colors.js';

const OWN_LAMP = 0x58e6ff, ENEMY_LAMP = 0xff4b4b;
const BLINK_HZ = 1.4;

/**
 * A beacon (feet at the group origin: case, mast, lamp) or a sensor (puck and
 * lens). `lamp` is the instance's own lamp material (the caller disposes it),
 * `bulb` the mesh wearing it.
 */
export function buildReconGadgetModel(kind, lampColor = teamMain('own', OWN_LAMP)) {
  const type = kind === 'beacon' ? 'beacon' : 'sensor';
  const group = new THREE.Group();
  group.name = `recon-${type}`;
  const lamp = new THREE.MeshBasicMaterial({ color: lampColor, toneMapped: false });
  const bulb = new THREE.Mesh(reconLampGeometry(type), lamp);
  group.add(...reconBodyMeshes(type), bulb);
  return { group, lamp, bulb, disposables: [] };
}

export class ReconGadgetView {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'recon-gadgets';
    this.views = new Map();
    this.viewerTeam = null;
    this.time = 0;
    this.disposed = false;
    scene?.add(this.group);
  }

  setViewerTeam(team) {
    this.viewerTeam = team === 'alpha' || team === 'bravo' ? team : null;
    for (const view of this.views.values()) view.lamp.color.setHex(this._lampColor(view.team));
  }

  _lampColor(team) {
    return !this.viewerTeam || team === this.viewerTeam ? teamMain('own', OWN_LAMP) : teamMain('enemy', ENEMY_LAMP);
  }

  /** Raw `match.conquest.recon` or its decoded form; a missing block clears every gadget. */
  sync(recon) {
    if (this.disposed) return;
    const decoded = recon && Array.isArray(recon.beacons) ? recon : decodeReconGadgets(recon);
    const seen = new Set();
    for (const g of [...decoded.beacons, ...decoded.sensors]) {
      if (![g.x, g.y, g.z].every(Number.isFinite)) continue;
      seen.add(g.id);
      let view = this.views.get(g.id);
      if (!view) {
        const built = buildReconGadgetModel(g.kind, this._lampColor(g.team));
        view = { ...built, kind: g.kind, team: g.team, phase: this.views.size * 0.37 };
        this.views.set(g.id, view);
        this.group.add(view.group);
      }
      if (view.team !== g.team) { view.team = g.team; view.lamp.color.setHex(this._lampColor(g.team)); }
      view.group.position.set(g.x, g.y, g.z);
      view.cooling = g.kind === 'beacon' && g.cooldownMs > 0;
    }
    for (const [id, view] of this.views) {
      if (seen.has(id)) continue;
      this.group.remove(view.group);
      view.lamp.dispose();
      this.views.delete(id);
    }
  }

  /** Blink the lamps. */
  update(dt = 0) {
    if (this.disposed) return;
    this.time += Math.max(0, Number(dt) || 0);
    for (const view of this.views.values()) {
      const on = view.kind === 'sensor' || (!view.cooling && Math.sin((this.time * BLINK_HZ + view.phase) * Math.PI * 2) > -0.2);
      view.bulb.visible = on || view.cooling;
      view.lamp.opacity = 1;
      if (view.cooling) view.lamp.color.setHex(this._lampColor(view.team)).multiplyScalar(0.35);
      else view.lamp.color.setHex(this._lampColor(view.team));
    }
  }

  get count() { return this.views.size; }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const view of this.views.values()) view.lamp.dispose();
    this.views.clear();
    this.group.removeFromParent();
    this.group.clear();
  }
}
