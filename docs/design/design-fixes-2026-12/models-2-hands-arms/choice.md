# First-person hands and sleeves (models-2-hands-arms)

Two ImageGen alternatives (`a.prompt.txt`, `b.prompt.txt`). **A is the primary reference**:
matte black gloves with fused palm and fingers, a slim slate-blue ripstop sleeve with one coyote
strap, and a support hand cupping the fore-end with the thumb forward. From B only the SMG
framing is taken (both hands on screen) and the low four-knuckle guard.

Shared hand anchors (`shared/avatar-hands.js`) are unchanged: they also drive third-person poses
and arm hitboxes. The SMG support glove is first-person only.

One deviation after checking screenshots: A's palm-under support hand disappears behind its own
forearm from the game camera, so the support glove clamps the fore-end from the near side with the
knuckles toward the eye (`kit.js`, style `cradle`, per-weapon reach in `SUPPORT_REACH`).
Rebuild the assets with `tools/blender/hands/rebuild.sh`.
