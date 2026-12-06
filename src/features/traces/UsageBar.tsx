import { cn } from "../../utils";

export function UsageBar({
  fraction,
  color = "bg-accent",
  track = "bg-background",
}: {
  fraction: number;
  color?: string;
  track?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn("block h-2.5 overflow-hidden rounded-full", track)}
    >
      <span
        className={cn("block h-full rounded-full", color)}
        style={{ width: `${fraction * 100}%` }}
      />
    </span>
  );
}
