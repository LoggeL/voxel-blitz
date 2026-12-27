// Mechanics shared by the authoritative Invasion policy and its HUD.
// The airstrip lies on the north terrace behind the Forge. Coordinates are
// metres in the Longwatch sector. Wire times are absolute server ms.
export const STRIP = Object.freeze({ x: 953.5, z: 64.5, padX: 933.5, padZ: 64.5, repairMs: 4800 });
export const TOOLS = Object.freeze({
  echo: { name: 'ECHO-9', hint: 'Paint a road or machine before the run', delay: 14500, range: 170 },
  anker: { name: 'ANKER', hint: 'Tether a machine to a second target', delay: 7400, range: 91 },
  fuge: { name: 'FUGE', hint: 'Put two bolts in the same plate', delay: 6200, range: 74 },
  korken: { name: 'KORKEN', hint: 'Jam an open barrel or seal a gap', delay: 8200, range: 72 },
});
export const FIELD_TOOLS = Object.freeze(Object.keys(TOOLS));
export const SPECIAL_HULLS = Object.freeze({
  elster: { wave: 1, type: 'jeep', name: 'ELSTER', detail: 'WINCH • SALVAGE A CANNON' },
  biber: { wave: 2, type: 'tank', name: 'BIBER', detail: 'BRIDGE LAYER • 9 EXTEND / RETRACT' },
  keiler: { wave: 3, type: 'tank', name: 'KEILER', detail: 'MOBILE COVER • 9 OPEN / FOLD' },
});
export const DROP = Object.freeze({ gun: 36, rail: 8, range: 24, life: 94000 });
export const SPECIAL_IDS = Object.freeze(Object.keys(SPECIAL_HULLS));
export const specialHull = id => Object.hasOwn(SPECIAL_HULLS, id) ? SPECIAL_HULLS[id] : null;
// Synthetic Invasion fixtures also use this id. Never place Keep pads or
// the runway beyond the extents of the map actually being simulated.
export const isHomeMap = meta => meta?.id === 'longwatch' && meta?.invasion?.lines?.length === 5 &&
  meta.dimensions?.sx >= 1024 && meta.dimensions?.sz >= 320;
export const flat = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
export const dist = (a,b) => Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
export const coord = n => Math.round(n*10)/10;
export const xyz = p => [coord(p.x),coord(p.y),coord(p.z)];
