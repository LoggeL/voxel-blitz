import { installFakeDom } from '../lib/conquest-ui-dom.mjs';
import { WeaponWheelController } from '../../public/js/ui/weapon-wheel.js';
import { WheelSelection } from '../../public/js/ui/weapon-wheel/selection.js';
import { direction, overTile, trayCardAt, wheelAngleForSlot, wheelFrame } from '../../public/js/ui/weapon-wheel/geometry.js';

const zero = { top: 0, right: 0, bottom: 0, left: 0 };
const roster = Array.from({ length: 24 }, (_, i) => ({
  id: 'item' + i, name: 'ITEM ' + i, group: 'group' + Math.floor(i / 3), owned: true, current: i === 0,
  ammo: '6 / 4', icon: 'icon' + i, key: String(i + 1), order: i,
}));

function cardCenter(box, i) {
  return [
    box.x + box.cardW / 2 + (box.vertical ? 0 : i * (box.cardW + box.spacing)),
    box.y + box.cardH / 2 + (box.vertical ? i * (box.cardH + box.spacing) : 0),
  ];
}

function dragCases(ok) {
  const edge = angle => direction(Math.sin(angle * Math.PI / 180), -Math.cos(angle * Math.PI / 180), 8, 0, true);
  ok(edge(23) === 0 && edge(25) === 1 && edge(-23) === 0 && edge(-25) === 7,
    'jitter across a sector seam does not chatter or make its neighbor unreachable');
  ok(direction(0, .4, 8, 0, true) < 0 && direction(0, .4, 8, 0, false) === 4,
    'touch inside the visible hub is neutral, virtual controls keep their radial response');
  for (let count = 1; count <= 8; count++) {
    const half = Math.PI / count;
    ok(overTile(.74 * Math.sin(half), -.74 * Math.cos(half), count) === (count === 1)
      && overTile(0, -.74, count) && !overTile(0, -.484, count) && !overTile(0, -1.01, count),
    `${count} sectors keep inner, outer and angular gaps inert`);
  }

  for (const [width, height, safe = zero] of [
    [1440, 900], [1280, 720], [900, 850], [390, 844], [320, 568],
    [834, 1194], [844, 390], [568, 320], [844, 390, { ...zero, left: 44, right: 32, bottom: 21 }],
  ]) {
    const frame = wheelFrame(width, height, safe, true);
    const { cx, cy, radius } = frame;
    for (let segment = 0; segment < 8; segment++) {
      const angle = wheelAngleForSlot(segment, 8) * Math.PI / 180;
      const fromX = Math.cos(angle) * .738, fromY = Math.sin(angle) * .738;
      for (const sign of [-1, 1]) {
        const model = new WheelSelection();
        model.update(roster);
        for (let step = 0; step <= 20; step++) {
          const turn = angle + sign * step / 20 * Math.PI / 4;
          const result = model.aim(.738 * Math.cos(turn), .738 * Math.sin(turn),
            { absolute: true }, frame, model.cards(frame));
          model.select(result.index, result.card);
        }
        ok(model.active === (segment + sign + 8) % 8,
          `${width}×${height} group ${segment} a circular sweep in either direction leaves the old tray`);
      }
      for (let i = 0; i < 3; i++) {
        const model = new WheelSelection();
        model.update(roster);
        const point = (x, y) => {
          const result = model.aim(x, y, { absolute: true }, frame, model.cards(frame));
          model.select(result.index, result.card);
        };
        point(fromX, fromY);
        const box = model.cards(frame);
        const label = `${width}×${height} group ${segment} card ${i}`;
        ok(box.x >= safe.left && box.y >= safe.top && box.x + box.width <= width - safe.right &&
          box.y + box.height <= height - safe.bottom && box.cardW >= 44 && box.cardH >= 44,
        label + ' has a finger-sized target inside the safe area');
        const [px, py] = cardCenter(box, i);
        const toX = (px - cx) / radius, toY = (py - cy) / radius;
        let stable = true;
        // A direct line to a distant card can cross another wedge or a gutter.
        for (let step = 1; step <= 20; step++) {
          const t = step / 20;
          point(fromX + (toX - fromX) * t, fromY + (toY - fromY) * t);
          if (model.active !== segment) stable = false;
        }
        ok(stable && model.onCard && model.selected === segment * 3 + i, label + ' is reachable without a tray jump');
        const gx = box.x + (box.vertical ? box.cardW / 2 : box.cardW + box.spacing / 2);
        const gy = box.y + (box.vertical ? box.cardH + box.spacing / 2 : box.cardH / 2);
        point((gx - cx) / radius, (gy - cy) / radius);
        ok(trayCardAt(box, gx, gy) < 0 && model.tray === segment && !model.onCard,
          label + ' preserves its tray but ignores releases in the gutter');
      }
    }
  }
}

export function runWeaponWheelViewContracts(ok) {
  dragCases(ok);
  const env = installFakeDom({ width: 390, height: 844 });
  const wheel = new WeaponWheelController();
  const picks = [];
  let cancels = 0, allow = true;
  try {
    wheel.setup({ onPick: i => { picks.push(i); wheel.close(i); }, onCancel: () => { cancels++; } });
    const root = wheel.dom.root;
    const open = (source = 'touch') => wheel.open(roster, { source, pointerInteractive: true, canMovePointer: () => allow });
    const send = (type, [clientX, clientY], pointerId = 1, pointerType = 'touch', button = 0) => {
      root.dispatchEvent({ type, clientX, clientY, pointerId, pointerType, button });
    };
    open();
    const { cx, cy, radius } = wheel.dom.frame;
    const down = [cx, cy + radius * .74], left = [cx - radius * .74, cy];
    send('pointerdown', down);
    send('pointerdown', left, 2);
    send('pointermove', left, 2);
    send('pointerup', left, 2);
    wheel.setState({ step: 1 });
    wheel.setState({ source: 'gamepad', dx: -1, dy: 0 });
    ok(wheel.highlightedSlot() === 12 && picks.length === 0, 'only the first pointer owns its drag');
    send('pointerup', down);
    ok(wheel.isOpen() && wheel.dom.hubHint.textContent === 'TAP A CARD', 'first tap holds a group open');
    const card = cardCenter(wheel.dom.trayFrame, 1);
    send('pointerdown', card);
    ok(wheel.highlightedSlot() === 13 && wheel.dom.hubHint.textContent === 'LIFT TO EQUIP',
      'touching a card previews the release action');
    send('pointercancel', card);
    send('pointerup', card);
    ok(!wheel.isOpen() && cancels === 1 && picks.length === 0, 'cancelled gestures never confirm on a late up');
    open();
    ok(wheel.layout()[4].chosen === 'item12', 'cancelled previews do not change the default');
    send('pointerdown', down);
    send('pointermove', card);
    send('pointerup', card);
    open();
    ok(picks.join() === '13' && wheel.layout()[4].chosen === 'item13', 'successful choices persist by stable entry id');
    send('pointerdown', down);
    const box = wheel.dom.trayFrame;
    send('pointerup', [box.x + box.cardW + box.spacing / 2, box.y + box.cardH / 2]);
    ok(!wheel.isOpen() && cancels === 2 && picks.length === 1, 'release in a gap cancels without a stale pick');

    open('key');
    send('pointermove', left, 1, 'mouse');
    allow = false;
    send('pointermove', down, 1, 'mouse');
    ok(wheel.highlightedSlot() === 18, 'release freezes DOM movement before the session frame');
    allow = true;
    send('pointerdown', down, 1, 'mouse', 2);
    ok(!wheel.isOpen() && cancels === 3, 'unlocked right click cancels');
    open();
    send('pointerdown', down);
    const refreshed = roster.map(item => ({ ...item, ammo: '3 / 2' }));
    wheel.setEntries(refreshed);
    ok(wheel.dom.hubAmmo.node.textContent === '3 / 2' && wheel.highlightedSlot() === 13,
      'an ammo-only refresh keeps the touched choice');
    wheel.setEntries(refreshed.slice(1));
    send('pointerup', down);
    ok(!wheel.isOpen() && picks.length === 1, 'changing the roster under a captured pointer aborts its release');
    open('key');
    wheel.highlightSlot(13);
    wheel.setEntries(refreshed.slice(1));
    ok(wheel.highlightedSlot() === 12 && wheel.dom.hubIcon.dataset.weaponId === 'item13',
      'reordering between gestures preserves the selected id');
    wheel.setEntries([]);
    ok(!wheel.isOpen() && wheel.highlightedSlot() === -1, 'empty roster dismisses the overlay');
    open();
    send('pointerdown', down);
    env.window.innerWidth = 844;
    env.window.innerHeight = 390;
    env.window.dispatchEvent({ type: 'resize' });
    send('pointerup', down);
    ok(!wheel.isOpen() && picks.length === 1, 'turning the phone cannot release onto a relocated card');

    const singletons = roster.slice(0, 4);
    wheel.open(singletons, { source: 'gamepad' });
    wheel.setState({ source: 'gamepad', dx: -1, dy: 0 });
    wheel.setState({ source: 'gamepad', dx: 0, dy: 0 });
    ok(wheel.highlightedSlot() === 3 && wheel.isOpen(), 'gamepad axes select absolutely and neutral holds the selection');
    wheel.setState({ source: 'locked-mouse', dx: .8, dy: 0 });
    ok(wheel.highlightedSlot() === 1 && wheel.isOpen(), 'locked mouse motion starts at the hub after a stick preview');
    wheel.open(singletons, { source: 'key' });
    wheel.setState({ source: 'locked-mouse', dx: -1.2, dy: 0 });
    wheel.setState({ source: 'locked-mouse', dx: 1.2, dy: -1.5 });
    ok(wheel.isOpen() && picks.length === 1, 'crossing sideways outside the wheel does not count as a flick');
    wheel.setState({ source: 'locked-mouse', dx: 0, dy: 1.5 });
    wheel.setState({ source: 'locked-mouse', dx: -1.5, dy: 0 });
    ok(!wheel.isOpen() && picks.join() === '13,3', 'returning to center arms one outward singleton selection');
    wheel.dispose();
    ok(env.window.listenerCount('resize') === 0 && !env.document.getElementById('weapon-wheel') &&
      [...root.listeners.values()].every(listeners => listeners.size === 0), 'teardown releases resize and every pointer handler');
  } finally {
    wheel.dispose();
    env.restore();
  }
}
