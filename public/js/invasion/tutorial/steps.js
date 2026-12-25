// The coaching checklist: order and wording. `how` is one line per input device (see hintDevice in
// public/js/keybindings.js); a `{ key }` part renders as a key cap, `{ bind }` as the cap of the
// player's binding for that action.
const k = key => Object.freeze({ key });
const b = bind => Object.freeze({ bind });
const line = (...parts) => Object.freeze(parts);
const same = (...parts) => Object.freeze({ keyboard: line(...parts), touch: line(...parts), pad: line(...parts) });

export const STEPS = Object.freeze([
  { id: 'build', title: 'Open build mode', how: Object.freeze({
    keyboard: line('Press ', b('buy'), ' inside your line.'),
    touch: line('Tap ', k('BUILD'), ' inside your line.'),
    pad: line('Press ', k('D-PAD \u2191'), ' inside your line.'),
  }) },
  { id: 'wall', title: 'Place a wall', how: Object.freeze({
    keyboard: line('Pick a wall, aim at the ground, ', k('LMB'), '. ', b('reload'), ' rotates.'),
    touch: line('Pick a wall, aim at the ground, tap ', k('PLACE'), '.'),
    pad: line('Pick a wall, aim at the ground, pull ', k('RT'), '.'),
  }) },
  { id: 'module', title: 'Upgrade a gun', how: Object.freeze({
    keyboard: line('In build mode, aim at a finished gun: ', b('grenade'), ' or ', b('grenadeType'), ' fits a module.'),
    touch: line('In build mode, aim at a finished gun and tap a module.'),
    pad: line('In build mode, aim at a finished gun and press ', k('D-PAD \u2192'), '.'),
  }) },
  { id: 'ready', title: 'Press ready', how: same('Done building? ', k('READY'), ' starts the next wave sooner.') },
  { id: 'core', title: 'Kill through the orange core', how: same('Shoot the glowing orange spot. It ignores armor. Some sit on the back.') },
  { id: 'repair', title: 'Repair a wall', how: same('Aim at a damaged wall in build mode and repair it. Costs supply.') },
  { id: 'support', title: 'Call in support', how: same('Airstrike, lance, resupply or sentry pod. Paid from team supply.') },
  { id: 'fallback', title: 'Fall back when a line is lost', how: same('A lost post cannot be held. Regroup at the next line west.') },
].map(step => Object.freeze(step)));

export const STEP_IDS = Object.freeze(STEPS.map(step => step.id));
