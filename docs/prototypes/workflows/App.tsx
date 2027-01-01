import { WorkspaceRail, type Page } from "./WorkspaceRail";
import { AgentWorkspace } from "./AgentWorkspace";
import { sampleTickets } from "./agentData";
import { Library } from "./Library";
import { useState, useEffect } from "react";
import {
  Bot,
  Moon,
  Sun,
  Download,
  PanelLeft,
  MessageSquareText,
  Undo2,
  Redo2,
  Play,
  Plus,
  Workflow,
  FileCode2,
  Check,
  Type,
  ChevronRight,
} from "lucide-react";
import { applyTextSize } from "../../../src/lib/textScale";
import "../../../src/index.css";
import "./style.css";
import { TaskGroups } from "./TaskGroups";
import { Overview } from "./Overview";
import { examples } from "./templates.ts";
import {
  type Flow,
  type Kind,
  type Edge,
  step,
  kinds,
  isStart,
  nextId,
  connect,
  insert,
  validate,
  parseDefinition,
  simulate,
} from "./model.ts";
import { prompts, createFromText, editText } from "./language.ts";
import { Canvas, type Link } from "./Canvas";
import { Assistant, RunPanel, type Run, type Message } from "./Assistant";
import { Dialog, Settings, Palette, Export } from "./Dialogs";
type Draft = {
  flow: Flow;
  selected: string;
  past: Flow[];
  future: Flow[];
  messages: Message[];
  run?: Run;
};
function draft(flow: Flow): Draft {
  return {
    flow,
    selected:
      flow.nodes.find((n) => n.kind === "agent")?.id ?? flow.nodes[0]?.id ?? "",
    past: [],
    future: [],
    messages: [],
  };
}
export function App() {
  const [all, setAll] = useState(() => examples.map(draft));
  const [section, navigate] = useState(location.hash);
  const [tickets, setTickets] = useState(sampleTickets);
  const tasksPage = section === "#automation";
  const groupsPage = section === "#groups";
  const agentsPage = section === "#agents" || groupsPage;
  const workflowPage = !tasksPage && !agentsPage;
  const [agentsLeft, showAgents] = useState(window.innerWidth >= 880);
  const [chatOpen, showChat] = useState(!groupsPage);
  useEffect(() => {
    const sync = () => navigate(location.hash);
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  function page(target: Page) {
    navigate("#" + target);
    location.hash = target;
  }
  const [view, setView] = useState(0);
  const [home, setHome] = useState(true);
  const [index, pick] = useState(0);

  const [dialog, show] = useState("");
  const [link, setLink] = useState<Link>();
  const [dark, theme] = useState(true);
  const [large, scale] = useState(false);
  const [left, toggleLeft] = useState(window.innerWidth > 1030);
  const [right, toggleRight] = useState(true);
  const [notice, notify] = useState("");

  const current = all[index];
  const { flow, selected, past, future, run, messages } = current;
  const node = flow.nodes.find((n) => n.id === selected);
  const error = validate(flow);
  const route = run ? simulate(flow, run.decisions) : undefined;
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => notify(""), 3600);
    return () => clearTimeout(timer);
  }, [notice]);
  function update(partial: Partial<Draft>) {
    setAll((rows) =>
      rows.map((row, i) => (i === index ? { ...row, ...partial } : row)),
    );
  }
  function overview() {
    setHome(true);
    setLink(undefined);
    if (window.innerWidth <= 1030) toggleLeft(false);
  }
  function openStep(i: number, id?: string) {
    switchTo(i);
    toggleRight(true);
    if (id)
      setAll((rows) =>
        rows.map((r, k) =>
          k === i && r.flow.nodes.some((n) => n.id === id)
            ? { ...r, selected: id, run: undefined }
            : r,
        ),
      );
  }
  function switchTo(i: number) {
    setHome(false);
    pick(i);
    setLink(undefined);
    show("");
    if (window.innerWidth <= 1030) toggleLeft(false);
  }
  function create(flow: Flow) {
    const list = [...all, draft(flow)];
    setAll(list);

    switchTo(list.length - 1);
    toggleRight(true);
  }
  function change(next: Flow, msg = "", select = selected, user?: string) {
    if (next.nodes.length > 100) {
      notify("最多支持 100 个节点");
      show("");
      return;
    }
    const log = msg ? [...messages, { user, text: msg }] : messages;
    update({
      flow: next,
      past: [...past, flow].slice(-40),
      future: [],
      selected:
        next.nodes.find((n) => n.id === select)?.id ?? next.nodes[0]?.id ?? "",
      messages: log,
      run: undefined,
    });
    show("");
    setLink(undefined);
  }
  function history(back: boolean) {
    const next = (back ? past : future).at(-1);
    if (!next) return;
    update({
      flow: next,
      past: back ? past.slice(0, -1) : [...past, flow],
      future: back ? [...future, flow] : future.slice(0, -1),
      selected:
        next.nodes.find((n) => n.id === selected)?.id ??
        next.nodes[0]?.id ??
        "",
      messages: [
        ...messages,
        { text: back ? "已撤销上次修改。" : "已恢复修改。" },
      ],
    });
    setLink(undefined);
  }
  function send(text: string) {
    try {
      if (!flow.nodes.length) {
        const next = createFromText(text);
        const reason = validate(next);
        if (reason) throw Error(reason);
        change(
          next,
          "已生成 " + next.nodes.length + " 个节点。选择节点查看每一步的做法。",
          next.nodes[0].id,
          text,
        );
      } else {
        const edited = editText(flow, text, selected);
        change(edited.flow, edited.changes.join("。") + "。", selected, text);
      }
    } catch (e) {
      update({
        messages: [
          ...messages,
          {
            error: true,
            user: text,
            text: (e as Error).message + " 草稿未改动。",
          },
        ],
      });
    }
  }
  function select(id: string) {
    if (link && !run) {
      try {
        change(connect(flow, link.from, id, link.path), "已连接两个步骤。", id);
      } catch (e) {
        notify((e as Error).message);
        setLink(undefined);
      }
    } else update({ selected: id });
  }
  function add(kind: Kind, path?: Edge["path"]) {
    const n = step(nextId(flow), kind, kinds[kind][0], kinds[kind][2]);
    try {
      const next =
        node && node.kind !== "output" && !isStart(n)
          ? insert(flow, node.id, n, path)
          : { ...flow, nodes: [...flow.nodes, n] };
      change(next, "已添加「" + n.name + "」。", n.id);
    } catch (e) {
      notify((e as Error).message);
      show("");
    }
  }
  function begin() {
    if (error) {
      notify(error);
      return;
    }
    setLink(undefined);
    toggleRight(true);
    update({
      run: { decisions: {}, count: 1 },
      selected: flow.nodes.find(isStart)!.id,
    });
  }
  async function load(file?: File) {
    if (!file) return;
    try {
      if (file.size > 1024 * 1024) throw Error("请选择 1 MB 以内的 JSON");
      create(parseDefinition(await file.text()));
    } catch (e) {
      notify("导入失败 · " + (e as Error).message);
    }
  }
  const openNew = () => create({ name: "未命名工作流", nodes: [], edges: [] });
  return (
    <div
      className="shell"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !dialog) setLink(undefined);
      }}
    >
      <header className="line chrome">
        <span className="traffic">● ● ●</span>AgentHub
        {!tasksPage && (
          <button
            className="app-button-ghost"
            title={agentsPage ? "切换 Agent 列表" : "切换工作流列表"}
            onClick={() =>
              agentsPage ? showAgents(!agentsLeft) : toggleLeft(!left)
            }
          >
            <PanelLeft size={16} />
          </button>
        )}
        <button
          className="app-button-ghost ag-mobile"
          title="Agent 主页"
          onClick={() => page("agents")}
        >
          <Bot size={16} />
        </button>
        <span className="crumb">
          <button
            className="module-switch"
            onClick={() => page(workflowPage ? "automation" : "workflows")}
          >
            {workflowPage ? "自动化任务" : "工作流"}
            <ChevronRight size={13} />
          </button>
          <span className="truncate">
            {agentsPage
              ? groupsPage
                ? "消息"
                : "Agent"
              : tasksPage
                ? "自动化任务"
                : home
                  ? "AIWorker"
                  : flow.name}
          </span>
        </span>
        <button
          className="app-button-ghost"
          title="切换字号"
          onClick={() => {
            applyTextSize(large ? "default" : "large");
            scale(!large);
          }}
        >
          <Type size={16} />
        </button>
        <button
          className="app-button-ghost"
          title="切换主题"
          onClick={() => {
            document.documentElement.classList.toggle("dark");
            theme(!dark);
          }}
        >
          {dark ? <Sun size={16} /> : <Moon size={16} />}
        </button>
        {(agentsPage || (workflowPage && !home)) && (
          <button
            className="app-button-ghost"
            title={
              groupsPage
                ? "切换群成员"
                : agentsPage
                  ? chatOpen
                    ? "查看 Agent 主页"
                    : "打开聊天"
                  : "切换右侧会话"
            }
            onClick={() =>
              agentsPage ? showChat(!chatOpen) : toggleRight(!right)
            }
          >
            <MessageSquareText size={16} />
          </button>
        )}
      </header>
      <div className="workbench">
        <WorkspaceRail
          active={
            tasksPage
              ? "automation"
              : groupsPage
                ? "groups"
                : agentsPage
                  ? "agents"
                  : "workflows"
          }
          go={(target) => {
            if (
              (target === "agents" && agentsPage && !groupsPage) ||
              (target === "groups" && groupsPage)
            )
              showAgents(!agentsLeft);
            else if (target === "workflows" && workflowPage) toggleLeft(!left);
            else page(target);
          }}
        />
        <div className="agent-host" hidden={!agentsPage}>
          <AgentWorkspace
            grouped={groupsPage}
            groupPage={(active) => page(active ? "groups" : "agents")}
            createFlow={(f) => {
              create(f);
              page("workflows");
              return all.length;
            }}
            tickets={tickets}
            updateTickets={setTickets}
            flows={all.slice(0, examples.length).map((d) => d.flow)}
            left={agentsLeft}
            chat={chatOpen}
            showAgents={showAgents}
            showChat={showChat}
            openFlow={(i, id) => {
              openStep(i, id);
              page("workflows");
            }}
            board={(target) => {
              setView(target);
              overview();
              page("workflows");
            }}
            automation={() => page("automation")}
          />
        </div>
        <div className="task-host" hidden={!tasksPage}>
          <TaskGroups
            flows={all.map((d) => d.flow)}
            open={(i) => {
              openStep(i);
              page("workflows");
            }}
          />
        </div>
        {left && workflowPage && (
          <Library
            all={all}
            index={home ? -1 : index}
            home={overview}
            load={load}
            switchTo={switchTo}
            openNew={openNew}
          />
        )}
        <div className="overview-host" hidden={!home || !workflowPage}>
          <Overview
            view={view}
            setView={setView}
            tickets={tickets}
            flows={all.slice(0, examples.length).map((d) => d.flow)}
            open={openStep}
          />
        </div>
        {workflowPage && !home && (
          <main>
            <div className="line topbar">
              <button
                className="app-button-ghost"
                onClick={overview}
                title="返回 AIWorker 总览"
                aria-label="返回 AIWorker 总览"
              >
                <ChevronRight
                  size={17}
                  style={{ transform: "rotate(180deg)" }}
                />
              </button>
              <div className="grow">
                <button
                  className="title"
                  onClick={() => show("name")}
                  disabled={!!run}
                  title="修改工作流名称"
                >
                  {flow.name}
                </button>
                <small>
                  {run
                    ? "模拟运行中"
                    : past.length
                      ? "已修改 · 内存草稿"
                      : index < examples.length
                        ? "示例工作流"
                        : "本地草稿"}
                </small>
              </div>
              <button
                className="app-button-ghost"
                disabled={!past.length || !!run}
                title="撤销"
                onClick={() => history(true)}
              >
                <Undo2 size={16} />
              </button>
              <button
                className="app-button-ghost"
                disabled={!future.length || !!run}
                title="重做"
                onClick={() => history(false)}
              >
                <Redo2 size={16} />
              </button>
              <button
                className="app-button-secondary"
                onClick={() => show("export")}
              >
                <Download size={15} />
                导出
              </button>
              <button
                className="app-button-primary"
                onClick={() => (run ? update({ run: undefined }) : begin())}
              >
                {!run && <Play size={14} />}
                {run ? "结束模拟" : "模拟运行"}
              </button>
            </div>
            {flow.nodes.length ? (
              <Canvas
                key={index}
                flow={flow}
                selected={selected}
                link={link}
                onLink={setLink}
                onMove={change}
                onSelect={select}
                onAdd={() => show("add")}
                visited={
                  run
                    ? route?.batches
                        .slice(0, run.count)
                        .flat()
                        .map((n) => n.id)
                    : undefined
                }
                pending={
                  run && run.count === route?.batches.length
                    ? route.pending?.id
                    : undefined
                }
              />
            ) : (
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
                <button onClick={() => show("add")}>
                  <Plus size={15} />
                  手动添加节点
                </button>
              </div>
            )}
          </main>
        )}
        {workflowPage &&
          !home &&
          right &&
          (run ? (
            <RunPanel
              run={run}
              flow={flow}
              close={() => update({ run: undefined })}
              update={(run) => update({ run })}
              onSelect={select}
            />
          ) : (
            <Assistant
              key={index}
              flow={flow}
              step={node}
              messages={messages}
              send={send}
              onEdit={() => show("edit")}
              onSelect={select}
              undo={past.length ? () => history(true) : undefined}
            />
          ))}
      </div>
      <footer className="line workbench-statusbar">
        <FileCode2 size={14} />
        <span className="grow">
          {agentsPage
            ? "Agent · 演示工作区"
            : tasksPage
              ? "分组仅用于整理任务，计划独立运行"
              : home
                ? "AIWorker · 5 条独立工作流"
                : error || (
                    <>
                      <Check size={14} /> 结构校验通过
                    </>
                  )}
        </span>
        <span>独立原型 · 刷新清空 · 不执行真实任务</span>
      </footer>
      {notice && (
        <div className="toast" role="status">
          {notice}
        </div>
      )}
      {dialog && (
        <Dialog
          title={
            (
              {
                name: "工作流名称",
                edit: "编辑节点",
                add: "添加节点",
                export: "导出",
              } as Record<string, string>
            )[dialog]
          }
          close={() => show("")}
        >
          {dialog === "add" ? (
            <Palette flow={flow} selected={node} add={add} />
          ) : dialog === "edit" && node ? (
            <Settings flow={flow} node={node} save={change} />
          ) : dialog === "export" ? (
            <Export flow={flow} />
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const name = String(
                  new FormData(e.currentTarget).get("name"),
                ).trim();
                if (name) change({ ...flow, name }, "已修改工作流名称。");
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
          )}
        </Dialog>
      )}
    </div>
  );
}
