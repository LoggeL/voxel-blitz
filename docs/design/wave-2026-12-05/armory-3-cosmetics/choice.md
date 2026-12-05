# ARMORY skin pictures: design choice

Three gpt-image-2 alternatives for the SKIN group of the WEAPONS bench, which showed
two text-only cards (prompts and references in this folder):

- `skin-cards-gallery` (chosen): the existing two-column list, each card topped by a
  large render over a collection-tinted glow, name and state chip, description below.
  It keeps the bench's groups, focus order, hover preview and chip states, and stays
  two columns on a phone.
- `skin-cards-rows`: reads well on desktop, but the text column collapses at 390 px.
- `skin-cards-showcase`: the large banner repeats the 3D inspector next to it, and
  square crops cannot show a long gun.

The references are layout direction only. Their guns, stats, currencies and labels
are invented; every picture in the game is rendered from the live gameplay models
by `tools/render-cosmetic-previews.mjs`, and states and gates come from the career
authority.
