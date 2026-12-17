// After-action report of an Invasion match, shared by the server counters and the result screen.

/** A titan for the report: the boss and every siege-class unit (plowshare, abbot, organist, cathedral). */
export const isTitan = (def) => !!def && (def.boss === true || def.armor === 'siege');
