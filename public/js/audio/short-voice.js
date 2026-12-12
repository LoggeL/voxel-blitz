// Preserve the value *inside* the current ramp before replacing its end point.
// Reading gain.value after cancelScheduledValues can jump back to the start.
export function rampLevel(param, now, value, seconds) {
  if (typeof param.cancelAndHoldAtTime === 'function') param.cancelAndHoldAtTime(now);
  else {
    const held = param.value;
    param.cancelScheduledValues?.(now);
    param.setValueAtTime(held, now);
  }
  param.linearRampToValueAtTime(value, now + seconds);
}

/** Finite, local speech or cosmetic cue. Playback and release use the audio clock. */
export function shortVoice(ctx, destination, buffer, {
  at, level, attack, release, duration = buffer.duration, onEnd,
}) {
  const source = ctx.createBufferSource();
  const gain = ctx.createGain();
  const until = at + duration;
  const rise = Math.min(attack, duration / 4);
  source.buffer = buffer;
  gain.gain.setValueAtTime(0, at);
  gain.gain.linearRampToValueAtTime(level, at + rise);
  gain.gain.setValueAtTime(level, Math.max(at + rise, until - release));
  gain.gain.linearRampToValueAtTime(0, until);
  source.connect(gain).connect(destination);

  let closed = false;
  const finish = () => {
    if (closed) return;
    closed = true;
    source.disconnect();
    gain.disconnect();
    onEnd();
  };
  source.onended = () => { source.onended = null; finish(); };
  source.start(at, 0, duration);
  return {
    source, gain, until,
    // Return the first safe onset for a replacement. A pending cue can be
    // cancelled immediately, even several times in one server snapshot.
    stop(fade = 0.012) {
      const now = ctx.currentTime;
      if (ctx.state === 'running' && now > at && now < until && fade > 0) {
        const length = Math.min(fade, until - now);
        rampLevel(gain.gain, now, 0, length);
        source.stop(now + length);
        return now + length;
      }
      try { source.stop(); } catch {}
      finish();
      return now;
    },
  };
}
