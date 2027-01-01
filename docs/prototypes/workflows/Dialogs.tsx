import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { X, Trash2, ArrowRight, Download } from "lucide-react";
import { ThemedSelect } from "../../../src/components/ThemedSelect";
import { KindIcon } from "./Canvas";
import {
  kinds,
  isStart,
  remove,
  exportDefinition,
  validate,
  skillText,
  type Flow,
  type Step,
  type Kind,
  type Edge,
} from "./model.ts";
export function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const previous = document.activeElement;
    const pop = ref.current;
    pop?.showModal();
    return () => {
      pop?.close();
      if (previous instanceof HTMLElement)
        previous.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog ref={ref} onCancel={close} aria-label={title} className="pop">
      <div className="line pane-head">
        <h2 className="grow">{title}</h2>
        <button className="app-button-ghost" onClick={close} aria-label="关闭">
          <X size={17} />
        </button>
      </div>
      <div className="pop-body">{children}</div>
    </dialog>
  );
}
export function Palette({
  flow,
  selected,
  add,
}: {
  flow: Flow;
  selected?: Step;
  add: (kind: Kind, path?: Edge["path"]) => void;
}) {
  const [path, setPath] = useState<"yes" | "no">("yes");
  const attached = selected && selected.kind !== "output";
  return (
    <>
      <p>
        {attached
          ? "插入「" + selected.name + "」之后，原有后续节点自动顺延。"
          : "添加到画布后，点上游节点的 ＋ 连接。"}
      </p>
      {selected?.kind === "condition" && (
        <div className="line">
          {(["yes", "no"] as const).map((p) => (
            <button
              key={p}
              className={
                p === path ? "app-button-primary" : "app-button-secondary"
              }
              onClick={() => setPath(p)}
            >
              {p === "yes" ? "是" : "否"}分支
            </button>
          ))}
        </div>
      )}
      <div className="palette">
        {(Object.keys(kinds) as Kind[])
          .filter(
            (k) =>
              !flow.nodes.some(isStart) || !["schedule", "manual"].includes(k),
          )
          .map((k) => (
            <button
              key={k}
              onClick={() =>
                add(k, selected?.kind === "condition" ? path : undefined)
              }
            >
              <KindIcon kind={k} />
              <span>
                {kinds[k][0]}
                <small>{kinds[k][1]}</small>
              </span>
            </button>
          ))}
      </div>
    </>
  );
}
export function Settings({
  flow,
  node,
  save,
}: {
  flow: Flow;
  node: Step;
  save: (flow: Flow, msg: string) => void;
}) {
  const [n, set] = useState(node),
    [edges, links] = useState(flow.edges);
  const related = edges.filter((e) => e.from === node.id || e.to === node.id);
  const name = (id: string) => flow.nodes.find((x) => x.id === id)?.name;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save(
          {
            ...flow,
            nodes: flow.nodes.map((x) => (x.id === n.id ? n : x)),
            edges,
          },
          "更新了「" + n.name + "」",
        );
      }}
    >
      <label>
        节点名称
        <input
          required
          className="app-input"
          value={n.name}
          onChange={(e) => set({ ...n, name: e.target.value })}
        />
      </label>
      {n.kind === "agent" && (
        <div className="line">
          <div className="grow">
            执行工具
            <ThemedSelect
              aria-label="执行工具"
              className="app-input w-full"
              value={n.agent || "Codex"}
              onChange={(e) => set({ ...n, agent: e.target.value })}
            >
              <option>Codex</option>
              <option>Claude Code</option>
            </ThemedSelect>
          </div>
          <label>
            最多重试（次）
            <input
              type="number"
              min="0"
              max="10"
              className="app-input"
              value={n.retries ?? 0}
              onChange={(e) => set({ ...n, retries: Number(e.target.value) })}
            />
          </label>
        </div>
      )}
      <label>
        {kinds[n.kind][1]}
        <textarea
          required
          value={n.value}
          onChange={(e) => set({ ...n, value: e.target.value })}
        />
      </label>
      <label>
        完成条件与输出
        <input
          className="app-input"
          placeholder="传递给后续节点"
          value={n.result ?? ""}
          onChange={(e) => set({ ...n, result: e.target.value })}
        />
      </label>
      <label>
        异常处理
        <input
          className="app-input"
          placeholder="暂停并保留现场"
          value={n.failure ?? ""}
          onChange={(e) => set({ ...n, failure: e.target.value })}
        />
      </label>
      {related.map((e) => (
        <div key={e.from + ":" + e.to} className="line">
          <span>{name(e.from)}</span>
          <ArrowRight size={14} />
          <span className="grow">{name(e.to)}</span>
          <button
            type="button"
            className="app-button-ghost"
            onClick={() => links(edges.filter((x) => x !== e))}
          >
            断开
          </button>
        </div>
      ))}
      <div className="line">
        <button
          className="app-button-ghost"
          type="button"
          onClick={() => save(remove(flow, n.id), "移除了「" + n.name + "」")}
        >
          <Trash2 size={14} />
          删除节点
        </button>
        <span className="grow" />
        <button
          className="app-button-primary"
          disabled={!n.name.trim() || !n.value.trim()}
        >
          应用修改
        </button>
      </div>
    </form>
  );
}
function download(name: string, text: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([text], { type: "text/plain;charset=utf-8" }),
  );
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export function Export({ flow }: { flow: Flow }) {
  const error = validate(flow);
  return (
    <>
      <p>
        {error ||
          "工作流 JSON 可重新导入画布。Skill 草稿用于说明执行步骤，不包含会话和模拟记录。"}
      </p>
      <div className="line">
        <button
          className="app-button-primary"
          disabled={!!error}
          onClick={() =>
            download(
              "workflow.json",
              JSON.stringify(exportDefinition(flow), null, 2),
            )
          }
        >
          <Download size={14} />
          工作流 JSON
        </button>
        <button
          className="app-button-secondary"
          disabled={!!error}
          onClick={() => download("SKILL.md", skillText(flow))}
        >
          导出 Skill 草稿
        </button>
      </div>
      <small>仅在本地生成定义和模拟结果，不会安装 Skill 或启用日程。</small>
    </>
  );
}

export function RenameFlow({
  flow,
  save,
}: {
  flow: Flow;
  save: (flow: Flow, message: string) => void;
}) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const name = String(new FormData(e.currentTarget).get("name")).trim();
        if (name) save({ ...flow, name }, "已修改工作流名称。");
      }}
    >
      <input
        className="app-input"
        name="name"
        aria-label="工作流名称"
        defaultValue={flow.name}
        required
      />
      <button className="app-button-primary">确定</button>
    </form>
  );
}
