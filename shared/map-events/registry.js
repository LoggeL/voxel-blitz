// The registered Conquest map events (docs/conquest.md "Map events"). One
// definition per event file (defineMapEvent, ./define.js). Each event owns
// exactly its two slot lines below (the import and the list entry); the
// comment lines between the slots stay untouched, so branches that each fill
// one slot merge without conflicts. Wire indices never depend on this order:
// `mapEventsFor` sorts a map's events by id. Reserved slots (sluice, radar,
// trestle) stay empty until their branch fills them.

// slot dam (Redrock dam breach):
import { DAM_EVENT } from './dam.js';
// slot depot (forward service depots; today the Frontier Hollin Fuel Depot):
import { DEPOT_EVENT, DEPOT_WEST_EVENT } from './depot.js';
// slot sluice (Frontier ford sluices, reserved):
import { SLUICE_NORTH_EVENT, SLUICE_SOUTH_EVENT } from './sluice.js';
// slot radar (flag radars on both maps, reserved):
import { RADAR_EVENTS } from './radar.js';
// slot trestle (Redrock canyon trestle collapse, reserved):
import { TRESTLE_EVENT } from './trestle.js';
// slot comeback (both maps, trailing team call-in):
import { COMEBACK_EVENT } from './comeback.js';
// slot viaduct (Ironfjord Valkyrie Viaduct collapse):
import { VIADUCT_EVENT } from './viaduct.js';
// end of import slots

/** Every map event the game knows, in no particular order. */
export const MAP_EVENT_DEFS = Object.freeze([
  // slot dam:
  DAM_EVENT,
  // slot depot:
  DEPOT_EVENT, DEPOT_WEST_EVENT,
  // slot sluice:
  SLUICE_NORTH_EVENT, SLUICE_SOUTH_EVENT,
  // slot radar:
  ...RADAR_EVENTS,
  // slot trestle:
  TRESTLE_EVENT,
  // slot comeback:
  COMEBACK_EVENT,
  // slot viaduct:
  VIADUCT_EVENT,
  // end of list slots
].filter(Boolean));
