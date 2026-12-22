// Registry of the Iron Choir. The array index is the unit's wire type code: append only, never reorder.
import mite from './mite.js';
import acolyte from './acolyte.js';
import scythe from './scythe.js';
import moth from './moth.js';
import bellringer from './bellringer.js';
import warden from './warden.js';
import hound from './hound.js';
import cantor from './cantor.js';
import deacon from './deacon.js';
import sexton from './sexton.js';
import stilt from './stilt.js';
import ark from './ark.js';
import censer from './censer.js';
import seraph from './seraph.js';
import plowshare from './plowshare.js';
import abbot from './abbot.js';
import organist from './organist.js';
import cathedral from './cathedral.js';
import basilica from './basilica.js';
import vigil from './vigil.js';
import mason from './mason.js';
import candle from './candle.js';
import zealot from './zealot.js';
import templar from './templar.js';
import aegis from './aegis.js';
import bulwark from './bulwark.js';
import pod from './pod.js';
import tithe from './tithe.js';
import rosary from './rosary.js';
import mimic from './mimic.js';
import refectory from './refectory.js';

export const UNIT_DEFS = Object.freeze([mite, acolyte, scythe, moth, bellringer, warden, hound, cantor, deacon, sexton, stilt, ark, censer, seraph, plowshare, abbot, organist, cathedral, basilica, vigil, mason, candle, zealot, templar, aegis, bulwark, pod, tithe, rosary, mimic, refectory]);
export const UNIT_IDS = Object.freeze(UNIT_DEFS.map((def) => def.id));
const CODES = new Map(UNIT_IDS.map((id, code) => [id, code]));

export const unitCode = (id) => CODES.get(id) ?? -1;
export const unitDef = (idOrCode) => (typeof idOrCode === 'number' ? UNIT_DEFS[idOrCode] : UNIT_DEFS[CODES.get(idOrCode)]) ?? null;
