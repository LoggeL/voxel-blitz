# Nine improvements: design references (2026-12-23)

Generated with gpt-image-2 from the prompt files beside them, two alternatives per screen.

| Screen | Chosen | Why |
| --- | --- | --- |
| Next map vote (`vote-a`, `vote-b`) | **A** | The strip takes the place of today's approval footer, and the scoreboard keeps its width. |
| Quick Play per mode (`quick-a`, `quick-b`) | **A** | One button and one row of modes. The panel does not grow, and a returning player still needs one click. |
| Records (`records-a`, `records-b`) | **B** | All three boards at a glance, and short lists do not look empty. On a phone the columns stack. |
| Invasion loadout (`loadout-a`, `loadout-b`) | **B** | The belt fits where the class strip of the deploy screen is, with the map still in view. The list of team mates is left out, the HUD stays quiet. |

The pictures set layout and hierarchy. Type, colours and spacing come from the existing stylesheets, map pictures from `public/assets/maps`,
and every name and number from the game state.

Built differently from the picture: the Invasion belt has four CALL places and no SIDEARM place, because the revolver is the only sidearm
of the mode. Which team mate carries a call stands beside it in the list.
