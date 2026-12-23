/**
 * What the first-match coaching of Invasion (public/js/invasion/tutorial/) and of Conquest
 * (public/js/ui/conquest/tips/) share: the key that hides and recalls it, progress in
 * localStorage, and hints whose key caps follow the player's bindings.
 */
import { bindingLabel, isTypingTarget, readKeybindings } from '../keybindings.js';

const TIPS_CODE = 'KeyO';
/** The cap of that key, and what the screen says once the tips are hidden. */
export const TIPS_KEY = 'O';
export const TIPS_HIDDEN = `Tips hidden. Press ${TIPS_KEY} to bring them back.`;

/** False once the player has bound that key to an action: the action keeps it. */
export const tipsKeyFree = () => !Object.values(readKeybindings()).some(codes => codes.includes(TIPS_CODE));

/** A plain press of the tips key outside a text field. */
export function isTipsKey(event) {
  return event.code === TIPS_CODE && tipsKeyFree() && !event.repeat && !event.ctrlKey && !event.metaKey && !event.altKey && !isTypingTarget(event.target);
}

export function browserStorage() {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

/** The stored progress object, or null: nothing there, unreadable, or blocked storage. */
export function readProgress(storage, key) {
  try { return JSON.parse(storage?.getItem(key) ?? 'null'); } catch { return null; }
}

export function writeProgress(storage, key, progress) {
  try { storage?.setItem(key, JSON.stringify(progress)); } catch { /* quota or blocked storage: this visit only */ }
}

/** The ids in a stored `done` list. */
export const doneIds = value => (Array.isArray(value) ? value.filter(id => typeof id === 'string') : []);

/** Fill `node` with a hint: strings are text, `{ bind }` is the cap of the player's key for that action, `{ key }` a literal cap. */
export function renderHint(node, parts, doc = node.ownerDocument ?? globalThis.document) {
  node.textContent = '';
  for (const part of parts) {
    if (typeof part === 'string') { node.append(doc.createTextNode(part)); continue; }
    const cap = doc.createElement('kbd');
    cap.textContent = part.bind ? bindingLabel(part.bind) : part.key;
    node.append(cap);
  }
}

/** Load a stylesheet with its feature instead of with the menu; returns the link to remove. */
export function linkStylesheet(href, doc = globalThis.document) {
  const link = doc.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  doc.head.append(link);
  return link;
}
