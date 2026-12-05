// Shortcut for the Molotov alone; every item icon comes from the shared HUD icon studio.
import { writeFile } from 'node:fs/promises';
import { renderHudIcons } from './render-hud-icon.mjs';

await renderHudIcons(['molotov'], (spec, png) => writeFile(new URL(`../public/assets/${spec.file}`, import.meta.url), png));
console.log('Rendered the Molotov icon from the in-game projectile model.');
