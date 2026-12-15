// Shared by the training yard and normal terrain impacts. Reserve the first
// particles for the contact itself, then spend any remaining allowance on
// larger dust and flecks. The caller owns the per-frame particle budget.
export function fractureBurst(field, material, pos, dir, size, budget, tint) {
  let left = Math.floor(budget);
  if (!field || left < 1) return 0;
  const emit = (kind, n, options) => {
    const count = Math.min(left, n);
    if (!count) return;
    field.emit(kind, pos, { count, dir, ground: 0, ...options });
    left -= count;
  };
  const hard = size >= 0.7;
  const weight = Math.max(1, Math.round(size * size * 2));
  if (material === 'metal' || material === 'glass') {
    if (!hard) return 0;
    const glass = material === 'glass';
    emit('spark', weight * 2, {
      spread: 1.28,
      scale: glass ? 0.57 : 0.83,
      speed: glass ? 0.31 : 0.64,
      life: glass ? 0.67 : 0.86,
      jitter: 0.21 * size,
      color: glass ? [1.9, 3.8, 5.1] : undefined,
    });
    if (glass)
      emit('debris', weight * 2, {
        spread: 1.68,
        color: [0.72, 0.88, 1],
        scale: 0.37,
        speed: 0.55,
        life: 0.67,
        jitter: 0.23,
      });
    else emit('smoke', weight, { spread: 1.5, color: [0.26, 0.24, 0.21], alpha: 0.36, scale: 0.43, life: 0.21 });
  } else {
    const wood = material === 'wood';
    const color = tint || (wood ? [0.61, 0.36, 0.15] : [0.55, 0.48, 0.42]);
    emit('smoke', weight, {
      color,
      spread: 1.27,
      speed: 1.46,
      scale: (wood ? 0.57 : 0.81) * size,
      life: 0.2 + 0.15 * size,
      alpha: 0.79,
      near: budget <= 7,
      jitter: 0.18 * size,
      ground: -1e5,
      velocity: [dir[0] * 0.63, dir[1] * 0.6 - 0.41, dir[2] * 0.63],
    });
    if (hard) {
      emit('dust', weight * 2, {
        color,
        spread: 1.65,
        speed: 1.42,
        scale: size * 0.88,
        alpha: 0.86,
        life: 0.67,
        jitter: 0.33 * size,
      });
      emit('debris', weight * 3, {
        color: color.map(v => v * 0.59),
        spread: 1.84,
        speed: 0.74,
        scale: wood ? 0.37 : 0.36,
        life: 0.8,
        jitter: 0.28,
      });
    }
  }
  return Math.floor(budget) - left;
}
