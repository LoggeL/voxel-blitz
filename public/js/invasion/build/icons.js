// Line icons of the Invasion hotbar, 48 x 32, drawn in currentColor.
const svg = body => `<svg viewBox="0 0 48 32" aria-hidden="true" fill="currentColor">${body}</svg>`;
const bag = (x, y) => `<rect x="${x}" y="${y}" width="13" height="7.4" rx="3.5"/>`;
const hedgehog = (cx) => `<g stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M${cx - 9} 27L${cx + 9} 7M${cx + 9} 27L${cx - 9} 7M${cx} 4V28"/></g>`;

export const ICONS = {
  sandbags: svg(bag(3.5, 22) + bag(17.5, 22) + bag(31.5, 22) + bag(10.5, 13.6) + bag(24.5, 13.6) + bag(17.5, 5.2)),
  wall: svg('<path d="M5 6h9v4h5V6h10v4h5V6h9v7H5zM5 15h13v5H5zM20 15h16v5H20zM38 15h5v5h-5zM5 22h6v6H5zM13 22h17v6H13zM32 22h11v6H32z"/>'),
  steelwall: svg('<path fill-rule="evenodd" d="M5 3h38v26H5zM9 7v18h13V7zM26 7v18h13V7z"/><path d="M11 10l9 12h-4l-5-7zM28 10l9 12h-4l-5-7z"/>'),
  gate: svg('<path d="M3 3h7v26H3zM38 3h7v26h-7zM12 8h24v3H12zM12 25h24v3H12zM15 11h3v14h-3zM22.5 11h3v14h-3zM30 11h3v14h-3z"/>'),
  wire: svg('<g fill="none" stroke="currentColor" stroke-width="2.2"><ellipse cx="13" cy="17" rx="7" ry="10"/><ellipse cx="24" cy="17" rx="7" ry="10"/><ellipse cx="35" cy="17" rx="7" ry="10"/><path d="M2 17h44"/></g><path d="M9 14l3 3-3 3-3-3zM24 4l3 3-3 3-3-3zM39 14l3 3-3 3-3-3zM18 24l3 3-3 3-3-3z"/>'),
  traps: svg(hedgehog(14) + hedgehog(34)),
  mines: svg('<path d="M19 6h10v5H19z"/><path d="M11 12h26l5 9H6z"/><path d="M6 23h36v5H6z"/>'),
  mgturret: svg('<path d="M10 7h19v10H10zM29 9.5h17v3.4H29zM29 14h13v2.4H29zM4 9h6v6H4zM17 17h7v4h-7z"/><path stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M20 20L10 29M20 20l11 9M20 21v8"/>'),
  atturret: svg('<path d="M9 8h17l5 13H6zM28 10h19v4.2H28zM42 8h5v8h-5z"/><path d="M5 23h29v6H5z"/><circle cx="17" cy="14" r="2.4" fill="#0b1117"/>'),
  ammo: svg('<path fill-rule="evenodd" d="M6 9h36v20H6zM21 12v5h-5v4h5v5h6v-5h5v-4h-5v-5z"/><path d="M15 3h18v4H15z"/>'),
  tesla: svg('<path d="M14 26h20v5H14zM21 11h6v15h-6z"/><path d="M17 14h14v2.4H17zM17 18.5h14v2.4H17z"/><ellipse cx="24" cy="7" rx="12" ry="5.5"/><path d="M11 9L3 17h5l-4 11 11-15h-5l5-4zM37 9l8 8h-5l4 11-11-15h5l-5-4z"/>'),
  flame: svg('<path d="M3 12h17v11H3zM20 14.5h11v5.6H20zM6 25h11v6H6z"/><path d="M31 17c4-6 8-4 9-11 3 4 3 6 5 4 3 8 2 17-6 19-6 1-9-4-8-12z"/>'),
  mortar: svg('<path d="M13 20L31 1l7 6-18 19z"/><path stroke="currentColor" stroke-width="2.6" stroke-linecap="round" fill="none" d="M27 13l10 17M27 13l-1 17"/>' + bag(2, 23.6) + bag(16, 23.6)),
  railgun: svg('<path d="M3 8h13v13H3zM6 23h24v7H6zM16 9h29v3.6H16zM16 16.400h29V20H16zM22 7h4v15h-4zM30 7h4v15h-4zM38 7h4v15h-4z"/><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M46 2l-4 4h4l-4 5"/>'),
  springplate: svg('<path d="M4 26h40v4H4z"/><path d="M8 22L34 5l3 4-24 17z"/><path fill="none" stroke="currentColor" stroke-width="2.4" d="M27 25l8-2-8-3 8-2-8-3 7-2"/><path d="M39 2l7 1-3 6z"/>'),
  thresher: svg('<path d="M2 4h7v25H2zM39 4h7v25h-7zM9 4h30v3H9z"/><path d="M12 14h24v9H12z"/><path d="M13 8l5 6h-5zM21 8l5 6h-5zM29 8l5 6h-5zM18 29l-5-6h5zM26 29l-5-6h5zM34 29l-5-6h5z"/>'),
  wreckarm: svg('<path d="M9 4h5v25H9zM3 28h17v3H3zM2 3h38v4H2z"/><path stroke="currentColor" stroke-width="2.2" d="M36 6l-6 11"/><circle cx="27.500" cy="21.500" r="7"/>'),
  trebuchet: svg('<path d="M12 29L22 11l3 0 10 18h-5l-6.500-13L17 29z"/><path stroke="currentColor" stroke-width="3" stroke-linecap="round" d="M14 18L40 4"/><path d="M6 14h9v9H6z"/><circle cx="42" cy="4.500" r="4"/>'),
  airstrike: svg('<g transform="rotate(38 24 16)"><path d="M11 2h4v14l-2 5-2-5zM22 6h4v16l-2 6-2-6zM33 2h4v14l-2 5-2-5z"/><path d="M8 0h10v3H8zM19 4h10v3H19zM30 0h10v3H30z"/></g>'),
  lance: svg('<path d="M21.5 1h5v19h-5zM15 3h2.6v12H15zM30.400 3H33v12h-2.6z"/><g fill="none" stroke="currentColor" stroke-width="2.4"><ellipse cx="24" cy="24" rx="19" ry="6.4"/><ellipse cx="24" cy="24" rx="9" ry="3"/></g>'),
  resupply: svg('<path d="M24 1C12.500 1 6 7.500 5 15h38C42 7.500 35.500 1 24 1z"/><path stroke="currentColor" stroke-width="1.5" d="M7 15l12 9M41 15l-12 9M20 15l2 8M28 15l-2 8" fill="none"/><path fill-rule="evenodd" d="M16 22h16v10H16zM23 24v2h-2v2h2v2h2v-2h2v-2h-2v-2z"/>'),
  sentry: svg('<path d="M13 4h19v11H13zM32 6.500h15V10H32zM32 11h11v2.500H32zM20 15h8v5h-8z"/><path d="M9 20h30l-4 11H13z"/><path fill="#0b1117" d="M17 24h14v2.500H17z"/>'),
  napalm: svg('<path fill-rule="evenodd" d="M12 27c-5 0-8-3.5-8-8 0-6 6-8 6-15 4 3 6 6 5.5 10 1.5-1 2.3-2.6 2.3-4.6C21 12.500 21 16 21 19c0 4.5-4 8-9 8zm.5-3c2 0 3.5-1.400 3.500-3.400 0-2.400-2.400-3.600-3-6-1.800 2-4 3.700-4 6 0 2 1.500 3.400 3.500 3.400zM35 29c-6 0-10-4-10-10C25 11 33 9 33 0c5 4 7.500 8 7 13 2-1.500 3-3.500 3-6 3.500 4 4 8 4 12 0 6-5 10-12 10zm.5-3.500c2.600 0 4.500-1.800 4.500-4.300 0-3-3-4.700-3.800-8-2.400 2.700-5.200 4.900-5.200 8 0 2.500 1.900 4.300 4.500 4.300z"/><path d="M2 29h19v3H2z"/>'),
  emp: svg('<path d="M27 1L14 19h8l-2 12 14-19h-9z"/><g fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M10 7a16 16 0 0 0 0 18M38 7a16 16 0 0 1 0 18M4 3a24 24 0 0 0 0 26M44 3a24 24 0 0 1 0 26"/></g>'),
  bell: svg('<path fill-rule="evenodd" d="M22 1h4v3c6 1 9 5 9.500 12l.8 7 3.200 4H8.500l3.200-4 .8-7C13 9 16 5 22 4zM25.500 7l-3 6 3.500 3-3.500 8 7-9-3.500-3 2-5z"/><path d="M20 28.500h8a4 3 0 0 1-8 0z"/><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" d="M5 12a14 14 0 0 0-1 10M43 12a14 14 0 0 1 1 10"/>'),
  freight: svg('<path fill-rule="evenodd" d="M12 3h24l3 5v14l-4 4H13l-4-4V8zM14 7v6h8V7zM26 7v6h8V7zM14.500 20a2.200 2.200 0 1 0 4.400 0 2.200 2.200 0 1 0-4.400 0zM29.100 20a2.200 2.200 0 1 0 4.400 0 2.200 2.200 0 1 0-4.400 0z"/><path d="M21 0h6v2h-6zM8 27h32v2H8zM11 30h5l-1.500 2h-5zM32 30h5l1.500 2h-5z"/>'),
  decoys: svg('<circle cx="14" cy="6.500" r="5"/><path d="M8.500 6h11v-2a5.500 4.500 0 0 0-11 0z"/><path d="M8 12.500h12a4 4 0 0 1 4 4v3a2 2 0 0 1-4 0v7a3 3 0 0 1-5.500 1.500h-1A3 3 0 0 1 8 26.500v-7a2 2 0 0 1-4 0v-3a4 4 0 0 1 4-4z"/><path d="M5 30h18v2H5zM29 14h9a3.500 3.500 0 0 1 3.500 2.500H47v2.500h-5.500v2.500H28A3.700 3.700 0 0 1 29 14z"/><rect x="25" y="22.500" width="21" height="8" rx="4"/>'),
  hornets: svg('<g><path d="M21 12h6l2 5-5 9-5-9z"/><path fill="none" stroke="currentColor" stroke-width="2" d="M20 13L12 9M28 13l8-4"/><ellipse cx="11" cy="8" rx="7" ry="2.200"/><ellipse cx="37" cy="8" rx="7" ry="2.200"/></g><path d="M8 19h4l1.500 3-3.500 6-3.500-6zM36 19h4l1.500 3-3.500 6-3.500-6z"/><path d="M3 17.200h6.500v1.500H3zM10.500 17.200H17v1.500h-6.500zM31 17.200h6.500v1.500H31zM38.500 17.200H45v1.500h-6.500z"/>'),
  build: svg('<path d="M4 17h12v5H4zM18 17h12v5H18zM4 24h6v5H4zM12 24h12v5H12zM26 24h9v5h-9z"/><path d="M28 2l12 0 4 5-3 3-4-4-3 0-13 13-5-4L28 2z"/>'),
  supply: svg('<path fill-rule="evenodd" d="M7 4h34v24H7zM11 8v4h26V8zM11 15v9h26v-9zM20 17h8v3h-8z"/>'),
  tesla: svg('<circle cx="24" cy="7" r="6"/><path d="M21 13h6l3 14H18zM11 28h26v3H11z"/><path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" d="M15 5L7 9l5 2-8 6M33 5l8 4-5 2 8 6"/>'),
  flame: svg('<path d="M4 15h19v13H4zM23 18h11v5H23zM8 9h11v6H8z"/><path d="M36 26c-4-5 0-8 1-13 3 3 4 5 3 7 2-1 3-3 3-5 4 5 4 9 1 12-3 2-6 2-8-1z"/>'),
  mortar: svg('<path d="M27 2l7 4-12 19-7-4z"/><path d="M11 24h24v4H11zM4 29h40v3H4z"/><path stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M28 13l9 13"/><circle cx="41" cy="6" r="3.6"/>'),
  rotate: svg('<path fill="none" stroke="currentColor" stroke-width="3.4" d="M35 9a13 12 0 1 0 2 11"/><path d="M39 1v14H25z"/>'),
  level: svg('<path d="M4 24h40v4H4z"/><path d="M21 4h6v12h5l-8 7-8-7h5z"/>'),
  recenter: svg('<g fill="none" stroke="currentColor" stroke-width="2.6"><circle cx="24" cy="16" r="8"/><path d="M24 3v5M24 24v5M11 16h5M32 16h5"/></g><circle cx="24" cy="16" r="2.5"/>'),
  rotateLeft: svg('<path fill="none" stroke="currentColor" stroke-width="3.2" d="M14 11a11 11 0 1 1-1 11"/><path d="M10 3v12h12z"/>'),
  rotateRight: svg('<path fill="none" stroke="currentColor" stroke-width="3.2" d="M34 11a11 11 0 1 0 1 11"/><path d="M38 3v12H26z"/>'),
  generic: svg('<path fill-rule="evenodd" d="M9 4h30v24H9zM14 9v14h20V9z"/>'),
};

export const iconFor = id => ICONS[id] ?? ICONS.generic;
