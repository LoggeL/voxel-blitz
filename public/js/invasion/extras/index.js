// Client modules of the extras (server/modes/conquest/invasion/extras/), in the order they are created.
import * as litany from './litany/index.js';
import * as overkill from './overkill/index.js';
import * as calls from './calls/index.js';
import * as contraptions from './contraptions/index.js';
import * as bestiary from './bestiary/index.js';
import * as airship from './airship/index.js';
import * as flagship from './flagship/index.js';
import * as strider from './strider/index.js';
import * as bertha from './bertha/index.js';
import * as relics from './relics/index.js';
import * as sortie from './sortie/index.js';
import * as encore from './encore/index.js';

export const EXTRA_MODULES = Object.freeze([['x-litany', litany], ['x-overkill', overkill], ['x-calls', calls], ['x-contraptions', contraptions], ['x-bestiary', bestiary], ['x-airship', airship], ['x-flagship', flagship], ['x-strider', strider], ['x-bertha', bertha], ['x-relics', relics], ['x-encore', encore], ['x-sortie', sortie]]);
