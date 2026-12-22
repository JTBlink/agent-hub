import type { MetricKey } from "./timeline";

const track = "var(--color-chart-track)";
const sweep = 210;
const arc = "M 4.72 33.44 A 21 21 0 1 1 45.28 33.44";

function CpuDial({ value }: { value: number }) {
  const angle = (value / 100 - 0.5) * sweep;
  return (
    <>
      <g strokeWidth={5} strokeLinecap="round">
        <path d={arc} stroke={track} />
        {value > 0 && (
          <path
            d={arc}
            pathLength={100}
            stroke="currentColor"
            strokeDasharray={`${value} 100`}
          />
        )}
      </g>
      <g stroke="currentColor" opacity={0.62} strokeWidth={1.5}>
        {[-2, -1, 0, 1, 2].map((step) => (
          <path
            key={step}
            d="M25 11v3"
            transform={`rotate(${(step * sweep) / 4} 25 28)`}
          />
        ))}
      </g>
      <g fill="currentColor" transform={`rotate(${angle} 25 28)`}>
        <path d="M23 28 L25 12 L27 28 Z" />
        <circle cx={25} cy={28} r={3.25} />
      </g>
    </>
  );
}

// Two rows of five cells. A partial cell keeps small changes visible.
function MemoryBlocks({ value }: { value: number }) {
  const cells = value / 10;
  const full = Math.floor(cells);
  const remainder = cells - full;
  return (
    <>
      <path
        stroke={track}
        strokeWidth={13}
        strokeDasharray="8 2"
        d="M1 12h48 M1 28h48"
      />
      {Array.from({ length: Math.ceil(cells) }, (_, i) => (
        <rect
          key={i}
          x={1 + (i % 5) * 10}
          y={i < 5 ? 5.5 : 21.5}
          width={8 * (i < full ? 1 : remainder)}
          height={13}
          fill="currentColor"
        />
      ))}
    </>
  );
}

function DiskRing({ value }: { value: number }) {
  return (
    <g transform="rotate(-90 25 20)" strokeWidth={7}>
      <circle cx={25} cy={20} r={16} stroke={track} />
      <circle
        cx={25}
        cy={20}
        r={16}
        pathLength={100}
        stroke="currentColor"
        strokeDasharray={`${value} 100`}
      />
      <circle
        cx={25}
        cy={20}
        r={5}
        stroke="currentColor"
        strokeWidth={1.5}
        opacity={0.6}
      />
    </g>
  );
}

const charts = {
  cpu_percent: CpuDial,
  memory_percent: MemoryBlocks,
  disk_percent: DiskRing,
};

export function ResourceChart({
  metric,
  value,
}: {
  metric: MetricKey;
  value: number;
}) {
  const Chart = charts[metric];
  return (
    <svg
      className="fleet-chart"
      viewBox="0 0 50 40"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <Chart value={value} />
    </svg>
  );
}
