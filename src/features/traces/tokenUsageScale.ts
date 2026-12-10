const tickMultipliers = [1, 2, 2.5, 5, 10];

export function tokenUsageScale(peak: number) {
  if (peak === 0) return { maximum: 1, ticks: [0] };

  const roughStep = peak / 2;
  const magnitude = 10 ** Math.floor(Math.log10(roughStep));
  const multiplier =
    tickMultipliers.find((candidate) => candidate * magnitude >= roughStep) ??
    10;
  const step = Math.max(1, Math.ceil(multiplier * magnitude));
  return { maximum: 2 * step, ticks: [0, step, 2 * step] };
}
