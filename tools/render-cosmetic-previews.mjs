#!/usr/bin/env node
// Render the ARMORY's skin pictures from the live gameplay models (muted headless
// Chrome through the cosmetic studio page). Run it after a skin, weapon model or
// operator change and look at the result before committing. Writes transparent WebP.
//
//   node tools/render-cosmetic-previews.mjs [outDir] [id ...]
//
// Default outDir is public/assets/cosmetics; without ids every picture is rendered.
// Needs a real GPU (Metal on macOS): software rendering shifts the metal shading.
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchCdpSession } from './lib/cdp-session.mjs';
import { startServer, stopServer } from './lib/server-process.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const [target, ...only] = process.argv.slice(2);
const outDir = path.resolve(target || path.join(root, 'public/assets/cosmetics'));
const gpu = process.platform === 'darwin' ? ['--use-angle=metal', '--enable-gpu'] : ['--enable-gpu'];

await mkdir(outDir, { recursive: true });
const server = startServer({ cwd: root });
let browser;
try {
  browser = await launchCdpSession(`http://127.0.0.1:${await server.port}/cosmetic-preview.html`,
    { softwareRendering: false, extraArgs: gpu });
  const { page } = browser;
  await page.waitFor(`!!window.__cosmeticStudio && document.getElementById('preview').dataset.ready === 'true'`, { timeoutMs: 90000 });
  const ids = await page.evaluate('[...window.__cosmeticStudio.ids]');
  for (const id of only.length ? only : ids) {
    const url = await page.evaluate(`window.__cosmeticStudio.capture(${JSON.stringify(id)})`);
    const bytes = Buffer.from(url.split(',')[1], 'base64');
    await writeFile(path.join(outDir, `${id}.webp`), bytes);
    console.log(`${id}.webp ${(bytes.length / 1024).toFixed(0)} KB`);
  }
  if (page.errors.length) throw new Error(`Studio errors: ${JSON.stringify(page.errors)}`);
} finally {
  await browser?.close();
  await stopServer(server);
}
