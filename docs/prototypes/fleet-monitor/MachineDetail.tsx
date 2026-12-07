import { useState } from "react";
import {
  Activity,
  ArrowUpRight,
  Layers,
  Search,
  Server,
  X,
} from "lucide-react";
import {
  metrics,
  ranges,
  type Machine,
  type Metric,
  type Range,
} from "./fixtures";
import { percent } from "./format";
import { Status, Trend } from "./readings";

function ProcessList({ items }: { items: NonNullable<Machine["processes"]> }) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"cpu" | "memoryMiB">("cpu");
  const [selected, setSelected] = useState<number | null>(null);
  const term = query.trim().toLowerCase();
  const visible = items
    .filter((item) => `${item.name} ${item.pid}`.toLowerCase().includes(term))
    .sort((a, b) => b[sort] - a[sort]);
  const workspace = visible.find((item) => item.pid === selected)?.workspace;
  return (
    <section className="processes" aria-label="资源占用进程">
      <div className="section-heading">
        <h3>资源占用进程</h3>
        <label className="search">
          <Search size={14} />
          <input
            aria-label="搜索进程或 PID"
            type="search"
            placeholder="进程名或 PID"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
      </div>
      <table>
        <thead>
          <tr>
            <th scope="col">进程 / PID</th>
            {(["cpu", "memoryMiB"] as const).map((key) => (
              <th
                key={key}
                scope="col"
                aria-sort={sort === key ? "descending" : "none"}
              >
                <button
                  className="sort-heading"
                  type="button"
                  onClick={() => setSort(key)}
                >
                  {key === "cpu" ? "CPU" : "内存"} {sort === key ? "↓" : ""}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {visible.map((item) => (
            <tr key={item.pid}>
              <td>
                {item.workspace ? (
                  <button
                    type="button"
                    className="process-link"
                    aria-expanded={selected === item.pid}
                    aria-controls="workspace-context"
                    aria-label={`查看 ${item.name} 的工作区`}
                    onClick={() =>
                      setSelected(selected === item.pid ? null : item.pid)
                    }
                  >
                    {item.name} <small>{item.pid}</small>
                    <ArrowUpRight size={12} />
                  </button>
                ) : (
                  <>
                    {item.name} <small>{item.pid}</small>
                  </>
                )}
              </td>
              <td>{percent(item.cpu)}</td>
              <td>
                {item.memoryMiB >= 1024
                  ? `${(item.memoryMiB / 1024).toFixed(1)} GiB`
                  : `${item.memoryMiB} MiB`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!visible.length && (
        <p className="empty" role="status">
          没有匹配的进程。
        </p>
      )}
      <div id="workspace-context" hidden={!workspace}>
        {workspace && (
          <div className="workspace-context">
            <Layers size={16} />
            <div>
              <strong>{workspace.name}</strong>
              <p>Herdr 工作区 · {workspace.pane}</p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

export function MachineDetail({
  machine,
  openApplications,
  close,
}: {
  machine: Machine;
  openApplications?: () => void;
  close: () => void;
}) {
  const [metric, setMetric] = useState<Metric>(machine.alert?.metric ?? "CPU");
  const [range, setRange] = useState<Range>("30 分钟");
  const { used } = machine;
  return (
    <aside
      id="machine-detail"
      className="details panel"
      aria-label={`${machine.name} 机器详情`}
      tabIndex={-1}
    >
      <header className="detail-heading">
        <div className="machine-icon">
          <Server size={20} />
        </div>
        <div className="identity">
          <h2>{machine.name}</h2>
          <p>
            {machine.platform} / {machine.source}
          </p>
        </div>
        <button
          className="icon-button"
          type="button"
          aria-label="关闭机器详情"
          onClick={close}
        >
          <X size={18} />
        </button>
      </header>
      <div className="detail-meta">
        <div className="state-pair">
          <Status state={machine.connection} />
          <span>{machine.sampling}</span>
        </div>
        {machine.sampledAt && (
          <time dateTime={machine.sampledAt}>采样于 {machine.sampledAt}</time>
        )}
      </div>
      {openApplications && (
        <button
          type="button"
          className="app-button-secondary mb-3"
          onClick={openApplications}
        >
          查看应用管理
        </button>
      )}
      {machine.alert && (
        <p className="notice">
          <Activity size={16} />
          {machine.alert.detail}
          <time>{machine.alert.since} 起</time>
        </p>
      )}
      {machine.sampling === "历史读数" && (
        <p className="notice neutral">机器已离线，以下为最后一次采样。</p>
      )}
      {machine.sampling === "采样超时" && (
        <p className="notice neutral">
          连接在线，指标采样超时。以下为上次有效读数。
        </p>
      )}
      {used ? (
        <>
          <div className="metric-cards" role="group" aria-label="趋势指标">
            {metrics.map((item, index) => {
              const capacity = item === "内存" ? machine.memory : machine.disk;
              return (
                <button
                  key={item}
                  type="button"
                  aria-pressed={metric === item}
                  onClick={() => setMetric(item)}
                >
                  <span>{item}</span>
                  <strong>{percent(used[index])}</strong>
                  {index > 0 && capacity && (
                    <small>
                      {Math.round((capacity * used[index]) / 100)} / {capacity}{" "}
                      GiB
                    </small>
                  )}
                </button>
              );
            })}
          </div>
          <section className="trend" aria-label="资源趋势">
            <header className="section-heading">
              <h3>资源趋势</h3>
              <div role="group" aria-label="趋势时间范围" className="segments">
                {ranges.map((item) => (
                  <button
                    type="button"
                    key={item}
                    aria-pressed={range === item}
                    onClick={() => setRange(item)}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </header>
            <Trend
              key={`${metric}/${range}`}
              machine={machine}
              range={range}
              metric={metric}
            />
          </section>
        </>
      ) : (
        <p className="empty">
          机器已连接，等待首份采样。读数会在采样完成后出现。
        </p>
      )}
      {machine.processes && <ProcessList items={machine.processes} />}
    </aside>
  );
}
