// MASON (stub model).
export default {
  id: 'mason',
  build(kit) {
    return { parts: [{ name: 'hull', parent: -1, pivot: [0, 1.3, 0], geometry: kit.geo.box(1.4, 2.6, 1.4, { at: [0, 1.3, 0] }) }] };
  },
  pose() {},
  custom() {},
};
