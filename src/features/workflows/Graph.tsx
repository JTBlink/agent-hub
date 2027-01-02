import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { ZoomIn, ZoomOut, Scan } from "lucide-react";
import { type Plan, type Step, executable, nextStep } from "./engine";
import { icons } from "./icons";
export function Graph({
  plan,
  selected,
  problem,
  locationRequest,
  pick,
  scale,
  zoom,
}: {
  plan: Plan;
  selected: string;
  problem?: string;
  locationRequest: number;
  pick: (id: string) => void;
  scale: number;
  zoom: (scale: number) => void;
}) {
  const { t } = useTranslation(undefined, { keyPrefix: "workflows" });
  const active = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    active.current?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [selected, locationRequest]);
  const ranks = new Map<string, number>(),
    rows: Step[][] = [];
  const edges: { a: Step; b: Step; label: string }[] = [];
  for (const s of plan.steps) {
    const rank = ranks.get(s.id) ?? rows.length;
    (rows[rank] ??= []).push(s);
    for (const yes of s.kind === "condition" ? [true, false] : [true]) {
      const to = nextStep(plan, s, yes);
      if (!to || plan.steps.indexOf(to) <= plan.steps.indexOf(s)) continue;
      ranks.set(to.id, Math.max(ranks.get(to.id) ?? 0, rank + 1));
      edges.push({
        a: s,
        b: to,
        label: s.kind === "condition" ? t(yes ? "yes" : "no") : "",
      });
    }
  }
  const width = Math.max(1, ...rows.map((r) => r.length)) * 260;
  const pos = new Map<Step, { x: number; y: number }>();
  rows.forEach((row, i) =>
    row.forEach((s, j) =>
      pos.set(s, {
        x: width / 2 + 260 * (j - (row.length - 1) / 2),
        y: 14 + 115 * i,
      }),
    ),
  );
  return (
    <div className="wf-canvas">
      <div className="wf-zoom">
        <button
          title={t("out")}
          onClick={() => zoom(Math.max(0.55, scale - 0.1))}
        >
          <ZoomOut size={15} />
        </button>
        <button title={t("reset")} onClick={() => zoom(1)}>
          <Scan size={14} />
          {Math.round(scale * 100)}%
        </button>
        <button
          title={t("in")}
          onClick={() => zoom(Math.min(1.6, scale + 0.1))}
        >
          <ZoomIn size={15} />
        </button>
      </div>
      <div
        style={{ width, height: rows.length * 115, zoom: scale }}
        className="wf-graph"
      >
        <svg width={width} height={rows.length * 115} aria-hidden="true">
          {edges.map(({ a, b, label }, i) => {
            const p = pos.get(a)!,
              q = pos.get(b)!;
            const y = p.y + 74;
            const middle = (y + q.y) / 2;
            const x = (p.x + q.x) / 2;
            const color =
              selected === a.id || selected === b.id
                ? "var(--color-accent)"
                : "var(--color-text-muted)";
            return (
              <g key={i}>
                <path
                  d={`M ${p.x} ${y} C ${p.x} ${middle + 8},${q.x} ${middle - 8},${q.x} ${q.y}`}
                  stroke={color}
                  strokeWidth={1.5}
                  fill="none"
                />
                <path d={`M${q.x - 4} ${q.y - 7}l4 6 4 -6`} fill={color} />
                {label && (
                  <text
                    x={x}
                    y={middle + 4}
                    textAnchor="middle"
                    fill={color}
                    fontSize={12}
                    stroke="var(--color-bg)"
                    strokeWidth={5}
                    paintOrder="stroke"
                  >
                    {label}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
        {plan.steps.map((s, i) => {
          const p = pos.get(s)!;
          const Icon = icons[s.kind];
          const target = s.targets[0];
          return (
            <button
              ref={s.id === selected ? active : null}
              key={s.id}
              style={{ left: p.x - 116, top: p.y }}
              className="wf-node"
              data-kind={s.kind}
              data-issue={s.id === problem || undefined}
              aria-pressed={s.id === selected}
              onClick={() => pick(s.id)}
            >
              <Icon size={18} />
              <span className="wf-fill">
                <strong>{s.name || t(s.kind)}</strong>
                <small>
                  {executable(s)
                    ? target
                      ? s.targets.length > 1
                        ? t(s.placement) + " · " + s.targets.length
                        : target.host + " · " + target.name
                      : t("unbound")
                    : t(s.kind)}
                </small>
              </span>
              <small>{i + 1}</small>
            </button>
          );
        })}
      </div>
    </div>
  );
}
