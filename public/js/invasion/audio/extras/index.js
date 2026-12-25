// Sound recipes of all extras in one table. Names carry their extra's id as a prefix (berthaShot), so they never clash.
import * as litany from './litany.js';
import * as overkill from './overkill.js';
import * as calls from './calls.js';
import * as contraptions from './contraptions.js';
import * as bestiary from './bestiary.js';
import * as airship from './airship.js';
import * as flagship from './flagship.js';
import * as strider from './strider.js';
import * as bertha from './bertha.js';
import * as relics from './relics.js';
import * as encore from './encore.js';

export const EXTRA_SOUNDS = Object.freeze({ ...litany, ...overkill, ...calls, ...contraptions, ...bestiary, ...airship, ...flagship, ...strider, ...bertha, ...relics, ...encore });
