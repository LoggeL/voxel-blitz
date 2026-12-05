# Waiting lobby on landscape phones: keep the map preview

References generated with ImageGen (`gpt-image-2`), each with its prompt file.
Names and values in them are illustrative; the lobby shows authoritative state.

Chosen: `alt-a-map-tile`. The preview sits beside the mission menus, so it costs
width instead of height: all four Conquest menus still fit a 844 x 390 screen,
and the header row and action bar stay where they were. `alt-b-hero-tray` needs
two menus side by side, which cuts long map names, and its image shrinks to a
strip as soon as a mode adds a fifth line. `alt-c-header-banner` costs nothing,
but a 52 px banner is too small to read as a map.

Differences from the reference, all in `public/styles/lobby-roster.css`:

- No MISSION SETUP heading (it was already hidden on short screens).
- The existing title and invite row are kept as they are.
- Menu values use a condensed face so long map and mode names fit.
- Long names wrap on the preview's name plate instead of being cut; the plate
  stays the full-length reading when a closed menu has to shorten a name.
- Capacity line, mode hint and match details scroll below the menus.
- Up to 1000 px wide, the mission card takes some width from the roster; the
  roster count and filters each keep one line there.
