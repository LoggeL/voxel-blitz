import * as T from '../vendor/three.module.js';
import { initPhysics, Yard } from './simulation.js';
import { buildYard, STATIONS } from './shipyard.js';
import { YardView } from './view.js';
import { YardAudio } from './sound.js';
import { harbour } from './harbour.js';
import { Hammer, SWING, CONTACT } from './hammer.js';

const byId = id => document.getElementById(id);
const canvas = document.querySelector('canvas'),
  hint = byId('hint');
const capture = new URLSearchParams(location.search).has('capture');
const touch = matchMedia('(pointer:coarse)').matches || navigator.maxTouchPoints > 0;
const names = ['Concrete', 'Glass', 'Timber', 'Canopy', 'Signal tower', 'Glass bridge'];
const step = 1 / 60;

async function start() {
  document.body.classList.toggle('touch', touch);
  document.body.classList.toggle('capture', capture);
  if (location.protocol === 'file:') byId('back').remove();
  await initPhysics();
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: capture });
  renderer.toneMapping = T.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.autoClear = false;
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(67, 1, 0.045, 400);
  const sky = harbour(scene, touch),
    sound = new YardAudio();
  const view = new YardView(scene, sound),
    hammer = new Hammer();
  const keys = new Set();
  const forward = new T.Vector3(),
    move = new T.Vector2(),
    stick = new T.Vector2();
  let yard,
    buildings,
    station = 0,
    yaw = 0,
    pitch = 0,
    time = 0,
    slowed = false;
  let attack = false,
    swinging = false,
    swingTime = 0,
    jump = false,
    steps = 0,
    bob = 0;
  let locked = false,
    mouse = false,
    drag = false,
    hiddenAt = Infinity,
    last = 0,
    owed = 0;
  const resize = () => {
    camera.aspect = innerWidth / innerHeight;
    camera.fov = camera.aspect < 0.82 ? 80 : 67;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(devicePixelRatio, touch ? 1.3 : 1.55));
    renderer.setSize(innerWidth, innerHeight, false);
  };
  resize();
  addEventListener('resize', resize);

  function choose(n) {
    station = n;
    const [x, y, z, az, el] = STATIONS[n];
    yard.teleport(x, y, z);
    yaw = az;
    pitch = el;
    swingTime = 0;
    swinging = attack = jump = false;
    bob = 0;
    hint.hidden = false;
    hint.innerHTML =
      '<strong>WEST QUAY</strong> <b>' +
      (n + 1) +
      ' / ' +
      names[n].toUpperCase() +
      '</b> ' +
      (touch
        ? '<span>Drag left to move · Drag right to look</span>'
        : '<span>Click to swing · WASD move · Space jump · 1 to 6 sites · R rebuild · Q slow motion · M sound · Esc menu</span>');
    hiddenAt = touch ? time + 3.6 : Infinity;
  }

  function reset() {
    yard?.dispose();
    yard = new Yard(view);
    buildings = buildYard(yard);
    choose(station);
  }
  reset();

  function swing() {
    if (swinging) return;
    swingTime = 0;
    swinging = true;
    sound.play('swing');
  }

  function tick() {
    time += step;
    const speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 6.6 : 4.15;
    move.set(Number(keys.has('KeyD')) - Number(keys.has('KeyA')), Number(keys.has('KeyW')) - Number(keys.has('KeyS')));
    move.add(stick).clampLength(0, 1).multiplyScalar(speed);
    yard.walk(move.x * Math.cos(yaw) - move.y * Math.sin(yaw), -move.x * Math.sin(yaw) - move.y * Math.cos(yaw), jump);
    jump = false;
    steps += move.length() * step * 2.35;
    bob += (Math.abs(Math.sin(steps)) * 0.033 * Math.min(move.length(), 1) - bob) * 0.22;
    forward.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    if (attack) swing();
    if (swinging) {
      const was = swingTime;
      swingTime += step;
      if (was < CONTACT * SWING && swingTime >= CONTACT * SWING) yard.hit(yard.eye, forward);
      if (swingTime >= SWING) swinging = false;
    }
    yard.step();
    sky(step);
    view.shake *= 0.84;
    if (time > hiddenAt) hint.hidden = true;
    view.particles.update(step, camera);
  }

  function render(override) {
    const kick = view.shake;
    camera.position.copy(yard.eye);
    camera.position.y += bob + kick * Math.sin(time * 132);
    camera.rotation.set(
      pitch + kick * Math.sin(time * 81),
      yaw + kick * 0.66 * Math.cos(102 * time),
      kick * 0.6 * Math.sin(time * 53),
      'YXZ'
    );
    if (override) {
      camera.position.fromArray(override.eye);
      camera.lookAt(...override.at);
    }
    if (!capture) byId('aim').classList.toggle('hot', !!yard.aim(yard.eye, camera.getWorldDirection(forward))?.part);
    view.contacts(yard.debris);
    renderer.clear();
    renderer.render(scene, camera);
    if (!override?.hideTool) {
      hammer.update(swinging ? swingTime / SWING : 0, camera.aspect, time, bob * 0.56);
      renderer.clearDepth();
      renderer.render(hammer.scene, hammer.camera);
    }
  }

  function loop(now) {
    if (!document.hidden) {
      owed += Math.min(0.1, (now - last) / 1000) * (slowed ? 0.25 : 1);
      while (owed >= step) {
        tick();
        owed -= step;
      }
      render();
    }
    last = now;
    requestAnimationFrame(loop);
  }
  function slow() {
    slowed = !slowed;
    byId('slow').hidden = !slowed;
    byId('time').textContent = slowed ? 'NORMAL' : 'SLOW MO';
  }
  function toggleAudio() {
    sound.toggle().catch(() => {
      sound.enabled = false;
      byId('mute').textContent = 'NO AUDIO';
    });
    byId('mute').textContent = sound.enabled ? 'SOUND ON' : 'SOUND OFF';
  }
  const aim = (dx, dy, k) => {
    yaw -= dx * k;
    pitch = Math.max(-1.54, Math.min(1.54, pitch - dy * k));
  };
  const cancel = () => {
    keys.clear();
    stick.set(0, 0);
    mouse = attack = jump = drag = false;
    document.querySelector('#stick i').style.transform = '';
  };
  addEventListener('blur', cancel);
  document.addEventListener('pointerlockchange', () => {
    locked = document.pointerLockElement === canvas;
    document.body.classList.toggle('playing', locked);
    if (!locked) cancel();
  });
  document.addEventListener('pointerlockerror', () => {
    drag = true;
  });
  document.addEventListener('mousemove', e => {
    if (locked || (mouse && drag)) aim(e.movementX, e.movementY, 0.0024);
  });
  canvas.addEventListener('mousedown', e => {
    if (e.button !== 0) return;
    mouse = true;
    if (!touch && !locked) {
      drag = true;
      canvas.requestPointerLock?.()?.catch(() => {
        drag = true;
      });
    }
    attack = true;
    swing();
  });
  addEventListener('mouseup', () => {
    mouse = attack = false;
  });
  addEventListener('keydown', e => {
    if (e.metaKey || e.altKey || e.ctrlKey) return;
    if (e.code === 'Space') e.preventDefault();
    if (e.repeat) return;
    keys.add(e.code);
    if (e.code === 'Space') jump = true;
    if (e.code === 'KeyR') reset();
    if (e.code === 'KeyQ') slow();
    if (e.code === 'KeyM') toggleAudio();
    if (/^Digit[1-6]$/.test(e.code)) choose(Number(e.code.slice(-1)) - 1);
    if (e.code === 'Escape' && !document.pointerLockElement) cancel();
  });
  addEventListener('keyup', e => keys.delete(e.code));
  byId('next').onclick = () => choose((station + 1) % STATIONS.length);
  byId('reset').onclick = reset;
  byId('time').onclick = slow;
  byId('mute').onclick = toggleAudio;
  byId('jump').onpointerdown = () => {
    jump = true;
  };
  byId('swing').onpointerdown = e => {
    e.currentTarget.setPointerCapture(e.pointerId);
    attack = true;
    swing();
  };
  byId('swing').onlostpointercapture = () => {
    attack = false;
  };
  const fingers = new Map();
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse') return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, walk: e.clientX < innerWidth * 0.45 });
  });
  canvas.addEventListener('pointermove', e => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    const dx = e.clientX - f.x,
      dy = e.clientY - f.y;
    if (f.walk) {
      stick.set(dx / 48, -dy / 48).clampLength(0, 1);
      document.querySelector('#stick i').style.transform = 'translate(' + stick.x * 29 + 'px,' + -stick.y * 29 + 'px)';
    } else {
      aim(dx, dy, 2.5 / innerHeight);
      f.x = e.clientX;
      f.y = e.clientY;
    }
  });
  canvas.addEventListener('lostpointercapture', e => {
    if (fingers.get(e.pointerId)?.walk) {
      stick.set(0, 0);
      document.querySelector('#stick i').style.transform = '';
    }
    fingers.delete(e.pointerId);
  });
  render();
  if (capture) {
    // Drive the same simulation by fixed ticks to render repeatable reviews.
    window.rangeCapture = {
      choose,
      reset,
      swing,
      aim,
      keys,
      frame(ticks = 1, override) {
        for (let i = 0; i < ticks; i++) tick();
        render(override);
        return {
          time,
          falls: yard.falls,
          breaks: yard.breaks,
          cascades: yard.cascades,
          pieces: yard.debris.size,
          eye: yard.eye.toArray(),
          tower: buildings.tower.mesh?.position.toArray(),
        };
      },
    };
  } else requestAnimationFrame(loop);
}

start().catch(error => {
  console.error(error);
  document.body.classList.remove('capture', 'playing');
  hint.textContent = 'West Quay could not start. Enable WebGL 2 and reload.';
  hint.hidden = false;
});
