// Controller in a modal dialog: D-pad or left stick moves between the buttons, A presses, B closes.
const driven = new WeakMap(); // dialog -> buttons held

export function driveDialogWithPad(dialog, close) {
  if (driven.has(dialog)) return;
  driven.set(dialog, {});
  const poll = () => {
    if (!dialog.open) { driven.delete(dialog); return; }
    requestAnimationFrame(poll);
    const pad = Array.from(navigator.getGamepads?.() || []).find(entry => entry?.connected);
    if (!pad) return;
    const down = (index) => !!pad.buttons[index]?.pressed;
    const [x = 0, y = 0] = pad.axes, held = driven.get(dialog);
    const now = { a: down(0), b: down(1), next: down(13) || down(15) || y > 0.6 || x > 0.6, back: down(12) || down(14) || y < -0.6 || x < -0.6 };
    driven.set(dialog, now);
    const pressed = (key) => now[key] && !held[key];
    const buttons = [...dialog.querySelectorAll('button:not(:disabled)')].filter(button => button.offsetParent !== null);
    if (pressed('b')) close();
    else if (pressed('a')) document.activeElement?.click?.();
    else if (pressed('next') || pressed('back')) {
      const at = buttons.indexOf(document.activeElement);
      buttons[(at + (pressed('next') ? 1 : -1) + buttons.length) % buttons.length]?.focus();
    }
  };
  poll();
}
