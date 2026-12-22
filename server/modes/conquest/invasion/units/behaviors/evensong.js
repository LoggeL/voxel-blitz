// EVENSONG, the organ airship. extras/airship/ schedules, flies and sinks it; the ship of this unit is u.data.ship.
// Without one (codex, capture tools) it hangs where it was put.
export default {
  update(u) { u.vx = u.vy = u.vz = 0; },
  onDamage(u, info) { return u.data.ship?.onDamage(info); },
  onPartDestroyed(u, id) { u.data.ship?.onPartDestroyed(id); },
  /** Asked once, when its health is gone: the ship goes down its own way. */
  onLethal(u) { return u.data.ship ? u.data.ship.bringDown() : false; },
  /** An EMP STRIKE does not drop seventy metres of gas: it stops the engines and opens the bell rack. */
  onEmp(u) { return u.data.ship ? u.data.ship.onEmp() : false; },
  phase(u) { return u.data.ship?.barPhase() ?? null; },
};
