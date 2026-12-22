/**
 * First-match coaching: a checklist that ticks off as the player does each thing; the screen shows the step that is due. Detection
 * lives in tracker.js, wording in steps.js, DOM in view.js, persistence in store.js. `O` or the close
 * button hides it; dismissal and ticks are remembered, and it retires after the first finished match.
 * Hooks and ctx: see the MODULES note in ../index.js.
 */
import { hintDevice, isTypingTarget } from '../../keybindings.js';
import { STEPS } from './steps.js';
import { browserStorage, loadProgress, saveProgress } from './store.js';
import { TutorialTracker } from './tracker.js';
import { TutorialView } from './view.js';

const TOGGLE_CODE = 'KeyO';
/** How long the finished checklist stays on screen before it retires. */
const COMPLETE_MS = 7000;
/** In an assault a step is shown this long when it comes up; then it waits for the quiet between the waves. */
const FIGHT_MS = 9000;
const clock = () => performance.now();

export function create(ctx) {
  const doc = globalThis.document;
  if (!doc?.createElement) return {};
  const storage = browserStorage();
  const progress = loadProgress(storage);
  const save = () => saveProgress(storage, progress);
  let view = null, link = null, completeAt = null;
  // Asked for with the key after it had retired: stays until hidden again.
  let recalled = false;
  let step = '', stepAt = 0;
  const wanted = () => !progress.dismissed && (!progress.retired || recalled);

  const tracker = new TutorialTracker({
    done: progress.done,
    selfId: () => ctx.selfId,
    unitAt: id => ctx.units?.get(id) ?? null,
    onDone(id) {
      progress.done = [...tracker.done];
      save();
      view?.ticked(id, clock());
      if (tracker.done.size === STEPS.length) completeAt = clock() + COMPLETE_MS;
    },
  });
  // The match was left between the last tick and the retirement: the timer starts again.
  if (!progress.retired && tracker.done.size === STEPS.length) completeAt = clock() + COMPLETE_MS;

  function ensureView() {
    if (view) return view;
    link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = '/styles/invasion-tutorial.css';
    doc.head.append(link);
    view = new TutorialView(doc, doc.getElementById('hud') ?? doc.body, { onDismiss: dismiss });
    return view;
  }

  function dismiss() {
    progress.dismissed = true;
    recalled = false;
    save();
    const device = hintDevice();
    if (device === 'keyboard') ensureView().showToast('Tips hidden. Press O to bring them back.', clock());
  }

  function recall() {
    progress.dismissed = false;
    recalled = true;
    completeAt = null;
    save();
    ensureView().hideToast();
  }

  // The other modules send through ctx.act; watching it tells the own actions apart from a teammate's.
  const act = ctx.act;
  const observedAct = action => {
    const sent = act?.call(ctx, action) ?? false;
    if (sent) {
      try { tracker.noteAction(action, clock()); } catch { /* coaching never blocks an action */ }
    }
    return sent;
  };
  if (act) ctx.act = observedAct;

  const offKey = ctx.onKey?.(event => {
    if (event.code !== TOGGLE_CODE || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (!ctx.state || tracker.ended || ctx.input?.uiCaptured || isTypingTarget(event.target)) return;
    if (wanted()) dismiss();
    else recall();
  });

  const model = { visible: false, done: tracker.done, current: null, device: 'keyboard', alert: null };
  const self = { x: 0, z: 0, alive: false };
  const posts = () => ctx.mapMeta?.invasion?.lines?.map(line => line.post) ?? null;

  return {
    onState(state) {
      tracker.onState(state, clock());
      if (tracker.ended && tracker.playedWave && !progress.retired) {
        progress.retired = true;
        recalled = false;
        save();
      }
    },
    onEvent(entry) { tracker.onFx(entry, clock()); },
    onGameEvent(event) { tracker.onGameEvent(event, clock()); },
    update(_dt, frame) {
      const now = frame.now;
      const body = frame.self ?? ctx.player;
      let present = null;
      if (body && Number.isFinite(body.x) && Number.isFinite(body.z)) {
        self.x = body.x;
        self.z = body.z;
        self.alive = ctx.player ? ctx.player.alive !== false : body.state === 'alive';
        present = self;
      }
      tracker.update(now, { buildMode: !!ctx.input?.isBuildMode?.(), self: present, posts: posts() });
      if (completeAt !== null && now >= completeAt) {
        completeAt = null;
        if (!recalled) { progress.retired = true; save(); }
      }
      const app = ctx.app;
      const visible = wanted() && !!frame.state && !tracker.ended
        && !app?.killcam?.active && !app?.conquestHud?.deploy?.open;
      if (!view && !visible) return;
      model.visible = visible;
      model.current = tracker.current();
      model.device = hintDevice();
      model.alert = null;
      if (model.current === 'fallback' && tracker.lostLine != null) {
        const next = frame.state?.lines?.find(line => line.n === tracker.front);
        if (next?.name) model.alert = `Line ${tracker.lostLine} is lost. Regroup at ${next.name}.`;
      }
      if (step !== `${model.current}|${model.alert}`) { step = `${model.current}|${model.alert}`; stepAt = now; }
      if (frame.state?.phase === 'assault' && now - stepAt > FIGHT_MS && !recalled && !view?.expanded) model.visible = false;
      ensureView().render(now, model);
    },
    dispose() {
      if (act && ctx.act === observedAct) ctx.act = act;
      offKey?.();
      view?.dispose();
      link?.remove();
      view = link = null;
    },
  };
}
