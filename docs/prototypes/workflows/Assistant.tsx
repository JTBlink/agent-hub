import { useEffect, useRef, useState } from "react";
import {
  ArrowUp,
  MessageSquareText,
  Pencil,
  Undo2,
  ChevronRight,
  Check,
  Play,
  Square,
  AlertCircle,
} from "lucide-react";
import {
  describe,
  simulate,
  type Flow,
  type Step,
  type Decisions,
  kinds,
} from "./model.ts";
import { KindIcon } from "./Canvas";
import { prompts } from "./language.ts";
export type Message = { error?: boolean; user?: string; text: string };
type Props = {
  flow: Flow;
  step?: Step;
  messages: Message[];
  onEdit: () => void;
  send: (s: string) => void;
  undo?: () => void;
  onSelect: (id: string) => void;
};
function Guide({
  flow,
  step,
  onEdit,
  onSelect,
}: Pick<Props, "flow" | "onEdit" | "onSelect"> & { step: Step }) {
  const details = describe(flow, step);
  return (
    <div className="guide">
      <div className="line">
        <KindIcon kind={step.kind} />
        <div className="grow">
          <small>
            {details.executor} · {step.id}
          </small>
          <h3>{step.name}</h3>
        </div>
        <button
          className="app-button-ghost"
          onClick={onEdit}
          aria-label="编辑节点"
        >
          <Pencil size={14} /> 编辑
        </button>
      </div>
      <dl>
        {[
          ["输入", details.input],
          ["做法", details.action],
          ["结果", details.result],
          ["异常", details.failure],
        ].map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="line wrap">
        {flow.edges
          .filter((e) => e.from === step.id)
          .map((e) => (
            <button key={e.to} className="jump" onClick={() => onSelect(e.to)}>
              {e.path ? (e.path === "yes" ? "是 · " : "否 · ") : ""}
              {flow.nodes.find((n) => n.id === e.to)?.name}
              <ChevronRight size={12} />
            </button>
          ))}
      </div>
    </div>
  );
}
export function Assistant({
  flow,
  step,
  messages,
  onEdit,
  send,
  undo,
  onSelect,
}: Props) {
  const [text, setText] = useState("");
  const log = useRef<HTMLDivElement>(null),
    input = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [messages]);
  useEffect(() => {
    if (log.current) log.current.scrollTop = 0;
  }, [step?.id]);
  const initial = flow.nodes.length === 0;
  const suggestions = initial
    ? prompts.slice(0, 2)
    : step?.kind === "output"
      ? ["这一步前加人工审批", "这一步改名为归档结果"]
      : step?.kind === "agent"
        ? ["这一步后加人工审批", "这一步改成用 Claude Code 执行"]
        : step?.kind === "condition"
          ? ["这一步改为所有验证都通过", "这一步前加人工审批"]
          : step?.kind === "schedule"
            ? ["改为每 30 分钟", "这一步后加人工审批"]
            : ["这一步后加人工审批", "这一步改成用 Codex 执行"];
  const submit = () => {
    if (!text.trim()) return;
    send(text.trim());
    setText("");
    input.current?.focus();
  };
  return (
    <aside className="assistant">
      <div className="line pane-head">
        <MessageSquareText size={17} />
        <h2 className="grow">编排助手</h2>
        <small>本地演示</small>
      </div>
      <div className="thread" ref={log}>
        {step && (
          <Guide flow={flow} step={step} onEdit={onEdit} onSelect={onSelect} />
        )}
        {initial && (
          <p>
            说说什么时候开始、需要做什么、最终交付什么。用逗号分隔步骤，我会生成可编辑的流程图。
          </p>
        )}
        {messages.map((msg, i) => (
          <div className="message" key={i}>
            {msg.user && <p className="user">{msg.user}</p>}
            <p>{msg.text}</p>
            {undo && !msg.error && msg.user && i === messages.length - 1 && (
              <button className="jump" onClick={undo}>
                <Undo2 size={13} />
                撤销修改
              </button>
            )}
          </div>
        ))}
      </div>
      <div className="compose">
        <div className="suggestions">
          {suggestions.map((s) => (
            <button
              key={s}
              onClick={() => {
                setText(s);
                input.current?.focus();
              }}
            >
              {s}
            </button>
          ))}
        </div>
        <div className="input-box">
          <textarea
            aria-label="工作流指令"
            ref={input}
            placeholder={
              initial ? "描述你想创建的工作流…" : "告诉我怎么修改工作流…"
            }
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                submit();
              }
            }}
          />
          <div className="line">
            <small className="grow">
              {initial
                ? "新建工作流"
                : step
                  ? "当前 · " + step.name
                  : "当前工作流"}
            </small>
            <button
              className="app-button-primary"
              title="发送指令"
              disabled={!text.trim()}
              onClick={submit}
            >
              <ArrowUp size={17} />
            </button>
          </div>
        </div>
        <small>直接修改草稿，可撤销。不会触发真实任务。</small>
      </div>
    </aside>
  );
}
export type Run = { decisions: Decisions; count: number };
export function RunPanel({
  flow,
  run,
  update,
  close,
  onSelect,
}: {
  flow: Flow;
  run: Run;
  update: (next: Run) => void;
  close: () => void;
  onSelect: (id: string) => void;
}) {
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [run]);
  const result = simulate(flow, run.decisions);
  const end = run.count === result.batches.length;
  const node = end ? result.pending : undefined;
  const advance = (choice?: boolean, skip = false) => {
    const decisions = node
      ? { ...run.decisions, [node.id]: !!choice }
      : run.decisions;
    const batches = simulate(flow, decisions).batches;
    const count = skip
      ? batches.length
      : Math.min(batches.length, run.count + 1);
    update({ decisions, count });
    onSelect(batches[count - 1][0].id);
  };
  return (
    <aside className="assistant">
      <div className="line pane-head">
        <Play size={16} />
        <h2 className="grow">模拟运行</h2>
        <button className="app-button-ghost" onClick={close}>
          <Square size={13} />
          退出
        </button>
      </div>
      <div className="thread" ref={log}>
        {result.batches.slice(0, run.count).map((batch, i) => (
          <section className="batch" key={i}>
            <small>
              第 {i + 1} 步 {batch.length > 1 ? "· 并行" : ""}
            </small>
            {batch.map((n) => (
              <button key={n.id} onClick={() => onSelect(n.id)}>
                <strong>{n.name}</strong>
                <p>{n.value}</p>
                <small>
                  {n.id === node?.id
                    ? "等待输入"
                    : run.decisions[n.id] !== undefined
                      ? run.decisions[n.id]
                        ? "已选择是"
                        : "已选择否"
                      : kinds[n.kind][0] + " · 模拟完成"}
                </small>
              </button>
            ))}
          </section>
        ))}
      </div>
      <div className="compose">
        {node ? (
          <>
            <div className="line">
              <AlertCircle size={16} />
              {node.kind === "approval" ? "是否批准？" : "模拟判断结果"}
            </div>
            <p>{node.value}</p>
            <div className="line">
              <button
                className="app-button-primary"
                onClick={() => advance(true)}
              >
                {node.kind === "approval" ? "批准" : "是"}
              </button>
              <button
                className="app-button-secondary"
                onClick={() => advance(false)}
              >
                {node.kind === "approval" ? "拒绝" : "否"}
              </button>
            </div>
          </>
        ) : end ? (
          <div className="line">
            <Check size={16} />
            {result.stopped ? "已拒绝，后续步骤停止" : "模拟结束"}
          </div>
        ) : (
          <div className="line">
            <button
              className="app-button-primary grow"
              onClick={() => advance()}
            >
              下一步
              <ChevronRight size={15} />
            </button>
            {result.batches.length > run.count + 1 && (
              <button
                className="app-button-secondary"
                onClick={() => advance(undefined, true)}
              >
                {result.pending
                  ? result.pending.kind === "approval"
                    ? "运行到审批"
                    : "运行到判断"
                  : "运行到结束"}
              </button>
            )}
          </div>
        )}
        <small>仅预演路径，不执行命令或写入外部系统。</small>
      </div>
    </aside>
  );
}
