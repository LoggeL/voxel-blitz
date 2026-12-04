# Skybox generation

Retired: the sky is now painted procedurally (`public/js/engine/sky.js`) and no code loads these files.

Generated with the built-in ImageGen tool. Original outputs copied unchanged into this directory as PNG (design sources, not loaded by the game). The game loads the `.webp` siblings (`cwebp -q 88`, about 50-80 KB instead of 1.2 MB each; regenerate them from the PNGs after any change). The sky shader handles spherical projection, the wrap transition and poles, with procedural fallback while loading or on failure.

## voxel-daylight.png

Use case: stylized-concept. Asset type: game skybox equirectangular panorama for Voxel Blitz, a colorful blocky voxel arena FPS. Generate a single 2:1 2048x1024 full 360 by 180 degree seamless equirectangular sky texture, horizon exactly midway. Bright clean blue daylight with sculpted angular low-poly cumulus clouds, broad calm blue zenith, pale blue horizon haze. Sky only, no terrain, buildings, characters, text, borders or watermark. Restrained stylized game art, crisp faceted cloud masses, readable unobtrusive background. Left and right edges must wrap seamlessly; poles calm with no features; lower hemisphere pale blue atmospheric haze. No sun disc (engine supplies directional sun).

## desert-daylight.png

Use case: stylized-concept. Asset type: Voxel Blitz voxel arena FPS skybox texture. Single 2:1 2048x1024 seamless equirectangular full 360x180 panorama. Bright desert daylight sky, rich azure zenith, pale warm ivory blue haze around horizon exactly at image midpoint, sparse long angular faceted cream-white clouds high overhead. Tasteful low-poly sculpted game art matching a colorful blocky desert shooter map; clean visibility, no orange cast. Sky only, no land, terrain, architecture, sun disc, characters, text or watermark. Left/right edges wrap seamlessly, quiet poles, lower hemisphere uniform pale atmospheric haze.

## volcanic-clouds.png

Use case: stylized-concept. Asset type: Voxel Blitz blocky voxel arena game skybox. Single 2:1 2048x1024 seamless full spherical equirectangular panorama, 360 degrees horizontal 180 vertical. Cool volcanic highland daylight sky with impressive broad angular faceted slate-blue and silver cloud banks, openings of clear blue, pale steel blue horizon exactly at vertical midpoint. Stylized low-poly game art; dramatic yet bright enough for colorful readable arena combat. Sky only, no mountains, ground, objects, buildings, sun disc, text or watermark. Seamless left-right wrap, calm poles, lower hemisphere pale steel-blue atmospheric haze.
