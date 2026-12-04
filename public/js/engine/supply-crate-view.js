// World view of the Conquest supply crates (docs/conquest.md "Infantry supply"):
// the Support's AMMO CRATE (olive box, yellow stencil band and chevron) and the
// Medic's MEDICAL CRATE (white box, red crosses), drawn where the authority says
// they stand (match.conquest.crates, decoded by shared/supply-crates.js).
// Everyone sees every crate (it is a physical object to shoot); only the own
// team's get a map and screen marker (conquest-hud-state.js).
import * as THREE from '../vendor/three.module.js';
import { decodeSupplyCrates } from '../../../shared/supply-crates.js';
import { gadgetWarmupRig, supplyCrateMeshes } from './gadget-models.js';

/** A crate model, feet at the group origin, its long side along local x. `kind` 'ammocrate' | 'medcrate'. */
export function buildSupplyCrateModel(kind) {
  const group = new THREE.Group();
  group.name = `supply-${kind}`;
  group.add(...supplyCrateMeshes(kind));
  return group;
}

export class SupplyCrateView {
  constructor(scene) {
    this.group = new THREE.Group();
    this.group.name = 'supply-crates';
    this.views = new Map();
    this.disposed = false;
    this.group.add(gadgetWarmupRig());
    scene?.add(this.group);
  }

  /** Raw `match.conquest.crates` rows or their decoded form; a missing list clears every crate. */
  sync(raw) {
    if (this.disposed) return;
    const crates = Array.isArray(raw) && raw.length && !Array.isArray(raw[0]) ? raw : decodeSupplyCrates(raw);
    const seen = new Set();
    for (const c of crates) {
      if (![c.x, c.y, c.z].every(Number.isFinite)) continue;
      seen.add(c.id);
      let view = this.views.get(c.id);
      if (!view || view.kind !== c.kind) {
        if (view) this.group.remove(view.group);
        view = { kind: c.kind, group: buildSupplyCrateModel(c.kind) };
        this.views.set(c.id, view);
        this.group.add(view.group);
      }
      view.group.position.set(c.x, c.y, c.z);
      // Yaw 0 faces -Z (the placer's view): the long side lies across it.
      view.group.rotation.y = Number(c.yaw) || 0;
    }
    for (const [id, view] of this.views) {
      if (seen.has(id)) continue;
      this.group.remove(view.group);
      this.views.delete(id);
    }
  }

  get count() { return this.views.size; }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.views.clear();
    this.group.removeFromParent();
    this.group.clear();
  }
}
