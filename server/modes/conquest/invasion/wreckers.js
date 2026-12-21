/** Ground units that can be sent to tear down light works (fieldworks.js). Climbers, leapers and siege machines are not. */
export const SQUAD_WRECKERS = new Set(['acolyte', 'zealot', 'mason', 'warden', 'sexton', 'templar']);
/** What a wrecker does to the piece it was sent at, over its normal blow on a wall. */
export const WRECK_FACTOR = 3;
/** A wrecker leaves the soldiers in its sight to the others until one is this near (metres). */
export const WRECK_NOTICE = 9;
