# Cluster quick reload

The built-in ImageGen tool used [this prompt](prompt.txt) and screenshots
of the desktop and touch launcher to make [three HUD concepts](timing-alternatives.png).
I chose A because the player can see the timing mark while looking at the
world. B draws attention to the corner of the screen and C puts a second
ring around the aim marker.

## In the game

- [Gold window](captures/gold.jpg) at 1440 × 810. The meter sits below the aim marker, as in A. The tick enters the gold section two seconds after launch. The text changes to TAP FIRE NOW so the cue also works without color or sound.
- [Split](captures/split.jpg) and [falling trails](captures/comets.jpg) at 1440 × 810. Once the prompt appears, holding fire narrows the camera view from the truck. The count and timer sit on either side of the truck icon. The sight uses the server's individual launch and landing events.
- [Landscape](captures/landscape.jpg) at 844 × 390. The narrower meter leaves room for the map and FIRE button.
- [Portrait](captures/portrait.jpg) at 390 × 844. The timing meter sits below MODE. While zoomed, the map shrinks to a counter under the vehicle panel, clear of the split and distance marker. Releasing restores the map.

These are captures from a local solo Frontier match in muted Chromium with
phone sizes tested through touch emulation. The test switched modes, fired,
earned the bonus, zoomed in and released, then tried an early tap on a second
launch. The server restored the full rack after 12 seconds on success. An
early tap kept the normal six-second wait for the first HE charge.
