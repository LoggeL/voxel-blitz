import {
  GRAPHICS_PROFILES, GRAPHICS_TIERS, autoGraphicsTier, deviceFacts, graphicsQuality, probeGpuName, resolveGraphicsProfile,
  setGraphicsQuality,
} from '../engine/graphics-quality.js';
import { SOFTWARE_RENDERING_WARNING, classifyGpu } from '../engine/gpu-class.js';
import { PERFORMANCE_MODES, performanceMode, setPerformanceMode } from '../engine/load-governor.js';
import { dynamicResolution, setDynamicResolution } from '../engine/adaptive-resolution.js';
import { el } from './hud-support.js';

const TIER_LABELS = Object.freeze(Object.fromEntries(GRAPHICS_TIERS.map(tier => [tier.value, tier.label])));

/**
 * One-line feature list of a concrete tier, resolved for this device the way
 * a match will resolve it (touch never multisamples). GPU limits are unknown
 * before a renderer exists, so a capable desktop GPU is assumed.
 */
export function describeGraphicsTier(tier, facts = {}) {
  if (!GRAPHICS_PROFILES[tier]) return '';
  const profile = resolveGraphicsProfile(tier, { touch: !!facts.touch, maxSamples: 16, halfFloat: true });
  const parts = [
    profile.msaa ? `${profile.msaa}× MSAA` : profile.fxaa ? 'FXAA' : 'no edge smoothing',
    profile.hdr ? (profile.bloomLevels ? 'HDR bloom' : 'HDR') : 'no bloom',
    profile.ibl ? 'reflections' : 'no reflections',
    profile.shadowMapSize ? `sun shadows ${profile.shadowMapSize}px` : 'baked shadows only',
  ];
  if (profile.ssao) parts.push('ambient occlusion');
  if (profile.normalMaps) parts.push('normal maps');
  parts.push(`up to ${profile.renderScale}× pixel ratio`);
  return parts.join(' · ');
}

/**
 * Text the settings card shows for a preference: the tier it resolves to on
 * this device (AUTO names its pick) and that the change waits for a map load.
 */
export function graphicsSettingsSummary(preference, facts = {}) {
  const autoTier = autoGraphicsTier(facts);
  const tier = preference === 'auto' ? autoTier : preference;
  const gpu = classifyGpu(facts.renderer);
  const limits = facts.touch
    ? 'MSAA is off on touch devices; HDR switches off where the GPU lacks it.'
    : 'MSAA and HDR switch off where the GPU lacks them.';
  return {
    tier,
    autoTier,
    badge: preference === 'auto' ? `→ ${TIER_LABELS[autoTier]}` : '',
    software: gpu.software,
    help: `${gpu.software ? `${SOFTWARE_RENDERING_WARNING} ` : ''}AUTO picks ${TIER_LABELS[autoTier]} on this device${gpu.name ? ` (${gpu.name})` : ''}. ${TIER_LABELS[tier]}: ${describeGraphicsTier(tier, facts)}. `
      + `Changes apply when the next map loads. ${limits}`,
  };
}

/** Graphics quality select for the DISPLAY settings group. */
export class GraphicsSettings {
  mount(parent) {
    this.root = el('section', 'vb-frame-settings vb-graphics-settings', parent);
    this.root.setAttribute('aria-label', 'Graphics quality');
    const row = el('div', 'vb-setting-row', this.root);
    const header = el('div', 'vb-setting-header', row);
    const label = el('label', 'vb-label', header);
    label.textContent = 'GRAPHICS QUALITY';
    label.htmlFor = 'settings-graphics-quality';
    this.badge = el('span', 'vb-setting-val', header, 'settings-graphics-quality-hint');
    this.select = el('select', 'vb-select', row, 'settings-graphics-quality');
    this.select.setAttribute('aria-describedby', 'settings-graphics-help');
    for (const tier of GRAPHICS_TIERS) {
      const option = el('option', '', this.select);
      option.value = tier.value;
      option.textContent = tier.label;
    }
    this.help = el('p', 'vb-frame-help', this.root, 'settings-graphics-help');
    this.select.addEventListener('change', () => {
      setGraphicsQuality(this.select.value);
      this.update();
    });
    this.mountPerformanceMode(this.root);
    this.mountDynamicResolution(this.root);
    this.update();
    globalThis.requestIdleCallback?.(() => { probeGpuName(); this.update(); }, { timeout: 4000 });
    return this.root;
  }

  /** Applies at once, also mid-match (load-governor.js). */
  mountPerformanceMode(parent) {
    const row = el('div', 'vb-setting-row', parent);
    const label = el('label', 'vb-label', el('div', 'vb-setting-header', row));
    label.textContent = 'PERFORMANCE MODE';
    label.htmlFor = 'settings-performance-mode';
    const select = el('select', 'vb-select', row, 'settings-performance-mode');
    for (const mode of PERFORMANCE_MODES) {
      const option = el('option', '', select);
      option.value = mode.value;
      option.textContent = mode.label;
    }
    select.value = performanceMode();
    select.setAttribute('aria-describedby', 'settings-performance-mode-help');
    select.addEventListener('change', () => setPerformanceMode(select.value));
    el('p', 'vb-frame-help', parent, 'settings-performance-mode-help').textContent =
      'AUTO cuts back decoration (particles, debris, distant detail, how often shadows refresh) while frames are slow. '
      + 'MAX always does, for the smoothest game. Enemies, damage and warnings look the same in every mode.';
  }

  /** Unlike the tier, this applies at once, also mid-match. */
  mountDynamicResolution(parent) {
    const row = el('div', 'vb-setting-row', parent);
    const label = el('label', 'vb-label', el('div', 'vb-setting-header', row));
    label.textContent = 'DYNAMIC RESOLUTION';
    label.htmlFor = 'settings-dynamic-resolution';
    const select = el('select', 'vb-select', row, 'settings-dynamic-resolution');
    for (const [value, text] of [['1', 'ON'], ['0', 'OFF']]) {
      const option = el('option', '', select);
      option.value = value;
      option.textContent = text;
    }
    select.value = dynamicResolution() ? '1' : '0';
    select.setAttribute('aria-describedby', 'settings-dynamic-resolution-help');
    select.addEventListener('change', () => setDynamicResolution(select.value === '1'));
    el('p', 'vb-frame-help', parent, 'settings-dynamic-resolution-help').textContent =
      'Draws fewer pixels while that actually shortens slow frames, and returns to full resolution afterwards.';
  }

  update() {
    if (!this.root) return;
    const preference = graphicsQuality();
    this.select.value = preference;
    const summary = graphicsSettingsSummary(preference, deviceFacts());
    this.badge.textContent = summary.badge;
    this.help.textContent = summary.help;
    this.root.dataset.tier = summary.tier;
  }
}
