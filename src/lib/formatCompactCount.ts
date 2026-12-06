const countScales = [
  [1_000_000_000, "B"],
  [1_000_000, "M"],
  [1_000, "K"],
] as const;

export function formatCompactCount(value: number, integers: Intl.NumberFormat) {
  if (Math.abs(value) >= 10_000) {
    for (const [scale, suffix] of countScales) {
      const rounded = Number((value / scale).toPrecision(3));
      if (Math.abs(rounded) >= 1) return `${rounded}${suffix}`;
    }
  }
  return integers.format(value);
}
