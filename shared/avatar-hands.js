// Shared third-person grip proportions.
export const HANDS = {
  rifle: {
    grip:   { x: 0.045, y: 0.015, z: -0.09 },              // dominant palm wraps pistol grip.
    support: { x: -0.055, y: 0.005, z: -0.40, on: 'body' }, // foregrip cup under handguard.
  },
  smg: {
    grip: { x: 0.045, y: -0.010, z: -0.06 },
    support: null,                                          // compact PDW: one hand for remote avatars (first person adds its own, assemble.js).
  },
  shotgun: {
    grip: { x: 0.045, y: 0.010, z: -0.11 },
    support: { x: -0.055, y: -0.030, z: -0.33, on: 'pump' }, // rides the slide, see decision note.
  },
  sniper: {
    grip: { x: 0.045, y: 0.020, z: -0.13 },
    support: { x: -0.055, y: -0.010, z: -0.48, on: 'body' }, // wide benchrest foregrip.
  },
  lmg: {
    grip: { x: 0.050, y: 0.000, z: -0.10 },
    support: { x: -0.060, y: -0.012, z: -0.47, on: 'body' },
  },
  minigun: {
    grip: { x: 0.050, y: 0.000, z: -0.10 },
    support: { x: -0.060, y: -0.012, z: -0.47, on: 'body' },
  },
  revolver: {
    grip: { x: 0.042, y: -0.012, z: -0.055 },
    support: null,
  },
  longarc: {
    grip: { x: 0.045, y: 0.015, z: -0.10 },                // dominant palm wraps pistol grip.
    support: { x: -0.055, y: 0.005, z: -0.42, on: 'body' }, // foregrip cup under the rail shroud.
  },
  selvedge: {
    grip: { x: 0.034, y: -0.023, z: 0.018 },
    support: { x: -0.041, y: -0.035, z: -0.295, on: 'body' },
  },
  flamethrower: {
    grip: { x: 0.045, y: -0.02, z: -0.08 },
    support: { x: -0.06, y: -0.03, z: -0.40, on: 'body' },
  },
  rocket: {
    grip: { x: 0.045, y: -0.02, z: -0.08 },                 // pistol grip under the tube.
    support: { x: -0.06, y: -0.03, z: -0.40, on: 'body' },  // forward handle under the tube.
  },
  lance: {
    grip: { x: 0.045, y: 0.015, z: -0.10 },                 // dominant palm wraps pistol grip.
    support: { x: -0.055, y: 0.005, z: -0.42, on: 'body' }, // cup under the rail shroud.
  },
  glaive: {
    grip: { x: 0, y: -0.075, z: 0.04 },                     // pistol grip ahead of the brace cuff.
    support: { x: 0, y: -0.06, z: -0.30, on: 'body' },      // stub under the fork bridge.
  },
  bubble: {
    grip: { x: 0, y: -0.050, z: 0.012 },                     // bubblegum pistol grip.
    support: { x: 0, y: -0.058, z: -0.345, on: 'body' },    // palm cups the bamboo foregrip pole.
  },
  mgl: {
    grip: { x: 0.042, y: -0.095, z: -0.300 },              // palm wraps the raked pistol grip.
    support: { x: -0.052, y: -0.050, z: -0.52, on: 'body' }, // palm under the barrel foregrip.
  },
  stinger: {
    grip: { x: 0.045, y: -0.03, z: -0.07 },                 // pistol grip under the gripstock.
    support: { x: -0.06, y: 0.0, z: -0.36, on: 'body' },    // forward handle under the tube clamp.
  },
  chargerifle: {
    grip: { x: 0.045, y: 0.010, z: -0.10 },                 // pistol grip behind the capacitor bank.
    support: { x: -0.055, y: 0.000, z: -0.44, on: 'body' }, // cup under the emitter shroud.
  },
  archer: {
    grip: { x: 0.045, y: -0.03, z: -0.07 },                 // pistol grip under the launcher body.
    support: { x: -0.06, y: -0.01, z: -0.38, on: 'body' },  // forward grip under the seeker hood.
  },
  thunderbolt: {
    grip: { x: 0.045, y: -0.02, z: -0.08 },                 // pistol grip behind the drum.
    support: { x: -0.06, y: -0.03, z: -0.40, on: 'body' },  // handle under the coil barrel.
  },
  doppler: {
    grip: { x: 0.045, y: 0.015, z: -0.09 },                 // steep stippled grip under the carrier.
    support: { x: -0.050, y: -0.020, z: -0.41, on: 'body' }, // palm under the truss fore-end, ahead of the hand stop.
  },
  kraber: {
    grip: { x: 0.045, y: 0.020, z: -0.13 },                 // thumbhole grip behind the bolt.
    support: { x: -0.055, y: -0.010, z: -0.50, on: 'body' }, // palm under the long fore-end.
  },
  knife: {
    grip: { x: 0.020, y: -0.225, z: -0.035 },                // fist rides low: the baked glove
                                                            // cuff must stay under the 0.02 sight line.
    support: null,                                          // single hand: the blade is the support.
  },
};
