# Bastion alert banner

Chosen: `a-console-plate` (accent rail, status lamp, hazard ticks; teal hint, amber breach/event, red return).
It stays compact over the arena. `b-hazard-ribbon` was wider and louder for a hint that is on screen
through every break.

Implemented in `public/styles/mode-hud.css`; urgency comes from `public/js/ui/bastion-hud.js`.

Narrow portrait touch phones also wrap the header stage line and hostile counts inside their columns
(they printed over each other), and the plate is hidden once the run is over.
