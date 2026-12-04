# Waiting lobby: one screen

References generated with ImageGen (`gpt-image-2`), each with its prompt file.
Names and values in them are illustrative; the lobby shows authoritative state.

Chosen: `alt-a-header-invite`. The room code sits beside the title, mission and
operators share the remaining height, and the actions are pinned along the
bottom. It keeps the existing lobby look and still fits a landscape phone.
`alt-b-command-rail` takes width from the roster and `alt-c-map-hero` spends
the height on artwork, so both fail on small screens.

Layout by viewport (`public/styles/lobby-roster.css`):

- Width 761+ and height 600+: one screen; cards scroll inside themselves.
- Width 600+ and height under 600 (landscape phones): one screen, slim header,
  no map preview.
- Narrower: page scroll; code near the top, actions stuck to the bottom.

Menu rows inside Mission Setup: Conquest pairs mode with map and bots with the
rules menu (height 600+, card 380 px or wider) so the preview keeps its height.
Landscape phones show one menu per row.
