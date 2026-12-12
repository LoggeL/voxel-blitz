// Only the wheel browser test starts this server. Change the private S&D
// inventory between input events. Real game ticks deliver every change.
import { humanPlayer, serveEngineCommands } from './engine-fixture.mjs';

function inventory(engine, ids) {
  const player = humanPlayer(engine);
  const mode = engine.mode.policy;
  const state = mode._state(player);
  state.owned = new Set(ids);
  mode._syncPlayer(player, state);
  return mode.playerSnapshot(player).owned;
}

serveEngineCommands({
  issue(engine) {
    const mode = engine.mode.policy;
    if (engine.entities.size === 1) engine.addClient('wheel-rival', 'Rival');
    if (mode.phase === 'prep') mode._startLive();
    return inventory(engine, ['rifle', 'smg', 'shotgun', 'revolver', 'knife']);
  },
  removeFirst: engine => inventory(engine, ['smg', 'shotgun', 'revolver', 'knife']),
  removePointed: engine => inventory(engine, ['shotgun', 'revolver', 'knife']),
  clear: engine => inventory(engine, []),
});

await import('../../server/index.js');
