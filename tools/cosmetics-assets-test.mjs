import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { CAREER_CATALOG } from '../shared/career.js';
import { COSMETIC_AUDIO_CHANNELS } from '../public/js/audio/cosmetics.js';
import { standardRender } from '../public/js/ui/cosmetic-preview.js';

const publicRoot = new URL('../public/', import.meta.url);
/** Transparent WebP cut-outs from tools/render-cosmetic-previews.mjs: guns 2:1, operators upright. */
async function assertRender(url, label, operator) {
  const webp = await fs.readFile(new URL(url.slice(1), publicRoot));
  assert.equal(webp.subarray(8, 16).toString(), 'WEBPVP8X', `${label} has real preview artwork`);
  assert.ok(webp[20] & 0x10, `${label} keeps a transparent background`);
  assert.deepEqual([webp.readUIntLE(24, 3) + 1, webp.readUIntLE(27, 3) + 1], operator ? [640, 960] : [960, 480], label);
}
let previews = 0, sounds = 0;
for (const item of CAREER_CATALOG) {
  if (item.preview) {
    await assertRender(item.preview, item.id, item.kind === 'characterSkin');
    previews++;
  }
  // A skinned slot also shows its factory finish beside the skins.
  if (item.kind === 'weaponSkin') await assertRender(standardRender('weaponSkin', item.weapon), `standard ${item.weapon}`, false);
  if (item.kind === 'characterSkin') await assertRender(standardRender('characterSkin'), 'standard operator', true);
  if (item.kind !== 'sound') continue;
  const folder = new URL(item.audio.slice(1), publicRoot);
  const manifest = JSON.parse(await fs.readFile(new URL('sources.json', folder), 'utf8'));
  assert.equal(manifest.kit, item.id);
  assert.deepEqual(manifest.assets.map(a => a.cue).sort(), ['death', 'kill', 'victory']);
  for (const asset of manifest.assets) {
    const audio = await fs.readFile(new URL(`${asset.cue}.ogg`, folder));
    assert.equal(audio.subarray(0, 4).toString(), 'OggS');
    const opus = audio.indexOf('OpusHead');
    assert.ok(opus >= 0, `${item.id}/${asset.cue} uses Opus`);
    assert.equal(audio[opus + 9], 1, 'mono');
    assert.equal(createHash('sha256').update(audio).digest('hex'), asset.sha256, 'manifest describes the shipped bytes');
    assert.equal(audio.length, asset.bytes);
    assert.equal(asset.source.http_status, 200);
    assert.equal(asset.source.provider, 'ElevenLabs Sound Effects');
    assert.ok(asset.metrics.decoded_duration_seconds <= COSMETIC_AUDIO_CHANNELS[asset.cue].seconds);
    assert.ok(asset.metrics.decoded_duration_seconds > (asset.cue === 'victory' ? 2.5 : 0.15));
    assert.ok(asset.metrics.sample_peak <= .75);
    assert.equal(asset.metrics.clipped_samples, 0);
    sounds++;
  }
}
// Counts derive from the catalog; the redesign adds data-only kinds, so the art set stays 11 skins (5 + 6 Blockworks) and 3 kits.
const previewItems = CAREER_CATALOG.filter(item => item.preview).length;
const kits = CAREER_CATALOG.filter(item => item.kind === 'sound').length;
assert.equal(previews, previewItems);
assert.equal(sounds, kits * 3);
assert.equal(previewItems, 11, 'no new preview artwork');
assert.equal(kits, 3, 'no new sound kits');
console.log('Cosmetics assets: eleven rendered skin previews with their factory finishes and nine ElevenLabs Opus cues match catalog paths, provenance hashes and bounded signal metrics.');
