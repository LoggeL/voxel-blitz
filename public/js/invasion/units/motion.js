/**
 * Secondary motion on top of every model's pose: weight, turn lean, hit reactions, settling.
 *
 *   stepMotion(unit, u, dt)      once per rendered frame for a live or dying unit; keeps its state in unit.mot
 *   applyMotion(type, poser, u)  after model.pose() wherever the unit is evaluated (drawing, wrecks, part points),
 *                                so it only reads u.mot and never advances it
 */
export function stepMotion(unit, u, dt) { u.mot = unit.mot ?? null; }

export function applyMotion(type, poser, u) {}
