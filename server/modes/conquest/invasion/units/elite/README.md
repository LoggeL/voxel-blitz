# Ascended units

An ascended unit is a larger, tougher copy of an Iron Choir unit with ember-gold trim
and exactly one new trick. In a match the wave director ascends a share of its spawns
from wave 7 on (`INVASION_ELITES` and the difficulties' `elite` factor in
`shared/invasion/rules.js`); every other spawn ascends only when asked to.

## Getting one

```js
system.spawn('stilt', x, y, z, { elite: true });                    // or api.spawn(...)
system.spawn('stilt', x, y, z, { elite: { scale: 1.35, hp: 2.2 } }); // override scale / hp / damage
system.eliteChance = def => 0.08;  // by chance, for every spawn without opts.elite (default: ELITE_RULES.chance = 0)
```

With `INVASION_DEBUG=1`: `inv:debug:elite:stilt` (30 m east of the front post) or
`inv:debug:elite:stilt_790_100` (at x, z). In a `capture-game.mjs` script:
`{"debug":"elite:stilt_797_108"}`.

## What the mechanism already does

Do not rebuild any of this in a hook file:

- `u.elite` is `{ scale, hp, damage }` (null on ordinary units), `u.scale` is the scale (1 on ordinary units).
- `u.def` is the scaled def: `name` is `ASCENDED <NAME>`, `height`, `radius`, `zones`, `stances` are scaled.
  A pose def a behavior assigns to `u.def` or `u.body.unitDef` is scaled too.
- Body and part health are multiplied by `hp`.
- `api` in all hooks of an ascended unit, behavior hooks included, is its own api (`u.api`): damage passed to
  `hitscan`, `melee`, `lob`, `missile`, `strike`, `explode`, `stomp`, `charge`, `crash`, `crush`,
  `damageVehicle`, `damageStructure` is multiplied by `damage`. Pass unmultiplied numbers. Friendly `units`
  damage is not multiplied. `api.base` is the plain api.
- `api.localToWorld(u, p)` takes `p` in unscaled model space, as in the behaviors, and scales it. Values read
  from `u.def` (zones, radius) are scaled already: do not put those through it.
- Client: model scaled, trim tinted in the shared material (no extra draw call), name in kill feed and cards.
- Wire: the unit's snapshot row gets a 12th value, the scale in percent. Ordinary rows are unchanged.

## Your files

- `server/modes/conquest/invasion/units/elite/<id>.js` - the trick itself.
- `public/js/invasion/units/elite/<id>.js` - optional client effects.

Both exist as no-op stubs and are registered already. Edit only those two; no index to touch.

## Hooks

All run only for ascended units of that id. A hook that throws is logged and skipped.

| Hook | When | Notes |
| --- | --- | --- |
| `spawn(u, api)` | once, after the behavior's `spawn` | set up `u.data.elite...` state |
| `step(u, api, dt)` | after the behavior's `update`, at the same rate; every tick during a scripted motion | `dt` in seconds; check `u.state` / `u.motion` before acting |
| `damaged(u, hit, api)` | every hit, after armor and the behavior's `onDamage`, before health is taken | `hit` as in `onDamage`; return a number to replace the amount, nothing to keep it |
| `death(u, api, hit)` | once, after the behavior's `onDeath` | not for silent kills (despawns, match reset); `hit` may be null |
| `frame(u, dt, ctx)` | client file: per visible unit per rendered frame | same `u` and `ctx` as a model's `frame` (`units/kit.js`, `fx/router.js`); `u` is in model space terms (unscaled `def`), `ctx.partPoint` returns scaled world points |

`scale`, `hp` and `damage` as plain properties of the server module replace the defaults
(1.3 / 1.8 / 1.3) for that type.

## Worked example

ASCENDED ACOLYTE: below half health it raises a ward once, taking a third of all damage for 4 s,
and bursts into embers when it dies.

`server/modes/conquest/invasion/units/elite/acolyte.js`

```js
const WARD_MS = 4000;

export default {
  scale: 1.35,
  spawn(u) {
    u.data.ward = { used: false, until: 0 };
  },
  step(u, api) {
    const ward = u.data.ward;
    if (ward.used || u.hp > u.maxHp / 2) return;
    ward.used = true;
    ward.until = api.now + WARD_MS;
    api.custom(u, 'ward', WARD_MS);            // tell the clients
  },
  damaged(u, hit, api) {
    if (api.now < u.data.ward.until) return hit.amount / 3;
  },
  death(u, api) {
    api.explode(u.x, u.y + 1, u.z, { radius: 3, damage: 30, style: 'flame', owner: u });
  },
};
```

`public/js/invasion/units/elite/acolyte.js`

```js
export default {
  frame(u, dt, ctx) {
    // u.data is kept per unit on the client.
    u.data.emberAt = (u.data.emberAt ?? 0) - dt;
    if (u.data.emberAt > 0 || u.hp > 0.5) return;
    u.data.emberAt = 0.15;
    ctx.fx?.sparks?.(u.x, u.y + 1.6, u.z);
  },
};
```

`api.custom` events arrive in the model's `custom(name, args, ctx)`; prefer effects that can be read
from `u.state`, `u.hp` or `u.parts` in `frame` when the model file is not yours.

## Checking

`node tools/invasion/elite-test.mjs` (about a second). Put trick tests in your unit's own
`tools/invasion/units/<id>-test.mjs` with `spawn(..., { elite: true })`.
To see the trim on the model: `node tools/invasion/capture-unit.mjs <id> --elite --out /abs/x.png`.
