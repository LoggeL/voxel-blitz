/**
 * What is up on the HUD, as `has-…` classes on <body>, for rules about one part that depend on another.
 *
 * The stylesheets used to ask with `body:has(…)`. One such rule on <body>, #hud or the Conquest HUD makes the browser
 * go over the whole HUD again (5 ms on a fast machine) at every node that comes or goes and every `hidden` that turns
 * anywhere in the page, many times a second in a fight. A class costs that once, when the state really turns.
 *
 * In the stylesheets a class is repeated, or followed by `:not(#_)`, to keep the weight its `:has()` had.
 */
const SHOWN = ':not([hidden])';
const shown = name => [`.cq-${name}`, SHOWN];

/** class -> [where the node is, what it matches while the class is set] */
const FLAGS = {
  'has-hud': ['#hud', ':not(.hidden)'],
  'has-bastion': ['#hud', '[data-mode="bastion"]'],
  'has-dead': ['#hud > #crosshair', '.vb-dead'],
  'has-quarry': ['#hud > #ammo', '.vb-w-quarry'],
  'has-scope': ['#hud > .sniper-scope', '.active'],
  'has-scope-up': ['#hud > .sniper-scope', ':is(.active, .exiting)'],
  'has-spectator': ['.vb-spectator', ':not(.hidden)'],
  'has-signature': ['#deathnote .vb-death-signature', '*'],
  'has-run': ['.vb-run-hud', ':not(.hidden)'],
  'has-charge': ['#charge-meter', '.is-visible'],
  'has-medkit': ['#medkit-progress', SHOWN],
  'has-board': ['#scoreboard', '.is-open'],
  'has-touch-board': ['#scoreboard', '.is-touch-open'],
  'has-conquest-board': ['#scoreboard', '.is-open[data-mode="conquest"]'],
  'has-result': ['#match-result-screen', ':not(.hidden)'],
  'has-conquest-result': ['#match-result-screen', '[data-mode="conquest"]:not(.hidden)'],

  'has-conquest': ['.vb-conquest-hud', SHOWN],
  'has-driver': ['.vb-conquest-hud', `[data-vehicle-view="driver"]${SHOWN}`],
  'has-tank': ['.vb-conquest-hud', `[data-seated="tank"]${SHOWN}`],
  'has-plane': ['.vb-conquest-hud', `[data-seated="plane"]${SHOWN}`],
  'has-artillery': ['.vb-conquest-hud', '[data-seated="artillery"]'],
  'has-fpv': ['.vb-conquest-hud', '[data-fpv="true"]'],
  'has-banner': shown('banner'),
  'has-deploy': shown('deploy'),
  'has-interact': shown('interact'),
  'has-missile': shown('missile'),
  'has-mortar': shown('mortar'),
  'has-order': shown('order'),
  'has-radar': shown('radar-chip'),
  'has-restricted': shown('restricted'),
  'has-ribbon': shown('ribbon'),
  'has-ring': shown('ring'),
  'has-rose': shown('rose'),
  'has-view': shown('view'),
  'has-map': ['.cq-deploy, .cq-bigmap', SHOWN],
  'has-map-or-rose': ['.cq-deploy, .cq-bigmap, .cq-rose', SHOWN],
  'has-enter': ['.cq-interact', `[data-type="enter"]${SHOWN}`],
  'has-missile-now': ['.cq-missile', `[data-phase="now"]${SHOWN}`],
  'has-mortar-watch': ['.cq-mortar', '[data-watching="true"]'],
  'has-fpv-lost': ['.cq-fpv', '[data-phase="lost"]'],

  'has-build': ['.invb', SHOWN],
  'has-build-mode': ['.invb', `[data-mode="build"]${SHOWN}`],
  'has-build-card': ['.invb-verdict, .invb-card', SHOWN],
  'has-structure-card': ['.invb-card', SHOWN],
  'has-encore': ['.inv-x-encore', ':not([hidden], [data-folded="true"])'],

  'has-lefty': ['.vb-touch-controls', '.is-left-handed'],
  'has-lefty-small': ['.vb-touch-controls', '.is-left-handed.is-size-small'],
  'has-lefty-large': ['.vb-touch-controls', '.is-left-handed.is-size-large'],
  'has-righty': ['.vb-touch-controls', ':not(.is-left-handed)'],
  'has-touch-grenade': ['.vb-touch-controls', '.is-grenade-held'],
  'has-touch-medkit': ['.vb-touch-medkit', ':not(.is-hidden)'],
  'has-touch-seat': ['.vb-touch-vehicleView, .vb-touch-mortar', ':not(.is-hidden)'],
};
const ATTRIBUTES = ['hidden', 'class', 'data-mode', 'data-vehicle-view', 'data-seated', 'data-fpv', 'data-type', 'data-phase', 'data-watching', 'data-folded'];
/** Where those nodes are put in and taken out. */
const PARENTS = 'body, #hud, #deathnote, .vb-conquest-hud, .invb, .inv-top, .vb-touch-controls';

let observer = null;
/** node -> [class, state] pairs that depend on it, and class -> its nodes */
const watched = new Map(), nodesOf = new Map();

function show(name) {
  const [, state] = FLAGS[name];
  document.body.classList.toggle(name, nodesOf.get(name).some(node => node.matches(state)));
}

function scan() {
  observer.disconnect();
  watched.clear();
  for (const [name, [find]] of Object.entries(FLAGS)) {
    const nodes = [...document.querySelectorAll(find)];
    nodesOf.set(name, nodes);
    for (const node of nodes) {
      if (!watched.has(node)) watched.set(node, []);
      watched.get(node).push(name);
    }
  }
  const parents = new Set(document.querySelectorAll(PARENTS));
  for (const node of new Set([...parents, ...watched.keys()])) {
    observer.observe(node, { childList: parents.has(node), ...(watched.has(node) ? { attributeFilter: ATTRIBUTES } : {}) });
  }
  for (const name of nodesOf.keys()) show(name);
}

const isElement = node => node.nodeType === 1;

/** Called by every HUD that builds such nodes; the first call starts it. It answers before the next style pass. */
export function trackHudFlags() {
  if (observer || typeof MutationObserver === 'undefined') return;
  observer = new MutationObserver(records => {
    const turned = new Set();
    for (const record of records) {
      if (record.type === 'attributes') for (const name of watched.get(record.target) ?? []) turned.add(name);
      else if ([...record.addedNodes, ...record.removedNodes].some(isElement)) { scan(); return; }
    }
    for (const name of turned) show(name);
  });
  scan();
}
