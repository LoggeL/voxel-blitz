// Registry of the Iron Choir unit models by def id. A new unit adds one import and one entry.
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
import refectory from './refectory.js';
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
import evensong from './evensong.js';
import carillon from './carillon.js';
import requiem from './requiem.js';
import gravitor from './gravitor.js';
import vesper from './vesper.js';
import matins from './matins.js';
import pallbearer from './pallbearer.js';
import gargoyle from './gargoyle.js';
import aerodrome from './aerodrome.js';
import clapper from './clapper.js';
import { withFootfall } from '../footfall.js';

export const UNIT_MODELS = Object.freeze({
  mite, acolyte, scythe, moth, bellringer, warden, hound, cantor, deacon,
  sexton, stilt, ark, censer, seraph, plowshare, abbot, organist, cathedral, basilica, vigil, mason, candle, zealot, templar, aegis, bulwark, pod, tithe, rosary, mimic, refectory, evensong, carillon, requiem, gravitor, vesper, matins, pallbearer, gargoyle, aerodrome, clapper,
});

for (const model of Object.values(UNIT_MODELS)) withFootfall(model);
