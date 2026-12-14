/** Timed run course per map, staged behind METAL gates. Killhouse only. */
export const MAP_RUN_COURSE = Object.freeze({
  killhouse: Object.freeze({
    start: Object.freeze({ minX: 12, minZ: 48, maxX: 17, maxZ: 53 }),
    finish: Object.freeze({ minX: 112, minZ: 34, maxX: 117, maxZ: 42 }),
    stages: Object.freeze([
      Object.freeze([10, 28, 39, 46]),
      Object.freeze([41, 28, 69, 46]),
      Object.freeze([71, 28, 99, 46]),
      Object.freeze([101, 28, 117, 46]),
    ]),
    gates: Object.freeze([
      Object.freeze({ x: 40 }),
      Object.freeze({ x: 70 }),
      Object.freeze({ x: 100 }),
    ]),
    gateY: Object.freeze([15, 17]),
    gateZ: Object.freeze([28, 46]),
  }),
});
