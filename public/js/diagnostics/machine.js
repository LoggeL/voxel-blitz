// What the browser tells about this computer. Nothing here is stored or sent.
import * as quality from '../engine/graphics-quality.js';
import { dynamicResolution } from '../engine/adaptive-resolution.js';
import { fpsMode } from '../engine/frame-rate.js';

/** Renderers that paint on the processor: hardware acceleration is off, blocked or missing. */
export function isSoftwareRenderer(name) {
  return /swiftshader|basic render|llvmpipe|softpipe|software|gdi generic|\bwarp\b/i.test(String(name || ''));
}

/** "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11)" -> "NVIDIA GeForce RTX 3060". */
export function cleanGpuName(raw) {
  let name = String(raw || '').trim();
  if (/swiftshader/i.test(name)) return 'SwiftShader';
  const angle = /^ANGLE \((.*)\)$/.exec(name);
  if (angle) name = angle[1].split(/,\s*/).slice(1, 2)[0] || angle[1];
  return name.replace(/^ANGLE Metal Renderer:\s*/i, '').replace(/\s*\(0x[0-9a-f]+\)/gi, '').replace(/\s*Direct3D.*$/i, '')
    .replace(/\s*\(LLVM[^)]*\)?.*$/i, '').replace(/,? or similar$/i, '').replace(/\s+/g, ' ').trim().slice(0, 60);
}

/** Graphics inside the processor, which a second card can replace. */
export function isIntegratedGpu(name) {
  return /\bIntel\b(?!.*\bArc\b.*\b[AB]\d{3})|Radeon\(?T?M?\)? (?:Graphics|Vega \d+ Graphics)|Radeon Vega/i.test(String(name || ''));
}

/** The module behind PERFORMANCE MODE (AUTO, OFF, MAX), or null in a build without it. */
export const loadGovernorModule = () => import('../engine/load-governor.js').catch(() => null);

export function browserAndSystem(nav = globalThis.navigator) {
  const ua = String(nav?.userAgent || '');
  const find = (pattern) => pattern.exec(ua)?.[1];
  const browser = [['Edge', /Edg(?:A|iOS)?\/(\d+)/], ['Opera', /OPR\/(\d+)/], ['Firefox', /(?:Firefox|FxiOS)\/(\d+)/], ['Chrome', /(?:Chrome|CriOS)\/(\d+)/], ['Safari', /Version\/(\d+)[\d.]* (?:Mobile\/\w+ )?Safari/]]
    .map(([name, pattern]) => [name, find(pattern)]).find(([, version]) => version);
  const os = /Windows/.test(ua) ? 'Windows' : /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) ? 'iOS'
    : /Mac OS X/.test(ua) ? (nav?.maxTouchPoints > 1 ? 'iPadOS' : 'macOS') : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : '';
  return { browser: browser ? browser.join(' ') : 'unknown browser', os };
}

/** Everything except the display rate. `gl` is the benchmark's own context, or null when WebGL 2 is missing. */
export async function readMachine(gl) {
  const nav = globalThis.navigator || {};
  let raw = '';
  if (gl) {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    raw = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
  }
  const facts = quality.deviceFacts?.() ?? { touch: quality.isTouchDevice(), deviceMemory: Number(nav.deviceMemory) || undefined };
  const profile = quality.resolveGraphicsProfile(undefined, facts);
  const performanceMode = (await loadGovernorModule())?.performanceMode() ?? null;
  // Rough speed of this card by its name, 1 = the reference machine; null when unknown or in a build without the table.
  const gpuPower = (await import('../engine/gpu-class.js').catch(() => null))?.classifyGpu(raw).power ?? null;
  let battery = null;
  try {
    const state = await nav.getBattery?.();
    if (state) battery = { charging: state.charging, level: state.level };
  } catch { /* Firefox and Safari do not tell */ }
  const pixelRatio = Math.round((globalThis.devicePixelRatio || 1) * 100) / 100;
  const width = globalThis.innerWidth || 0;
  const height = globalThis.innerHeight || 0;
  const scale = Math.min(pixelRatio, profile.renderScale);
  return {
    gpu: cleanGpuName(raw), software: isSoftwareRenderer(raw), webgl2: !!gl, integratedGpu: isIntegratedGpu(raw), gpuPower,
    cores: nav.hardwareConcurrency || null, memoryGb: nav.deviceMemory || null,
    width, height, pixelRatio, pixels: width * height * scale * scale,
    ...browserAndSystem(nav), touch: facts.touch, battery,
    preference: quality.graphicsQuality(), tier: profile.name || profile.tier, hasMinimum: quality.GRAPHICS_TIERS.some(({ value }) => value === 'minimum'),
    performanceMode, dynamicResolution: dynamicResolution(), fpsCap: Number(fpsMode()) || 0,
  };
}

/** Median animation-frame rate of the page while nothing is going on. */
export function measureRefresh(frame, now, ms = 1400) {
  return new Promise((resolve) => {
    const gaps = [];
    let last = null;
    const until = now() + ms;
    const step = (at) => {
      if (last !== null && at > last) gaps.push(at - last);
      last = at;
      if (now() < until) { frame(step); return; }
      gaps.sort((a, b) => a - b);
      // The faster third is the display; the rest may be work left over from the menu.
      const gap = gaps[Math.floor(gaps.length / 3)];
      resolve(gap ? 1000 / gap : null);
    };
    frame(step);
  });
}
