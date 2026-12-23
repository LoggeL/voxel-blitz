# Team pings

Team Deathmatch, Search and Destroy and Bastion. Conquest has its own spotting,
comm rose and squad orders (docs/conquest.md); Titanfall and TTT have no pings.

| Input | Tap | Hold |
| --- | --- | --- |
| Keyboard | `Y` pings what the crosshair is on | `U` opens the rose, release sends |
| Controller | D-pad right (while it does not open the armory) | D-pad right, right stick picks |
| Touch | PING | COMMS, then tap a call |

A tap resolves in this order: an enemy in plain sight, the bomb on the ground
(Search and Destroy), a bomb site by its letter, else the spot the view ray
hits. The rose has six calls: ENEMY HERE, GOING HERE, DEFEND HERE (Bastion:
REPAIR HERE), NEED HELP, YES, NO.

Rules (`shared/pings.js` holds the numbers, `server/sim/pings.js` the logic):

- The client sends `{t:'teamPing'}` or `{t:'teamPing', call}` and no aim. The
  server uses the player's own authoritative position and view.
- An enemy counts only with a clear line of sight: voxels and smoke block it.
  The mark is the place where the enemy was seen and does not follow them.
- Only the living ping, never on the result screen. In Search and Destroy the
  dead therefore tell the living nothing.
- One live mark per player, a cooldown of 0.9 s, at most four in eight seconds.
  Marks last 6 s, NEED HELP 10 s or until the caller falls.
- `{t:'pings', l:[row, ...]}` goes to the caller's team only, as its own frame
  after a tick and only when that team's list changed. The shared snapshot does
  not mention pings, so the other team never receives them. Clients that do not
  know the message ignore it.
- NEED HELP and DEFEND HERE send the two nearest bots of the team within 45 m
  there, unless they are busy with the bomb. Bastion has no bots.

On screen (`public/js/ui/team-pings.js`): a glyph with a caption and a distance,
pinned to the screen edge while out of view, one row in the kill feed for a
mate's ping, one quiet cue. Test: `node tools/team-pings-test.mjs`.
