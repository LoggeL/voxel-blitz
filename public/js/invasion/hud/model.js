/**
 * Read model of the Invasion HUD. Pure: every value comes from match.conquest.invasion
 * (docs/pve-invasion-contract.md), the map statics or the player rows.
 */
import { UNIT_DEFS } from '../../../../shared/invasion/units/index.js';
import { UNIT_STATE, decodeUnit } from '../../../../shared/invasion/wire.js';
import { askedForEncore, encoreOf, inEncore, waveTag } from '../../../../shared/invasion/extras/encore.js';
import { isPosed } from '../../../../shared/invasion/extras/bestiary.js';
import { LITANIES } from '../../../../shared/invasion/extras/litany.js';
import { openSides, sideWord } from './front.js';

const clamp01 = value => Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
export const count = n => Math.max(0, Math.round(Number(n) || 0)).toLocaleString('en-US');
export const percent = f => `${Math.round(clamp01(f) * 100)}%`;

export function clock(ms) {
  const total = Math.max(0, Math.ceil((Number(ms) || 0) / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** The five diamonds, line 1 (east) to line 5 (home). `fill` is the Choir's progress, or ours while retaking. */
export function linesModel(state) {
  const rows = Array.isArray(state?.lines) ? state.lines : [];
  const front = state?.front | 0;
  // LAST STAND strikes the keep off the plan: nobody lost it.
  const struck = encoreOf(state)?.doctrine === 'laststand' ? Math.max(...rows.map(line => line.n)) : 0;
  return [...rows].sort((a, b) => a.n - b.n).map(line => {
    const capture = clamp01(line.capture);
    const isFront = line.n === front;
    if (line.state === 'lost') {
      if (line.n === struck && front < struck) return { n: line.n, name: line.name, state: 'lost', front: false, fill: 0, label: 'STRUCK OFF', short: 'OFF' };
      // `reclaim` is null while the line behind the front cannot be retaken at all: after this build phase's one retake.
      const open = line.n === front - 1 && state.reclaim !== null
        && (state.phase === 'build' || (state.phase === 'assault' && state.reclaim?.assault === true));
      const retaken = open ? 1 - capture : 0;
      if (retaken > 0.005) return { n: line.n, name: line.name, state: 'retaking', front: false, fill: retaken, label: `RETAKING ${percent(retaken)}`, short: percent(retaken) };
      const word = !open ? 'LOST' : state.reclaim?.lockedUntil ? 'LOCKED' : 'RETAKE';
      return { n: line.n, name: line.name, state: 'lost', front: false, fill: 0, label: word, short: word === 'RETAKE' ? word : 'LOST' };
    }
    if (line.state === 'contested') {
      const text = capture > 0.005 ? percent(capture) : '';
      return { n: line.n, name: line.name, state: 'contested', front: isFront, fill: capture, label: 'UNDER ATTACK', short: text || 'ATTACK' };
    }
    return { n: line.n, name: line.name, state: 'held', front: isFront, fill: 0, label: isFront ? 'FRONT' : '', short: isFront ? 'FRONT' : '' };
  });
}

/** The words and the number beside the diamonds: the wave with the hostiles left, or the time until it comes. */
export function waveModel(state, nowMs) {
  const waves = state?.waves | 0, wave = state?.wave | 0;
  if (state?.phase === 'build') {
    const left = Number.isFinite(state.phaseEndsAt) && Number.isFinite(nowMs) ? Math.max(0, state.phaseEndsAt - nowMs) : null;
    if (askedForEncore(state)) return { phase: 'build', wave: `WAVE ${wave} / ${waves}`, extra: 'HELD', label: '', value: left === null ? '--:--' : clock(left), urgent: false };
    return { phase: 'build', wave: waveTag(state, wave + 1), extra: 'BUILD',
      value: left === null ? '--:--' : clock(left), label: '', urgent: left !== null && left <= 10000 };
  }
  if (state?.phase === 'victory' && inEncore(state)) return { phase: 'victory', wave: waveTag(state, wave), extra: '', label: '', value: 'HELD OUT', urgent: false };
  if (state?.phase === 'victory') return { phase: 'victory', wave: `WAVE ${wave} / ${waves}`, extra: '', label: '', value: 'LINE HELD', urgent: false };
  if (state?.phase === 'defeat') return { phase: 'defeat', wave: `WAVE ${wave} / ${waves}`, extra: '', label: '', value: 'OVERRUN', urgent: false };
  const hostiles = (state?.hostiles?.alive | 0) + (state?.hostiles?.queued | 0);
  return { phase: 'assault', wave: waveTag(state, wave), extra: '', label: 'HOSTILES', value: count(hostiles), urgent: false };
}

const rowsOf = players => (players instanceof Map ? [...players.values()] : Array.isArray(players) ? players : []);

/** Who is ready in the build phase: the humans, by name. */
export function readyModel(state, players, selfId) {
  if (state?.phase !== 'build' || askedForEncore(state)) return null;
  const ready = new Set((state.ready || []).map(String));
  const humans = rowsOf(players).filter(p => p && p.id != null && p.bot !== true && !p.npcRole && !String(p.id).startsWith('bot'))
    .map(p => ({ id: String(p.id), name: String(p.name || p.id), ready: ready.has(String(p.id)), self: String(p.id) === String(selfId) }))
    .sort((a, b) => (b.self - a.self) || a.name.localeCompare(b.name));
  const needed = Math.max(state.readyNeeded | 0, 1);
  return { mine: ready.has(String(selfId)), count: Math.min(ready.size, needed), needed, humans };
}

const BOSS_TITLES = { CATHEDRAL: 'SIEGE TITAN', ABBOT: 'SIEGE TANK', BASILICA: 'MOBILE FORTRESS', REFECTORY: 'WALKING KITCHEN', EVENSONG: 'ORGAN AIRSHIP', REQUIEM: 'BATTLESHIP' };
const ROMAN = Object.freeze(['I', 'II', 'III', 'IV', 'V', 'VI']);

/** 'kneeFL' -> 'KNEE FL', 'howitzer' -> 'HOWITZER': the part names of the boss panel come from the zone ids. */
export const partLabel = id => String(id).replace(/([a-z])([A-Z])/g, '$1 $2').toUpperCase();

const CORE_TEXT = Object.freeze({ armored: 'ARMORED', closed: 'CLOSED', exposed: 'EXPOSED' });

/** What a boss is doing right now, by the `id` of state.boss.phase: the words, and whether it is the time to hit it. */
const PHASE_TEXT = Object.freeze({
  aim: ['LAYING THE CANNON', false], backblast: ['BACKBLAST · STAY CLEAR', false], vent: ['FURNACE OPEN', true],
  kneel: ['KNEELING', false], heart: ['HEART OPEN', true], slam: ['SLAM · STAY CLEAR', false], march: ['ON THE MARCH', false],
  gate: ['GATE OPENING', false], furnace: ['FURNACE OPEN', true],
  ovens: ['OVENS OPEN', true], down: ['DOWN · CLIMB ABOARD', true], boiler: ['BOILER GOING · STAY CLEAR', false],
  bells: ['BELL RACK OPEN', true], falling: ['GOING DOWN · STAY CLEAR', false],
  eye: ['EYE OPEN · SHOOT INTO IT', true], burn: ['BURNING THE LINE', true], blind: ['BLIND · NOTHING FIRES', true],
});

/** Concise mobile labels for active boss phases. */
const PHASE_SHORT = Object.freeze({
  aim: 'AIM', backblast: 'BLAST', vent: 'OPEN', kneel: 'KNEEL', heart: 'HEART', slam: 'SLAM', march: '',
  gate: 'GATE', furnace: 'OPEN', ovens: 'OVENS', down: 'BOARD', boiler: 'BOILER', bells: 'BELLS',
  falling: 'DOWN', eye: 'EYE!', burn: 'LASER!', blind: 'BLIND',
});

const URGENT_PHASES = Object.freeze(new Set(['eye', 'burn', 'slam', 'backblast', 'boiler', 'falling']));

/** Normalize one authoritative boss entry into the HUD model. */
function formatBoss(boss, { id, displayName }) {
  const def = (boss.type && UNIT_DEFS.find(d => d.id === boss.type)) || UNIT_DEFS.find(d => d.name === boss.name) || null;
  const zones = new Map((def?.zones || []).map(zone => [zone.id, zone]));
  const parts = [];
  for (const part of boss.parts || []) {
    const zone = zones.get(part.id), alive = part.alive !== false;
    const hp = alive ? clamp01(Number.isFinite(part.hp) ? part.hp : 1) : 0;
    parts.push({ id: part.id, label: partLabel(part.id), kind: zone && !zone.weak ? 'gun' : 'weak', alive, hp });
  }
  const cores = [];
  for (const core of boss.cores || []) {
    const word = CORE_TEXT[core.status];
    if (!word) continue;
    const left = core.status === 'armored' && core.left > 0 ? ` · ${core.left} PART${core.left > 1 ? 'S' : ''} LEFT` : '';
    cores.push({ id: core.id, label: partLabel(core.id), status: core.status, text: `${partLabel(core.id)} ${word}${left}` });
  }
  const hp = Math.max(0, boss.hp), fraction = clamp01(hp / boss.maxHp), pct = percent(fraction);
  const phase = phaseOf(boss.phase);
  const core = phase ? null : cores.find(c => c.status === 'exposed') ?? cores[0] ?? null;
  // Battleships display their three main gun turrets as compact pips and a concise gun counter when idle.
  const gunPips = boss.name === 'REQUIEM' ? parts.filter(p => /^gun[A-Z]$/.test(p.id)) : [];
  const gunsAlive = gunPips.filter(p => p.alive).length;
  const idleWord = gunPips.length ? `${gunsAlive} GUN${gunsAlive === 1 ? '' : 'S'}` : '';
  const word = phase?.text ?? (gunPips.length && core?.status === 'closed' ? `${idleWord} · EYE CLOSED` : (core?.text ?? idleWord));
  const shortWord = (boss.phase?.id && PHASE_SHORT[boss.phase.id])
    || (core?.status === 'exposed' ? 'OPEN' : '')
    || (gunPips.length ? `${gunsAlive}G · ${pct}` : pct);
  const open = phase ? phase.open : core?.status === 'exposed';
  const urgent = URGENT_PHASES.has(boss.phase?.id);
  return {
    id, type: boss.type ?? def?.id ?? '', name: boss.name, displayName: displayName ?? boss.name,
    title: BOSS_TITLES[boss.name] ?? 'WAR ENGINE', phase, fraction, pct,
    hp: `${count(hp)} / ${count(boss.maxHp)}`, parts, cores, pips: gunPips,
    word, shortWord, open: !!open, urgent, left: phase ? phase.left : 0,
  };
}

/**
 * All active bosses from authoritative `state.bosses` (falling back to legacy `state.boss` when absent).
 * Preserves server order so multiple simultaneous boss bars never flicker or swap places.
 */
export function bossesModel(state) {
  const raw = Array.isArray(state?.bosses) ? state.bosses : (state?.boss ? [state.boss] : []);
  const valid = raw.filter(boss => boss && boss.maxHp > 0);
  if (!valid.length) return [];
  const totals = new Map();
  for (const boss of valid) totals.set(boss.name, (totals.get(boss.name) ?? 0) + 1);
  const seen = new Map();
  return valid.map((boss, index) => {
    const order = seen.get(boss.name) ?? 0;
    seen.set(boss.name, order + 1);
    const dup = (totals.get(boss.name) ?? 0) > 1;
    const tag = boss.tag || (dup ? (ROMAN[order] ?? String(order + 1)) : '');
    const showTag = dup || (tag && tag !== 'I');
    const displayName = showTag ? `${boss.name} ${tag}` : boss.name;
    const id = boss.id != null ? String(boss.id) : `${boss.name}:${order}:${index}`;
    return formatBoss(boss, { id, displayName });
  });
}

/**
 * state.boss as bar, part chips and core lines (single-boss compatibility wrapper over `formatBoss`).
 */
export function bossModel(state) {
  const boss = state?.boss;
  if (!boss || !(boss.maxHp > 0)) return null;
  return formatBoss(boss, { id: boss.id != null ? String(boss.id) : boss.name, displayName: boss.name });
}

/** { text, open, left: share of its time still to run }, or null. */
function phaseOf(phase) {
  const words = PHASE_TEXT[phase?.id];
  if (!words || !(phase.of > 0)) return null;
  return { text: words[0], open: words[1], left: clamp01(phase.ms / phase.of) };
}

/** The middle of the entry `side` of the front line, from the map statics, or null. */
function entryOf(mapMeta, state, side) {
  const line = mapMeta?.invasion?.lines?.find(l => l.n === state?.front);
  const rect = line?.spawns?.find(r => r.side === side);
  return rect ? { x: rect.x + (rect.w ?? 20) / 2, z: rect.z + (rect.d ?? 20) / 2 } : null;
}

/** Command post of line `n` from the map statics, or null. */
export function postOf(mapMeta, n) {
  const line = mapMeta?.invasion?.lines?.find(l => l.n === n);
  return line?.post ?? null;
}

/**
 * Screen-relative bearing in degrees of (x, z) seen from `eye` looking along
 * (fx, fz): 0 ahead, 90 to the right, 180 behind.
 */
export function bearing(eye, fx, fz, x, z) {
  const dx = x - eye.x, dz = z - eye.z, len = Math.hypot(fx, fz);
  if (!(len > 1e-6) || Math.abs(dx) + Math.abs(dz) < 1e-6) return 0;
  return Math.atan2(dx * -fz + dz * fx, dx * fx + dz * fz) * 180 / Math.PI;
}

/** The front post while the Choir is taking it, or null. */
export function postAlert(state, mapMeta) {
  if (!state || state.phase === 'victory' || state.phase === 'defeat') return null;
  const line = state.lines?.find(l => l.n === state.front);
  if (!line || line.state !== 'contested') return null;
  const post = postOf(mapMeta, line.n);
  if (!post) return null;
  return { n: line.n, name: line.name, capture: clamp01(line.capture), x: post.x, z: post.z, radius: post.radius ?? 12 };
}

/** Beyond this, a post that cannot be worked on right now stays off the screen. */
const RETAKE_NEAR = 80;

/**
 * The lost post behind the front while it can be pushed for, or null: what to do there and how far it is.
 * `nowMs` is server time, `eye` the soldier.
 */
export function retakeModel(state, mapMeta, nowMs, eye) {
  const reclaim = state?.reclaim;
  if (!reclaim || (state.phase !== 'build' && state.phase !== 'assault')) return null;
  const post = postOf(mapMeta, reclaim.n);
  if (!post) return null;
  const radius = post.radius ?? 12;
  const distance = eye ? Math.hypot(post.x - eye.x, post.z - eye.z) : Infinity;
  const inside = distance <= radius;
  const progress = clamp01(reclaim.progress);
  const wait = reclaim.lockedUntil && Number.isFinite(nowMs) ? Math.max(0, reclaim.lockedUntil - nowMs) : 0;
  const tone = wait > 0 ? 'locked' : reclaim.blocked ? 'blocked' : 'open';
  if (tone !== 'open' && !(progress > 0.005) && distance > RETAKE_NEAR) return null;
  let detail;
  if (tone === 'locked') detail = `OPENS IN ${clock(wait)}`;
  else if (tone === 'blocked') detail = inside ? 'CLEAR THE CHOIR OFF THE POST' : 'THE CHOIR HOLDS THE POST';
  else if (reclaim.holding) detail = `HOLD THE POST · ${percent(progress)}`;
  else detail = inside ? 'HOLD THE POST' : `STAND ON THE POST${Number.isFinite(distance) ? ` · ${Math.round(distance)} M` : ''}`;
  return { n: reclaim.n, title: `${state.phase === 'assault' ? 'COUNTER-ATTACK' : 'RETAKE'} · LINE ${reclaim.n}`,
    detail, tone, inside, progress, x: post.x, z: post.z, radius };
}

/**
 * The end of a wave: how many units are left (the server's count) and where they are (unit rows),
 * nearest to `eye` first. Null outside of it.
 */
export function stragglersModel(state, rows, eye) {
  const left = state?.phase === 'assault' ? state.stragglers | 0 : 0;
  if (!(left > 0)) return null;
  const targets = [];
  for (const row of rows || []) {
    const u = decodeUnit(row);
    // Field guns are not part of the wave: nobody has to find them for it to end.
    if (u.state === UNIT_STATE.DYING || UNIT_DEFS[u.code]?.static || isPosed(UNIT_DEFS[u.code]?.id, u.flags)) continue;
    targets.push({ n: u.n, x: u.x, z: u.z, distance: eye ? Math.hypot(u.x - eye.x, u.z - eye.z) : 0 });
  }
  targets.sort((a, b) => a.distance - b.distance);
  if (targets.length > 5) targets.length = 5;
  return { label: `${left} LEFT`, targets };
}

/** The start of wave `n`: which way it comes from and what is special about it. One callout, whichever event has it first. */
function waveCallout(state, n, planned, mapMeta) {
  const sides = openSides(planned, (state?.closed ?? []).map(c => c.side));
  const what = n > 12 ? (state?.wave === n ? state.waveName : state?.next?.name) || ''
    : n === 12 ? 'THE CATHEDRAL AND THE FLEET' : n === 9 ? 'A BATTLESHIP DESCENDS' : n === 6 ? 'AN ABBOT LEADS IT' : '';
  return { key: `wave:${n}`, tone: 'enemy', title: `WAVE ${n}${n > 12 ? ' \u00b7 ENCORE' : ''}`,
    detail: [sides.length ? `FROM ${sides.map(sideWord).join(' + ')}` : '', what].filter(Boolean).join(' \u00b7 '),
    ms: 3800, priority: 3, target: sides.length === 1 ? entryOf(mapMeta, state, sides[0]) : null };
}

/**
 * The callouts of one inv_fx entry (../voice.js). `state` is the latest match.conquest.invasion, `target` points the
 * arrow at a world position. What the radio tells just as fast has none: a new machine, a boss, the start of the match.
 */
export function bannersFor(entry, state, mapMeta) {
  const [kind] = entry;
  if (kind === 'wave') {
    const [, n, phase] = entry;
    if (phase === 'assault') return [waveCallout(state, n, state?.push?.sides ?? state?.next?.sides, mapMeta)];
    if (phase === 'build' && n > 1) return [{ key: `clear:${n - 1}`, tone: 'own', title: `WAVE ${n - 1} CLEARED`, detail: 'REPAIR AND REBUILD', ms: 3200, priority: 3 }];
    return [];
  }
  // The rule this wave is fought under, in the words of the chip that stood there before it (extras/litany/index.js). It
  // holds all wave long, so it waits until the radio has finished.
  if (kind === 'x_litany_on') {
    const [, index, wave] = entry, def = LITANIES[index];
    return def ? [{ key: `litany:${wave}`, tone: 'enemy', title: def.name, detail: def.rule, ms: 5200, priority: 3, wait: 15000 }] : [];
  }
  // A server-worded callout (set pieces, server/modes/conquest/invasion/setpieces/index.js).
  if (kind === 'banner') {
    const [, key, title, detail, tone, ms, x, z, , priority] = entry;
    return [{ key, tone, title, detail, ms, priority, target: Number.isFinite(x) && Number.isFinite(z) ? { x, z } : null }];
  }
  // A push is called: where it will come in from (an arrow to the entry when there is just one). The first one is the wave.
  if (kind === 'push') {
    const [, index, of, planned] = entry;
    if (index === 1) return [waveCallout(state, state?.wave ?? 0, planned, mapMeta)];
    const sides = openSides(planned, (state?.closed ?? []).map(c => c.side));
    if (!sides.length) return [];
    return [{ key: `push:${state?.wave ?? 0}:${index}`, tone: 'enemy', title: index === of ? 'LAST PUSH' : 'NEXT PUSH',
      detail: `FROM ${sides.map(sideWord).join(' + ')}`, ms: 3000, priority: 3, target: sides.length === 1 ? entryOf(mapMeta, state, sides[0]) : null }];
  }
  // A fabricator went down: its entry stays shut for the next waves (the last open one never does).
  if (kind === 'closure') {
    const [, line, side, waves, through] = entry;
    const key = `closure:${line}:${side}:${through}`;
    if (waves > 0) {
      return [{ key, tone: 'own', title: 'FABRICATOR DOWN', detail: `${sideWord(side)} ENTRY CLOSED FOR ${waves} WAVES`, ms: 4600, priority: 5 }];
    }
    return [{ key, tone: 'warn', title: 'FABRICATOR DOWN', detail: 'THE LAST ENTRY STAYS OPEN', ms: 4200, priority: 5 }];
  }
  if (kind === 'breach') {
    const [, line, side, x, , z] = entry;
    return [{ key: `breach:${line}:${side}`, tone: 'enemy', title: 'BREACH', detail: `LINE ${line} \u00b7 ${sideWord(side)}`,
      ms: 4000, priority: 4, target: Number.isFinite(x) && Number.isFinite(z) ? { x, z } : null }];
  }
  if (kind === 'supply' && entry[2] === 'retake') {
    return [{ key: `retaken:${state?.wave ?? 0}`, tone: 'own', title: 'GROUND TAKEN BACK', detail: `+${count(entry[1])} SUPPLY`, ms: 3600, priority: 4 }];
  }
  if (kind === 'line') {
    const [, n, what] = entry;
    if (what !== 'lost') return [];
    const next = state?.lines?.find(l => l.n > n && l.state !== 'lost') ?? (n < 5 ? state?.lines?.find(l => l.n === n + 1) : null);
    const post = next ? postOf(mapMeta, next.n) : null;
    return [{ key: `lost:${n}`, tone: 'danger', title: `LINE ${n} LOST`, detail: next ? `FALL BACK TO LINE ${next.n}` : 'THE KEEP HAS FALLEN',
      ms: next ? 7000 : 3400, priority: 6, target: post ? { x: post.x, z: post.z } : null }];
  }
  return [];
}

/** Callout for a line that was lost in `before` and is held in `after` (the counter-attack worked). */
export function retakenBanner(before, after) {
  if (!before || !after || (after.front | 0) >= (before.front | 0)) return null;
  const line = after.lines?.find(l => l.n === after.front);
  if (!line || line.state === 'lost') return null;
  return { key: `retaken:${after.wave}`, tone: 'own', title: `LINE ${line.n} RETAKEN`, detail: line.name || '', ms: 4200, priority: 5 };
}
