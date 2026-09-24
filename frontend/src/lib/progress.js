// Progress for waits whose length we can only estimate (IRSA searches). The bar moves quickly at
// first, then slows as it nears the end, and never claims to be finished before the answer is in.

// Share of the bar to fill after `elapsedS` seconds of a wait expected to take `expectedS`.
// Reaches ~86% at the expected time and creeps towards (never past) 95% after that.
export function progressFraction(elapsedS, expectedS) {
  if (!(expectedS > 0) || !(elapsedS > 0)) return 0;
  return Math.min(0.95, 1 - Math.exp((-2 * elapsedS) / expectedS));
}

// "normal" while within the usual time, "slow" once it runs 50% over, "very-slow" at 4x.
export function progressStage(elapsedS, expectedS) {
  if (elapsedS > expectedS * 4) return "very-slow";
  if (elapsedS > expectedS * 1.5) return "slow";
  return "normal";
}

export function formatSeconds(s) {
  const whole = Math.floor(s);
  if (whole < 60) return `${whole} s`;
  return `${Math.floor(whole / 60)} min ${String(whole % 60).padStart(2, "0")} s`;
}
