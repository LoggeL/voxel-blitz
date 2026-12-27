// Shared low-poly fittings. Geometry is merged per joint by UnitType.
export function fittings({ geo }) {
  const box = (mat, at, size, rot, bevel = .04) => geo.box(...size, { mat, at, rot, bevel });
  const tube = (mat, a, b, r, r2 = r) => geo.tube(a, b, r, { mat, r2, seg: 9 });
  const cyl = (mat, at, r, h, axis = 'y', r2 = r) => geo.cyl(r, h, { mat, at, r2, axis, seg: 12 });
  const ring = (mat, at, r, axis = 'z', gauge = .055) => geo.torus(r, gauge, { mat, at, axis, seg: 16, tubeSeg: 5 });
  const part = (name, pivot, geometry, parent = 0) => ({ name, parent, pivot, geometry });
  return { geo, box, cyl, tube, ring, part };
}
export function breakSparks(name, args, ctx) {
  if (name !== 'part' || !ctx?.partPoint || !ctx.fx?.sparks) return;
  const at = ctx.partPoint(0, [0, 1.7, 0]);
  if (at) ctx.fx.sparks(...at, 10, { life: .35, speed: 6 });
}
export function bell(kit, y = 0) {
  const { geo, cyl, ring, tube } = fittings(kit);
  const parts = [
    geo.lathe([[.77,.04],[.94,.04],[.94,.15],[.69,.34],[.54,.87],[.37,1.14],[0,1.21]],
      { at: [0,y,0], mat: 'brass', seg: 16 }),
    cyl('dark', [0, y+.1, 0], .72, .12),
    ring('core', [0, y+.23, 0], .85, 'y'), ring('steel', [0, y+.84, 0], .57, 'y'),
    cyl('core', [0, y+1.32, 0], .29, .51),
    ring('brass', [0, y+1.54, 0], .24, 'z', .075),
  ];
  for (let i=0; i<8; i++) {
    const a = i * Math.PI / 4, c = Math.cos(a), s = Math.sin(a);
    parts.push(tube('dark', [.66*c, y+.36, .66*s], [.52*c, y+.88, .52*s], .057));
  }
  return parts;
}
export function gun(kit, x, y, z) {
  const { cyl, box } = fittings(kit);
  const a = [
    box('ceramic', [x,y,z], [1.01, .89, 2.43]),
    box('dark', [x,y,z-1.11], [.82,.68,.99]),
    cyl('steel', [x,y,z-2.37], .28, 2.4, 'z'),
    cyl('brass', [x,y,z-3.55], .38, .44, 'z'),
    cyl('dark', [x,y,z-3.77], .26, .04, 'z'),
    cyl('amber', [x,y,z-3.806], .14, .04, 'z'),
  ];
  for (let i=0; i<4; i++) a.push(cyl('brass', [x,y,z-1.72-i*.24], .31, .092, 'z'));
  return a;
}
