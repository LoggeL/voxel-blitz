// The judgement of the SYSTEM CHECK: plain measurements in, one verdict, at most three steps and the
// chat report out. No DOM and no browser API here; tools/system-check-test.mjs feeds it fixed samples.

/** Every limit of the check. `good` is the last value that is fine, `bad` the first one that spoils the game. */
export const LIMITS = Object.freeze({
  /** ms per frame. 60 FPS is the design rate, 30 FPS the least that still aims (engine/adaptive-resolution.js budgets). */
  frame: Object.freeze({ good: 16.7, bad: 33.4 }),
  frameRate: 60,
  /** Estimated GPU ms per frame. The browser's own compositing needs the rest of the 16.7 and 33.3 ms. */
  graphics: Object.freeze({ good: 14, bad: 30 }),
  /** Estimated script ms per frame. A fifth to a third of a busy frame is browser work outside the script (perf-bench profiles, 2026-12-22). */
  processor: Object.freeze({ good: 12.5, bad: 26 }),
  /** Share of a slow frame that script must fill to blame the processor: 0.58 to 0.72 on every CPU-bound baseline run. */
  scriptShare: 0.5,
  /** Median round trip in ms: the two colours of the ping readout (ui/network-hud.js). */
  ping: Object.freeze({ good: 85, bad: 150 }),
  /** p95 minus median in ms. The snapshot buffer absorbs up to 180 ms (shared/networking.js maxBufferMs). */
  jitter: Object.freeze({ good: 50, bad: 150 }),
  /** Replies later than a second or never, out of about 45. One can happen to anybody. */
  lateReplies: Object.freeze({ good: 1, bad: 5 }),
  /** Mbit/s. A big wave is 600 KB/s before compression, about a fifth of that on the wire (1 Mbit/s); double it for bursts. */
  download: Object.freeze({ good: 4, bad: 2 }),
  /** Busy share of the server's one game thread in percent. Above it, every room shares the delay. */
  serverBusy: Object.freeze({ good: 75, bad: 92 }),
  /** ms the server's event loop or a room tick runs late. A tick has 16.7 ms (server/protocol/admission.js TICK_MS). */
  serverLate: Object.freeze({ good: 17, bad: 45 }),
  /** Frames per second an idle page gets. Browsers in power saving stop at 30. */
  idleHz: 35,
  /**
   * Signs of other programs on the same computer, as factors.
   * `gpuSwing`, `cpuSwing`: average over quickest repeat of one benchmark step. M5 Pro, 2026-12-23: graphics up to 1.6
   * alone and 3.1 to 3.9 beside a second GPU load; processor up to 1.3, even at load 60 on 18 cores and slowed 4x, so
   * only a much worse crowd shows there. `card`: measured over expected cost for a card of this name; names are only good
   * for about a factor of two. `match`: FPS the benchmark promises over FPS of the worst ten seconds; the bench with the
   * CPU slowed 4x missed the promise by up to 3.1 (MEDIUM: 4.1 instead of 12.8), and that is weak, not busy.
   */
  busy: Object.freeze({ gpuSwing: 2.3, cpuSwing: 1.8, card: 3, match: 4 }),
  /** ms of ping that only exist inside the page before the check says so. */
  pageDelay: 80,
});

/**
 * What a 50-unit wave costs on the reference machine (Apple M5 Pro, 1920x1080) and what it draws:
 * tools/invasion/perf-bench.mjs, scene horde, 2026-12-23, after the performance round, load governor on AUTO.
 * `scriptMs` is the median frame beside other programs: the slower of two runs, on HIGH the middle of three (11.1, 14.5,
 * 16.6). GPU times beside other programs are worthless, so `gpuMs` is the quiet run of 2026-12-22 times the saving
 * measured on one frozen frame (0.8). ULTRA is estimated from HIGH. Set these again from the same bench whenever the
 * game gets faster, or the check blames computers that keep up.
 * `scale` is the pixel ratio cap of the tier (engine/graphics-quality.js).
 */
const LOW_WAVE = { gpuMs: 3.2, scriptMs: 7.2, mtris: 1.2, draws: 320, scale: 1 };
export const WAVE = Object.freeze({
  minimum: Object.freeze({ ...LOW_WAVE, scale: 0.72 }), // LOW with fewer pixels
  low: Object.freeze(LOW_WAVE),
  medium: Object.freeze({ gpuMs: 3.9, scriptMs: 9.5, mtris: 1.6, draws: 410, scale: 1 }),
  high: Object.freeze({ gpuMs: 9.3, scriptMs: 14.5, mtris: 2.4, draws: 530, scale: 1.35 }),
  ultra: Object.freeze({ gpuMs: 11.3, scriptMs: 14.5, mtris: 2.8, draws: 530, scale: 2 }),
});
/** The same machine in the check's own benchmarks (gpu-bench.js, cpu-bench.js): middle of five runs in Chrome, 2026-12-22. */
export const REFERENCE = Object.freeze({ fillMs: 0.04, triMs: 0.67, drawMs: 0.5, workMs: 1.6, megapixels: 1920 * 1080 / 1e6 });

const TIERS = ['low', 'medium', 'high'];
/** Frames per second of a big wave when only this part counts; the display shows no more than 60 of them here. */
const waveFps = (value, limit) => Math.min(60, LIMITS.frameRate * limit.good / value);
const fpsText = (value, limit) => { const fps = waveFps(value, limit); return fps >= 59.5 ? '60+' : fps < 1 ? 'under 1' : String(Math.round(fps)); };
const finite = (n) => typeof n === 'number' && Number.isFinite(n);
const int = (n) => Math.round(n);
const ms = (n) => (n < 10 ? n.toFixed(1).replace(/\.0$/, '') : String(int(n)));
const rate = (value, limit) => (!finite(value) ? null : value <= limit.good ? 0 : value < limit.bad ? 1 : 2);
const rateUp = (value, limit) => (!finite(value) ? null : value >= limit.good ? 0 : value > limit.bad ? 1 : 2);
const worst = (...rates) => { const known = rates.filter(r => r !== null); return known.length ? Math.max(...known) : null; };

/** GPU ms per frame of a big wave for each tier, from the measured cost of pixels, triangles and draws. */
export function estimateGraphics({ fillMs, triMs, drawMs }, { width, height, pixelRatio = 1 } = {}) {
  const out = {};
  for (const [tier, wave] of Object.entries(WAVE)) {
    const geometry = wave.mtris * REFERENCE.triMs + wave.draws / 1000 * REFERENCE.drawMs;
    const pixels = Math.max(0.3, wave.gpuMs - geometry);
    const scale = Math.min(pixelRatio, wave.scale);
    const megapixels = width * height * scale * scale / 1e6;
    out[tier] = pixels * (fillMs / REFERENCE.fillMs) * (megapixels / REFERENCE.megapixels)
      + wave.mtris * triMs + wave.draws / 1000 * drawMs;
  }
  return out;
}

/** Script ms per frame of a big wave for each tier, from the time one benchmark round took. */
export function estimateProcessor(workMs) {
  return Object.fromEntries(Object.entries(WAVE).map(([tier, wave]) => [tier, wave.scriptMs * workMs / REFERENCE.workMs]));
}

/** Ping of a match split into the line and the wait inside the page: measured, or concluded when the frames were slow too. */
export function splitPing(match, link) {
  if (!finite(match?.pingMs)) return null;
  const line = [match.linkMs, link?.medianMs].find(finite) ?? null;
  const slow = (match.worst ?? match).fps < 1.5 * 1000 / LIMITS.frame.bad;
  const wait = finite(match.queueMs) ? match.queueMs : line === null || !slow ? null : Math.max(0, match.pingMs - line);
  return { pingMs: match.pingMs, lineMs: line, waitMs: wait };
}

/** 0 fine, 1 tight, 2 too much, null not measured; one per row of the result. */
export function rateReport(report) {
  const { machine = {}, graphics, processor, link, server, match } = report;
  const tier = machine.tier || 'medium';
  const ratings = {
    graphics: rate(graphics?.waveMs?.[tier], LIMITS.graphics),
    processor: rate(processor?.waveMs?.[tier], LIMITS.processor),
    connection: link || finite(match?.linkMs) ? worst(
      rate(Math.max(link?.medianMs ?? 0, match?.linkMs ?? 0), LIMITS.ping),
      finite(link?.p95Ms) ? rate(link.p95Ms - link.medianMs, LIMITS.jitter) : null,
      link ? rate((link.late || 0) + (link.lost || 0), LIMITS.lateReplies) : null,
      rateUp(link?.downMbit, LIMITS.download),
    ) : null,
    server: worst(rate(server?.busyPercent, LIMITS.serverBusy), rate(server?.loopP95Ms, LIMITS.serverLate),
      rate(server?.tickP95Ms, LIMITS.serverLate)),
    match: null,
  };
  if (finite(match?.fps)) {
    const low = match.worst ?? match;
    // A cap or a slow display is a choice, not a stall.
    const wanted = Math.min(60, match.capFps || 60, machine.refreshHz || 60);
    ratings.match = low.fps >= wanted * 0.9 ? 0 : low.fps > 1000 / LIMITS.frame.bad ? 1 : 2;
  }
  return ratings;
}

/** Which part made the worst ten seconds of the match slow. */
function matchCulprit(report, ratings) {
  const low = report.match.worst ?? report.match;
  if (low.limit) return low.limit; // the game measured both sides itself
  if (finite(low.scriptMs) && low.scriptMs * low.fps / 1000 >= LIMITS.scriptShare) return 'processor';
  // Little script and a graphics card that has room: the rest is browser work on the same thread.
  if (ratings.graphics === 0 && ratings.processor > 0) return 'processor';
  return 'graphics';
}

/** Why this computer looks busy rather than weak, as a sentence, or null. */
function busySign(report) {
  const { machine, graphics, processor, match } = report;
  const { busy } = LIMITS;
  const times = (n) => (n >= 9.5 ? int(n) : n.toFixed(1).replace(/\.0$/, ''));
  const swings = [['graphics card', graphics?.swing, busy.gpuSwing], ['processor', processor?.swing, busy.cpuSwing]].filter(([, swing, limit]) => swing >= limit);
  if (swings.length) return { sign: 'swing', text: `The same small test took the ${swings[0][0]} ${times(swings[0][1])} times as long on average as at its quickest. A weak computer is slow every time; this one is being used by something else.` };
  if (graphics && machine.gpuPower > 0) {
    const own = estimateGraphics({ fillMs: REFERENCE.fillMs / machine.gpuPower, triMs: REFERENCE.triMs / machine.gpuPower, drawMs: REFERENCE.drawMs }, machine);
    const slower = graphics.waveMs.low / own.low;
    if (slower >= busy.card) return { sign: 'card', text: `The graphics card is about ${times(slower)} times slower right now than a ${machine.gpu} should be. Most likely another program is using it.` };
  }
  if (match && graphics && processor) {
    const promised = Math.min(waveFps(graphics.waveMs[machine.tier], LIMITS.graphics), waveFps(processor.waveMs[machine.tier], LIMITS.processor), match.capFps || 60);
    const low = match.worst ?? match;
    if (promised >= low.fps * busy.match && promised >= match.fps * 2) {
      return { sign: 'match', text: `Right now this computer is good for about ${int(promised)} FPS in a big wave, but the worst ten seconds of your last match had ${int(low.fps)}. Most likely another program was using it then.` };
    }
  }
  return null;
}

const action = (id, value, label) => ({ id, value, label });
const TIER_NAMES = { auto: 'AUTO', minimum: 'MINIMUM', low: 'LOW', medium: 'MEDIUM', high: 'HIGH', ultra: 'ULTRA' };

/** The level worth switching to, or null: LOW after a match under 30 FPS, else the best one that is fine or only tight. */
function lowerTier(report, ratings) {
  const { tier } = report.machine;
  const order = [...(report.machine.hasMinimum ? ['minimum'] : []), 'low', 'medium', 'high', 'ultra'];
  const strain = (name) => worst(rate(report.graphics?.waveMs?.[name], LIMITS.graphics), rate(report.processor?.waveMs?.[name], LIMITS.processor), 0);
  const below = order.slice(0, Math.max(0, order.indexOf(tier))).reverse();
  if (ratings.match === 2 && below.includes('low')) return 'low';
  return below.find(name => strain(name) === 0) || (strain(tier) === 2 && below.find(name => strain(name) === 1)) || below.at(-1) || null;
}

function computerSteps(report, limit, ratings) {
  const { machine } = report;
  const steps = [];
  const tier = lowerTier(report, ratings);
  if (tier) steps.push({ text: `Set graphics to ${TIER_NAMES[tier]}. It applies when the next match loads.`, action: action('tier', tier, `SET ${TIER_NAMES[tier]}`) });
  // AUTO already went all the way when the worst seconds ran at the leanest level.
  const lean = report.match?.worst?.loadLevel ?? 0;
  if (machine.performanceMode === 'off') steps.push({ text: 'Set performance mode to AUTO. It leaves out details only while frames are slow.', action: action('performance', 'auto', 'SET AUTO') });
  else if (machine.performanceMode === 'auto' && limit === 'processor' && lean < 3) {
    steps.push({ text: 'Set performance mode to MAX. Fewer effects and details, at once.', action: action('performance', 'max', 'SET MAX') });
  }
  if (limit === 'graphics' && machine.dynamicResolution === false) {
    steps.push({ text: 'Turn dynamic resolution on. It draws fewer pixels only while frames are slow.', action: action('dynamicResolution', true, 'TURN ON') });
  }
  if (machine.battery && !machine.battery.charging) steps.push({ text: 'Plug in the charger. Laptops slow down on battery.' });
  if (limit === 'graphics' && machine.integratedGpu && machine.os === 'Windows') {
    steps.push({ text: 'If this PC has a second graphics card: Windows Settings, System, Display, Graphics, add your browser, choose High performance, restart the browser.' });
  }
  if (limit === 'processor') steps.push({ text: 'Close other tabs, downloads and programs, and try a private window without extensions.' });
  if (limit === 'graphics' && machine.pixels > 2.3e6) steps.push({ text: 'Play in a smaller window or at a lower screen resolution. Fewer pixels help the most here.' });
  const cap = machine.fpsCap || 0;
  // What LOW would reach. A cap steadies 20 to 45 FPS; below that no frame ever waits for it.
  const lowFps = Math.min(waveFps(report.graphics?.waveMs?.low ?? 0, LIMITS.graphics), waveFps(report.processor?.waveMs?.low ?? 0, LIMITS.processor));
  if (lowFps >= 20 && lowFps < 45 && cap !== 30) steps.push({ text: 'Cap the game at 30 FPS. A steady 30 plays better than a jumping 20 to 45.', action: action('fps', '30', 'CAP AT 30') });
  else if (!cap && machine.refreshHz > 65) steps.push({ text: 'Cap the game at 60 FPS, so the computer keeps a reserve for big waves.', action: action('fps', '60', 'CAP AT 60') });
  if (limit === 'processor' && machine.os === 'Windows') steps.push({ text: 'Set the Windows power mode to Best performance (Settings, System, Power).' });
  if (limit === 'graphics') steps.push({ text: 'Update the graphics driver and close other games, videos and streams.' });
  return steps.slice(0, 3);
}

/** What holds this player back, in one title and one or two sentences, and what to do about it. */
export function judge(report) {
  const { machine = {}, graphics, processor, link, server, match } = report;
  const ratings = rateReport(report);
  const tier = TIER_NAMES[machine.tier] || 'MEDIUM';
  const size = machine.width ? ` at ${machine.width}×${machine.height}` : '';
  const ping = splitPing(match, link);
  const pageWait = ping && ping.waitMs >= LIMITS.pageDelay && ping.waitMs >= ping.pingMs / 2 ? ping : null;
  const done = (limit, title, text, steps) => ({ limit, title, text, steps: steps.slice(0, 3), ratings, second: null });

  if (machine.software || machine.webgl2 === false) {
    const steps = [
      { text: 'Open your browser settings, search for "acceleration", turn graphics (hardware) acceleration on and restart the browser.' },
      { text: 'Still the same afterwards? Update the graphics driver, or try Chrome or Edge.' },
    ];
    if (machine.tier !== 'low') steps.push({ text: 'Until then, LOW is the only level that has a chance.', action: action('tier', 'low', 'SET LOW') });
    return done('software', 'YOUR BROWSER DRAWS WITHOUT THE GRAPHICS CARD',
      'Hardware acceleration is off or blocked, so the processor paints every picture itself. No game setting makes up for that.', steps);
  }

  const severity = { graphics: ratings.graphics ?? 0, processor: ratings.processor ?? 0, connection: ratings.connection ?? 0, server: ratings.server ?? 0 };
  let blamed = null;
  if (ratings.match > 0) {
    // What happened in the match beats every estimate.
    blamed = matchCulprit(report, ratings);
    severity[blamed] = Math.max(severity[blamed], ratings.match);
    const other = blamed === 'graphics' ? 'processor' : 'graphics';
    severity[other] = Math.min(severity[other], severity[blamed]);
  } else if (ratings.match === 0) {
    for (const part of ['graphics', 'processor']) severity[part] = Math.min(severity[part], 1);
  }
  const saving = finite(machine.refreshHz) && machine.refreshHz <= LIMITS.idleHz;
  // Same severity: the part the match blamed first, then what a player can change most easily.
  const order = [...new Set([blamed, 'graphics', 'processor', 'connection', 'server'].filter(Boolean))];
  const rank = (part) => severity[part] * 4 + (part === blamed ? 3 : ratings[part] ?? 0);
  const ranked = order.filter(part => severity[part] > 0).sort((a, b) => rank(b) - rank(a));
  const limit = ranked[0];
  // A smooth match needs no excuse, and a bad line or server is not the computer's fault.
  const busy = ratings.match === 0 || limit === 'connection' || limit === 'server' ? null : busySign(report);

  if (saving && severity[limit] !== 2) {
    return done('power', 'YOUR BROWSER IS SAVING POWER',
      `It shows only ${int(machine.refreshHz)} pictures per second even when nothing happens, so the game cannot go faster.`, [
        ...(machine.battery && !machine.battery.charging ? [{ text: 'Plug in the charger.' }] : []),
        { text: 'Turn off Energy Saver in the browser (Settings, Performance) and Low Power Mode of the system.' },
        { text: 'Check the refresh rate of your screen in the system display settings.' }]);
  }
  if (!limit && !busy) {
    if (!graphics && !processor && !match) return done('unknown', 'NOT ENOUGH MEASURED', 'The check could not measure this computer. Run it from the main menu with this tab in front, or play a minute and run it again.', []);
    return done('none', 'NOTHING HOLDS YOU BACK',
      match ? 'Computer, connection and server kept up, in the check and in your last match.'
        : `This computer and its connection can handle a big wave on ${tier}${size}.`,
      match ? [] : [{ text: 'It still stutters? Play until it does, then run this check right after. It keeps the numbers of your last match.' }]);
  }

  const low = match?.worst ?? match;
  const strained = severity[limit] === 1;
  const matchText = blamed === limit ? `In the worst ten seconds of your last match the game drew ${int(low.fps)} FPS` : '';
  const expect = (value, limits) => `Expect about ${fpsText(value, limits)} FPS in a big wave on ${tier}${size}.`;
  const pingText = pageWait ? ` The ping of ${int(pageWait.pingMs)} ms comes from that too: ${pageWait.lineMs === null ? '' : `the line answers in ${int(pageWait.lineMs)} ms, `}the rest is replies waiting for this computer.` : '';
  let result;
  if (busy) {
    const tool = machine.os === 'Windows' ? 'Task Manager (Ctrl+Shift+Esc)' : machine.os === 'macOS' ? 'Activity Monitor' : '';
    result = done('busy', 'OTHER PROGRAMS KEEP THIS COMPUTER BUSY', busy.text + pingText, [
      { text: `Close other games, videos, streams, downloads and browser tabs.${tool ? ` ${tool} shows what uses the processor and the graphics card.` : ''}` },
      { text: 'Then run this check again. Only if the result stays the same is the computer itself too slow.' },
      { text: machine.battery && !machine.battery.charging ? 'Plug in the charger. Laptops slow down on battery.' : 'A hot computer slows itself down as well: keep the vents free.' }]);
    result.sign = busy.sign;
  } else if (limit === 'graphics') {
    const text = matchText ? `${matchText}, and the game's script was not the reason.` : expect(graphics.waveMs[machine.tier], LIMITS.graphics);
    result = done(limit, strained ? 'BIG WAVES PUSH YOUR GRAPHICS CARD' : 'YOUR GRAPHICS CARD IS THE LIMIT', text + pingText, computerSteps(report, limit, ratings));
  } else if (limit === 'processor') {
    const text = matchText ? `${matchText}${finite(low.scriptMs) ? `: the game's own work took ${ms(low.scriptMs)} ms per picture, and 60 FPS leave room for ${LIMITS.processor.good}` : ''}.`
      : expect(processor.waveMs[machine.tier], LIMITS.processor);
    result = done(limit, strained ? 'BIG WAVES PUSH YOUR PROCESSOR' : 'YOUR PROCESSOR IS THE LIMIT', text + pingText, computerSteps(report, limit, ratings));
  } else if (limit === 'connection') {
    const median = Math.max(link?.medianMs ?? 0, match?.linkMs ?? 0);
    const missing = (link?.late || 0) + (link?.lost || 0);
    const reason = rate(median, LIMITS.ping) > 0 ? `The server answers after ${int(median)} ms; up to ${LIMITS.ping.good} feels direct.`
      : missing > LIMITS.lateReplies.good ? `${missing} of ${link.sent} replies came late or never.`
        : rate((link?.p95Ms ?? 0) - (link?.medianMs ?? 0), LIMITS.jitter) > 0 ? `Replies take ${int(link.medianMs)} ms one moment and ${int(link.p95Ms)} the next.`
          : `Only ${ms(link.downMbit)} Mbit/s arrive here; a big wave needs up to ${LIMITS.download.bad}.`;
    result = done(limit, strained ? 'YOUR CONNECTION IS SHAKY' : 'YOUR CONNECTION IS THE LIMIT', `${reason} Your computer keeps up.`, [
      { text: 'Use a network cable instead of Wi-Fi, or sit closer to the router.' },
      { text: 'Pause downloads, uploads, video calls and streams on every device at home.' },
      { text: 'Compare once over a phone hotspot. If that is better, the home network or its provider is the cause.' }]);
  } else {
    const late = [server?.tickP95Ms, server?.loopP95Ms].filter(finite);
    result = done(limit, 'THE GAME SERVER IS BUSY',
      `${rate(server?.busyPercent, LIMITS.serverBusy) > 0 ? `It is ${int(server.busyPercent)} percent busy` : `Its steps take up to ${ms(Math.max(...late))} ms; ${LIMITS.serverLate.good} are planned`}. Your computer and your connection are fine.`, [
        { text: 'Nothing on your side fixes this. Send this report to the person who runs the server.' },
        { text: 'A room with fewer players and bots, or another time of day, helps.' }]);
  }
  const second = ranked[1];
  if (second && severity[second] === 2) result.second = second;
  return result;
}

const WORDS = ['ok', 'tight', 'too slow'];
/** One compact value line per row of the result, for the panel and the report. */
export function describeRows(report, ratings = rateReport(report)) {
  const { machine = {}, graphics, processor, link, server, match } = report;
  const rows = [];
  const add = (key, label, text) => rows.push({ key, label, rating: ratings[key], word: ratings[key] === null ? '' : WORDS[ratings[key]], text });
  if (machine.software) add('graphics', 'Graphics', 'no graphics card in use');
  else if (graphics) add('graphics', 'Graphics', `${TIERS.map(t => `${TIER_NAMES[t]} ${fpsText(graphics.waveMs[t], LIMITS.graphics)}`).join(' · ')} FPS in a big wave`);
  if (processor) add('processor', 'Processor', `${fpsText(processor.waveMs[machine.tier] ?? processor.waveMs.medium, LIMITS.processor)} FPS in a big wave on ${TIER_NAMES[machine.tier] || 'MEDIUM'}`);
  if (link) {
    const missing = (link.late || 0) + (link.lost || 0);
    add('connection', 'Connection', [finite(link.medianMs) ? `ping ${ms(link.medianMs)} ms · p95 ${int(link.p95Ms)}` : 'no reply',
      missing ? `${missing}/${link.sent} late or lost` : '',
      finite(link.pageMs) && link.pageMs - link.medianMs >= 20 ? `in the page ${int(link.pageMs)}` : '',
      finite(link.downMbit) ? `${link.downMbit >= 100 ? '100+' : ms(link.downMbit)} Mbit/s` : ''].filter(Boolean).join(' · '));
  } else if (finite(match?.linkMs)) add('connection', 'Connection', `line ${int(match.linkMs)} ms`);
  if (server) {
    add('server', 'Server', [finite(server.busyPercent) ? `${int(server.busyPercent)}% busy` : '',
      finite(server.tickP95Ms) ? `step ${ms(server.tickP95Ms)} ms` : server.loopP95Ms > LIMITS.serverLate.good ? `${ms(server.loopP95Ms)} ms late` : ''].filter(Boolean).join(' · '));
  }
  if (finite(match?.fps)) {
    const ping = splitPing(match, link);
    add('match', match.recorded ? 'Recording' : 'Last match', [`${int(match.fps)} FPS`,
      match.worst && match.worst.fps < match.fps * 0.9 ? `worst ${int(match.worst.fps)}` : '',
      finite(match.scriptMs) ? `script ${ms(match.scriptMs)} ms` : '',
      ping ? `ping ${int(ping.pingMs)} ms${ping.waitMs >= LIMITS.pageDelay ? `, ${int(ping.waitMs)} of it waiting here` : ''}` : ''].filter(Boolean).join(' · '));
  }
  return rows;
}

/** The computer in one line. */
export function describeMachine(machine = {}) {
  const tier = TIER_NAMES[machine.tier] || '';
  return [machine.gpu || 'graphics card unknown', machine.cores ? `${machine.cores} threads` : '', machine.memoryGb ? `${machine.memoryGb === 8 ? '8+' : machine.memoryGb} GB` : '',
    machine.width ? `${machine.width}×${machine.height}${machine.pixelRatio && machine.pixelRatio !== 1 ? ` @${machine.pixelRatio}` : ''}` : '',
    machine.refreshHz ? `${int(machine.refreshHz)} Hz` : '', [machine.browser, machine.os].filter(Boolean).join(' on '),
    tier ? `${machine.preference === 'auto' ? 'AUTO: ' : ''}${tier}` : '',
    machine.battery && !machine.battery.charging ? 'on battery' : ''].filter(Boolean).join(' · ');
}

export const REPORT_MAX = 1800;
const cut = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** Fits one chat message. No name, no address, no room code. The last line is the same for a script. */
export function formatReport(report, verdict = judge(report)) {
  const { machine = {}, graphics, processor, link, server, match } = report;
  const num = (n, digits = 0) => (finite(n) ? Number(n.toFixed(digits)) : undefined);
  const compact = JSON.stringify({ v: 1, b: report.build || undefined, lim: verdict.limit, sec: verdict.second || undefined,
    t: machine.tier, pref: machine.preference, pm: machine.performanceMode || undefined, hz: num(machine.refreshHz), c: machine.cores,
    by: verdict.sign, sw: graphics || processor ? [num(processor?.swing, 1), num(graphics?.swing, 1)] : undefined, gp: machine.gpuPower ?? undefined,
    g: graphics ? [...TIERS.map(tier => num(graphics.waveMs[tier], 1)), graphics.method] : undefined,
    p: num(processor?.waveMs?.[machine.tier], 1),
    n: link ? [num(link.medianMs), num(link.p95Ms), num(link.pageMs), link.late || 0, link.lost || 0, link.sent, num(link.downMbit, 1)] : undefined,
    s: server ? [num(server.busyPercent), num(server.loopP95Ms, 1), num(server.tickP95Ms, 1)] : undefined,
    m: finite(match?.fps) ? { f: num(match.fps), w: num(match.worst?.fps), ft: [num(match.p50), num(match.p95), num(match.p99)], js: num(match.scriptMs, 1),
      lv: match.loadLevel, by: match.worst?.limit || undefined, pg: num(match.pingMs), ln: num(match.linkMs), q: num(match.queueMs), sh: num(match.snapshotHz) } : undefined });
  const lines = [
    `VOXEL BLITZ SYSTEM CHECK${report.build ? ` · ${cut(report.build, 40)}` : ''}`,
    verdict.title, verdict.text,
    ...verdict.steps.map((step, i) => `${i + 1}. ${step.text}`),
    '',
    ...describeRows(report, verdict.ratings).map(row => `${row.label}${row.word ? ` (${row.word})` : ''}: ${row.text}`),
    cut(describeMachine(machine), 240),
  ];
  const head = cut(lines.join('\n'), REPORT_MAX - compact.length - 2);
  return `${head}\n${compact}`;
}
