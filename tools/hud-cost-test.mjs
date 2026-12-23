/**
 * What the HUD must not do again, because the browser pays for it in every frame of a fight:
 * `:has()` on the page, the HUD or the Conquest HUD (each `hidden` that turns restyles all of it), and blur
 * behind things that stand over the moving picture.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const root = new URL('../public/', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const sheets = ['style.css', ...readdirSync(new URL('styles/', root)).filter(name => name.endsWith('.css')).map(name => `styles/${name}`)];
const flags = new Set([...read('js/ui/hud-flags.js').matchAll(/^ {2}'(has-[\w-]+)':/gm)].map(match => match[1]));
assert.ok(flags.size > 40, 'the flag table is readable');

/** In a match all the time or while fighting; menus, the big map and the deploy screen may blur. */
const IN_MATCH = /#(crosshair|hitmarker|healthbar|ammo|killfeed|match-header|scoreboard|charge-meter|grenade-count)\b|\.(vb-(match-header|spectator|run-hud|death-fx|medkit-\w+)|kf-row|cq-(?!deploy|bigmap|kit|spawn)[\w-]+|inv-[\w-]+|invb[\w-]*|vbi-tut|xb-gauge)\b/;
const used = new Set();
for (const sheet of sheets) {
  const css = read(sheet).replace(/\/\*[\s\S]*?\*\//g, '');
  for (const [, selector, body] of css.matchAll(/([^{};]+)\{([^{}]*)\}/g)) {
    for (const [, name] of selector.matchAll(/\.(has-[\w-]+)/g)) used.add(name);
    const wide = /(?:^|[\s,>])(?:body|html|\.vb-touch-mode|#hud|\.vb-conquest-hud)(?![\w-])(?:[^\s,>:]|:not\([^()]*\))*(?::not\()?:has\(/.exec(selector);
    // Bastion on touch only: its own class is asked first and spares the rest.
    assert.ok(!wide || selector.includes('body.has-bastion:not(#_):has(#killfeed > *)'), `${sheet}: a class of ui/hud-flags.js instead of ${selector.trim()}`);
    if (/backdrop-filter[^;]*blur\(/.test(body)) assert.doesNotMatch(selector, IN_MATCH, `${sheet}: no blur behind ${selector.trim()}`);
  }
}
const ownElsewhere = new Set(['has-ballistics', 'has-long-caption']);
assert.deepEqual([...used].filter(name => !flags.has(name) && !ownElsewhere.has(name)), [], 'every has- class in the stylesheets is kept by ui/hud-flags.js');
assert.deepEqual([...flags].filter(name => !used.has(name)), [], 'no flag is kept for nothing');
console.log(`hud-cost-test: ${sheets.length} stylesheets, ${flags.size} flags`);
