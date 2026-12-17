// BASILICA (stub model).
export default {
  id: 'basilica',
  build(kit) {
    return { parts: [{ name: 'hull', parent: -1, pivot: [0, 7, 0], geometry: kit.geo.box(7, 14, 11, { at: [0, 7, 0] }) }] };
  },
  pose() {},
  custom() {},
};
