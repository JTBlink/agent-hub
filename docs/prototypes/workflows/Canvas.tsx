import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import {
  Bot,
  Clock3,
  MousePointer2,
  Plug,
  Terminal,
  Blocks,
  GitFork,
  Split,
  Merge,
  UserCheck,
  PackageCheck,
  Plus,
  Minus,
  Scan,
  Workflow,
  CheckCircle2,
} from "lucide-react";
import {
  layers,
  kinds,
  type Flow,
  type Step,
  type Edge,
  type Kind,
} from "./model.ts";

const icons = {
  schedule: Clock3,
  manual: MousePointer2,
  agent: Bot,
  script: Terminal,
  mcp: Plug,
  skill: Blocks,
  condition: GitFork,
  parallel: Split,
  join: Merge,
  approval: UserCheck,
  output: PackageCheck,
};
export function KindIcon({ kind }: { kind: Kind }) {
  const Icon = icons[kind];
  return (
    <span className={"kind " + kind}>
      <Icon size={18} />
    </span>
  );
}
const W = 244,
  H = 68;
function layout(flow: Flow) {
  const rows = layers(flow);
  const max = Math.max(1, ...rows.map((row) => row.length));
  return rows.flatMap((row, i) =>
    row.map((n, j) => ({
      ...n,
      x: n.x ?? 28 + (j + (max - row.length) / 2) * (W + 76),
      y: n.y ?? 18 + i * (H + 36),
    })),
  );
}
export type Link = { from: string; path?: Edge["path"] };
type Props = {
  flow: Flow;
  selected: string;
  link?: Link;
  visited?: string[];
  pending?: string;
  onSelect: (id: string) => void;
  onLink: (v?: Link) => void;
  onMove: (flow: Flow) => void;
  onAdd: () => void;
};
export function Canvas({
  flow,
  selected,
  onSelect,
  link,
  onLink,
  onMove,
  onAdd,
  visited,
  pending,
}: Props) {
  const viewport = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState([800, 660]);
  const [scale, setScale] = useState<number>();
  const [drag, setDrag] = useState<{ id: string; x: number; y: number }>();
  const nodes = layout(flow).map((n) =>
    drag?.id === n.id ? { ...n, ...drag } : n,
  );
  const width = Math.max(320, ...nodes.map((n) => n.x + W + 28)),
    height = Math.max(200, ...nodes.map((n) => n.y + H + 18));
  const zoom =
    scale ?? Math.max(0.62, Math.min(1.12, size[0] / width, size[1] / height));
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) =>
      setSize([entry.contentRect.width, entry.contentRect.height]),
    );
    observer.observe(viewport.current!);
    return () => observer.disconnect();
  }, []);
  function move(
    e: PointerEvent<HTMLButtonElement>,
    node: Step & { x: number; y: number },
  ) {
    if (e.button || link || visited) return;
    const button = e.currentTarget;
    const ratio = button.getBoundingClientRect().width / W;
    const start = [e.clientX, e.clientY];
    let pos: typeof drag;
    button.setPointerCapture(e.pointerId);
    button.onpointermove = (ev) => {
      const dx = ev.clientX - start[0],
        dy = ev.clientY - start[1];
      if (!pos && Math.hypot(dx, dy) < 5) return;
      setScale(zoom);
      pos = {
        id: node.id,
        x: Math.max(16, node.x + dx / ratio),
        y: Math.max(12, node.y + dy / ratio),
      };
      setDrag(pos);
    };
    button.onlostpointercapture = (ev) => {
      button.onpointermove = null;
      button.onlostpointercapture = null;
      setDrag(undefined);
      if (pos && ev.type !== "pointercancel")
        onMove({
          ...flow,
          nodes: flow.nodes.map((n) =>
            n.id === node.id ? { ...n, ...pos } : n,
          ),
        });
    };
  }
  function arrange() {
    setScale(undefined);
    if (flow.nodes.some((n) => n.x !== undefined))
      onMove({
        ...flow,
        nodes: flow.nodes.map((n) => ({ ...n, x: undefined, y: undefined })),
      });
  }
  function wire(edge: Edge) {
    const a = nodes.find((n) => n.id === edge.from)!,
      b = nodes.find((n) => n.id === edge.to)!;
    const x =
        a.x +
        W / 2 +
        (edge.path === "yes" ? -W / 4 : edge.path === "no" ? W / 4 : 0),
      y = a.y + H;
    const end = b.x + W / 2,
      mid = (b.y + y) / 2;
    const active = visited
      ? visited.includes(a.id) && visited.includes(b.id)
      : [a.id, b.id].includes(selected);
    const color = active ? (visited ? "success" : "accent") : "text-faint";
    return (
      <g key={a.id + "-" + b.id}>
        <path
          d={`M${x} ${y} C${x} ${mid + 5},${end} ${mid - 5},${end} ${b.y - 1}`}
          stroke={`var(--color-${color})`}
          fill="none"
          strokeWidth={active ? 2 : 1.45}
          markerEnd={`url(#arrow-${color})`}
        />
        {edge.path && (
          <g transform={`translate(${(x + end) / 2},${mid})`}>
            <rect
              width="25"
              height="19"
              x="-12.5"
              y="-9.5"
              rx="6"
              fill="var(--color-bg)"
            />
            <text
              textAnchor="middle"
              y="4"
              fontSize="12"
              fill={
                edge.path === "yes"
                  ? "var(--color-success)"
                  : "var(--color-warning)"
              }
            >
              {edge.path === "yes" ? "是" : "否"}
            </text>
          </g>
        )}
      </g>
    );
  }
  return (
    <div className="canvas">
      <div className="tools">
        <div className="line">
          {!visited && (
            <button className="app-button-secondary" onClick={onAdd}>
              <Plus size={15} />
              添加节点
            </button>
          )}
          <button
            className="app-button-ghost"
            disabled={!!visited}
            onClick={arrange}
          >
            <Workflow size={15} />
            自动布局
          </button>
        </div>
        <div className="zoom line">
          <button
            title="缩小"
            onClick={() => setScale(Math.max(0.3, zoom - 0.1))}
          >
            <Minus size={14} />
          </button>
          <button title="适应画布" onClick={() => setScale(undefined)}>
            {Math.round(zoom * 100)}% <Scan size={13} />
          </button>
          <button
            title="放大"
            onClick={() => setScale(Math.min(2, zoom + 0.1))}
          >
            <Plus size={14} />
          </button>
        </div>
      </div>
      <div className="viewport" ref={viewport}>
        <div className="graph" style={{ width, height, zoom }}>
          <svg width={width} height={height} className="wires">
            <defs>
              {["accent", "text-faint", "success"].map((c) => (
                <marker
                  key={c}
                  id={"arrow-" + c}
                  markerWidth="6"
                  markerHeight="6"
                  refX="6"
                  refY="3"
                  orient="auto"
                >
                  <path d="M0 0L6 3L0 6Z" fill={`var(--color-${c})`} />
                </marker>
              ))}
            </defs>
            {flow.edges.map(wire)}
          </svg>
          {nodes.map((n) => {
            const active = visited?.includes(n.id);
            const ports: Edge["path"][] =
              n.kind === "output"
                ? []
                : n.kind === "condition"
                  ? ["yes", "no"]
                  : [undefined];
            const sub =
              n.kind === "schedule" || n.kind === "skill" || n.kind === "mcp"
                ? n.value
                : n.agent || kinds[n.kind][0];
            return (
              <div
                className="vertex"
                key={n.id}
                style={{ left: n.x, top: n.y, width: W, height: H }}
              >
                <button
                  className={
                    "node " +
                    (active ? "visited " : "") +
                    (pending === n.id ? "pending" : "")
                  }
                  data-step={n.id}
                  aria-pressed={selected === n.id}
                  onClick={() => onSelect(n.id)}
                  onPointerDown={(e) => move(e, n)}
                  title={n.name + " · " + n.value}
                >
                  <KindIcon kind={n.kind} />
                  <span className="grow">
                    <b>{n.name}</b>
                    <small>{sub}</small>
                  </span>
                  {active ? (
                    <CheckCircle2 size={16} />
                  ) : (
                    <small>{n.id.slice(1).padStart(2, "0")}</small>
                  )}
                </button>
                {!visited &&
                  ports.map((path, i) => {
                    const label =
                      path === "yes" ? "是" : path === "no" ? "否" : "";
                    return (
                      <button
                        key={i}
                        className="port"
                        style={{
                          left: path ? (i === 0 ? "25%" : "75%") : "50%",
                        }}
                        aria-label={n.name + " " + label + "连接后续节点"}
                        title={label + " 连接后续节点"}
                        onClick={() => onLink({ from: n.id, path })}
                      >
                        <Plus size={11} />
                      </button>
                    );
                  })}
              </div>
            );
          })}
        </div>
      </div>
      <div className="canvas-foot line">
        {link ? (
          <>
            <span>选择后续节点完成连线</span>
            <button className="app-button-secondary" onClick={() => onLink()}>
              取消连线
            </button>
          </>
        ) : (
          <>
            <span>
              {nodes.length} 个节点 · {flow.edges.length} 条连线
            </span>
            <span>
              {visited
                ? "模拟运行 · 只读"
                : "拖动排版 · 选中节点查看做法 · 点 ＋ 连线"}
            </span>
          </>
        )}
      </div>
    </div>
  );
}
