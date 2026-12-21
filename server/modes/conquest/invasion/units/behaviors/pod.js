// DROP POD, as long as it is a target. droppods.js flies it, opens it and lets the load out; the unit only
// takes the hits. Whoever brings it down before it is empty has killed what is left inside.
const round2 = n => Math.round(n * 100) / 100;

export default {
  update(u) { u.vx = u.vy = u.vz = 0; },
  onDeath(u, api) { api.fx('boom', round2(u.x), round2(u.y + 2), round2(u.z), 4.5, 'pod'); },
};
