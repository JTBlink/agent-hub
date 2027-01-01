import { useRef, useState } from "react";
import {
  ArrowUpRight,
  ChevronRight,
  Upload,
  Plus,
  Search,
  Workflow,
  Bot,
} from "lucide-react";
import { type Flow } from "./model.ts";
import { prompts } from "./language";
import { examples } from "./templates.ts";
export function Library({
  all,
  index,
  home,
  load,
  switchTo,
  openNew,
}: {
  all: { flow: Flow }[];
  index: number;
  home: () => void;
  load: (file?: File) => Promise<void>;
  switchTo: (i: number) => void;
  openNew: () => void;
}) {
  const [query, search] = useState("");
  const input = useRef<HTMLInputElement>(null);
  return (
    <nav className="library">
      <div className="line">
        <h1 className="grow">工作流</h1>
        <button
          title="导入工作流 JSON"
          className="app-button-ghost"
          onClick={() => input.current?.click()}
        >
          <Upload size={16} />
        </button>
      </div>
      <input
        ref={input}
        type="file"
        accept=".json"
        hidden
        onChange={(e) => {
          search("");
          void load(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <button
        className="app-button-secondary new"
        onClick={() => {
          search("");
          openNew();
        }}
      >
        <Plus size={16} />
        新建工作流
      </button>
      <div className="search line">
        <Search size={14} />
        <input
          placeholder="搜索工作流"
          aria-label="搜索工作流"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      <h4>
        <a className="line" href="#agents">
          Bot <ArrowUpRight size={13} />
        </a>
      </h4>
      <button
        className="entry home-entry"
        aria-current={index === -1 ? "page" : undefined}
        onClick={home}
      >
        <Bot size={18} />
        <b className="grow">LoopAgent</b>
        <small>总览</small>
      </button>
      {["我的工作流", "LoopAgent 的流程"].map((section, i) => {
        const items = all
          .map((item, key) => ({ ...item, key }))
          .filter(
            (row) =>
              (i === 1
                ? row.key < examples.length
                : row.key >= examples.length) &&
              row.flow.name.toLowerCase().includes(query.toLowerCase()),
          );
        return items.length ? (
          <div key={i}>
            <h4>{section}</h4>
            {items.map((row) => (
              <button
                key={row.key}
                className="entry"
                aria-current={row.key === index ? "page" : undefined}
                onClick={() => switchTo(row.key)}
              >
                <Workflow size={16} />
                <span className="grow">
                  <b>{row.flow.name}</b>
                </span>
              </button>
            ))}
          </div>
        ) : null;
      })}
      {!all.some((row) =>
        row.flow.name.toLowerCase().includes(query.toLowerCase()),
      ) && <small>没有匹配的工作流</small>}
    </nav>
  );
}

export function NewFlow({
  send,
  add,
}: {
  send: (prompt: string) => void;
  add: () => void;
}) {
  return (
    <div className="welcome">
      <Workflow size={38} />
      <h1>描述你的工作流</h1>
      <p>选择一句示例开始，或在右侧会话里写下步骤。</p>
      {prompts.map((p) => (
        <button key={p} onClick={() => send(p)}>
          {p}
          <ChevronRight size={16} />
        </button>
      ))}
      <button onClick={add}>
        <Plus size={15} />
        手动添加节点
      </button>
    </div>
  );
}
