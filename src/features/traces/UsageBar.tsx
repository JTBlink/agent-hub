export function UsageBar({
  fraction,
  color = "var(--color-chart-activity)",
  track = "var(--color-chart-track)",
}: {
  fraction: number;
  color?: string;
  track?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className="block h-2.5 overflow-hidden rounded-full"
      style={{ backgroundColor: track }}
    >
      <span
        className="block h-full rounded-full"
        style={{ width: `${fraction * 100}%`, backgroundColor: color }}
      />
    </span>
  );
}
