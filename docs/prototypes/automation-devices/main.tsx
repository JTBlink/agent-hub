// Prototype: switch a task's project and execution device directly in the desktop table.
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { useState } from "react";
import {
  TerminalSquare,
  GitBranch,
  ListChecks,
  Clock,
  Layers,
  Pause,
  CalendarCheck,
  RefreshCw,
  PanelLeft,
  Moon,
  Sun,
  Search,
} from "lucide-react";
import { AppProvider } from "../../../src/context/AppContext";
import { Automation } from "../../../src/views/Automation";
import { automationOverviewCache } from "../../../src/lib/automationOverviewCache";
import {
  MachineSearch,
  MachineSidebarList,
} from "../../../src/components/MachineSidebarList";
import { AutomationStatusBadge } from "../../../src/components/AutomationStatusBadge";
import { ThemedSelect } from "../../../src/components/ThemedSelect";
import type { AutomationDraft, AutomationTask } from "../../../src/lib/tauri";
import zh from "../../../src/i18n/zh.json";
import "../../../src/index.css";
import "./demo.css";

const devices = ["工作站", "runner-mac", "runner-linux", "dev-win"].map(
  (name, i) => ({
    name,
    id: ["ab351f", "bf529d", "ce725a", "ea1181"][i],
    generation: 1,
  }),
);
let current = devices[0];
const projects = ["agent-hub", "desktop-app", "service-api"].map(
  (name, index) => ({
    name,
    id: String(index),
    path: "/workspace/" + name,
    workspace_type: "project",
  }),
);
const tasks: AutomationTask[] = [];
function save(draft: AutomationDraft, id: string = crypto.randomUUID()) {
  const old = tasks.findIndex((task) => task.id === id);
  const device = draft.execution_device ?? current;
  const task: AutomationTask = {
    id,
    name: draft.name,
    definition: { ...draft, execution_device: device },
    origin: "agent_hub",
    is_package: true,
    can_edit: true,
    can_run: true,
    is_builtin: false,
    revision: (tasks[old]?.revision ?? 0) + 1,
    project: draft.workdir,
    identifier: id,
    bundle_id: null,
    icon: null,
    source: "launchd",
    schedule: "",
    command: draft.content,
    prompt: null,
    location: "",
    status: draft.enabled ? "active" : "paused",
    last_run: tasks[old]?.last_run ?? null,
    last_result: tasks[old]?.last_result ?? null,
    next_run: null,
  };
  if (old >= 0) tasks[old] = task;
  else tasks.push(task);
  return id;
}
for (const [i, name] of [
  "AgentHub 桌面版每日发布检查",
  "每日仓库审计",
  "清理磁盘缓存",
  "生成发布摘要",
  "依赖更新检查",
].entries()) {
  save({
    name,
    description: [
      "检查新版本与构建结果",
      "审计仓库权限和依赖",
      "保留近期构建产物",
      "整理本周合入记录",
      "检查依赖版本",
    ][i],
    workdir: projects[0].path,
    provider: "system",
    content: "printf 'demo'",
    enabled: i === 1,
    schedule: { kind: "daily", hour: 8 + i, minute: 0, weekdays: false },
    sync_scope: i === 0 ? "backup" : i === 2 ? "local" : "shared",
    execution_device: devices[[0, 0, 0, 1, 2][i]],
  });
}
const members = new Set<string>();
for (const device of devices) {
  const original = tasks[2].definition!;
  const draft: AutomationDraft = {
    ...original,
    workdir: projects[0].path,
    execution_device: device,
    enabled: device !== devices[1],
    schedule: {
      kind: "daily_times",
      weekdays: false,
      times: Array.from({ length: 8 }, (_, i) => ({ hour: i * 3, minute: 0 })),
    },
  };
  members.add(save(draft, device === devices[0] ? tasks[2].id : undefined));
}
mockWindows("main");
mockIPC(
  (cmd, args) => {
    const params = args as { id?: string; draft?: AutomationDraft };
    const task = tasks.find((row) => row.id === params?.id);
    switch (cmd) {
      case "get_automation_overview":
        return {
          local_device_name: current.name,
          execution_devices: devices.filter((d) => d !== current),
          hermes_installed: false,
          issues: [],
          tasks: tasks.flatMap((row) => {
            const local = row.definition?.execution_device?.id === current.id;
            if (!local && row.definition?.sync_scope !== "shared") return [];
            return [
              {
                ...row,
                can_run: local,
                can_edit: local,
                status: local ? row.status : "read_only",
              },
            ];
          }),
        };
      case "get_projects":
        return projects;
      case "get_automation_history":
        return { kind: "executions", limited: false, runs: [] };
      case "get_automation_copy_draft":
        return {
          ...task?.definition,
          execution_device: undefined,
          enabled: false,
          sync_scope: "local",
        };
      case "get_automation_backups":
        return [];
      case "get_automation_templates":
        return { shell: "sh", templates: [] };
      case "save_automation":
        return save(params.draft!, params.id ?? undefined);
      case "remove_automation":
        if (task) tasks.splice(tasks.indexOf(task), 1);
        return;
      case "run_automation":
        if (task) {
          task.last_run = new Date().toISOString();
          task.last_result = "ok";
        }
        return;
      case "agent_launch_settings":
        return { document: { default_agent: "codex" }, defaults: {} };
      case "get_settings":
      case "get_active_skill_group":
        return null;
      default:
        return [];
    }
  },
  { shouldMockEvents: true },
);
const i18n = createInstance();
void i18n.init({
  lng: "zh",
  resources: { zh: { translation: zh } },
  initImmediate: false,
});
export function Demo() {
  const [selected, select] = useState("all");
  const [query, setQuery] = useState("");
  const [ascending, setAscending] = useState(true);
  const [collapsed, collapse] = useState(false);
  const [online, reconnect] = useState(false);
  const [notice, report] = useState("");
  const [confirm, ask] = useState<boolean | null>(null);
  const machines = devices.map((device, i) => ({
    ...device,
    local: i === 0,
    online: i !== 3 || online,
    status: i !== 3 || online ? "在线" : "离线",
    description: [
      "macOS arm64",
      "macOS arm64",
      "Linux x86_64",
      "Windows AMD64",
    ][i],
    detail: (
      <span className="text-muted">
        {
          tasks.filter((t) => t.definition?.execution_device?.id === device.id)
            .length
        }{" "}
        个任务
      </span>
    ),
  }));
  const visible = machines
    .filter((m) =>
      (m.name + " " + m.description)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
    )
    .sort((a, b) => (ascending ? 1 : -1) * a.name.localeCompare(b.name));
  const choose = (id: string) => {
    current = devices.find((d) => d.id === id) ?? devices[0];
    automationOverviewCache.clear();
    select(id);
    report("");
    ask(null);
  };
  const rows = machines.map((m) => ({
    m,
    task: tasks.find(
      (t) => t.definition?.execution_device?.id === m.id && members.has(t.id),
    ),
  }));
  function toggle(enabled: boolean, id?: string) {
    const results: string[] = [];
    for (const { m, task } of rows) {
      if (id && m.id !== id) continue;
      let result;
      if (!m.online) result = "离线，未下发";
      else if (!task?.definition) result = "无对应任务";
      else if (task.definition.enabled === enabled) result = "状态未变";
      else {
        save({ ...task.definition, enabled }, task.id);
        result = enabled ? "已恢复" : "已暂停";
      }
      results.push(m.name + " · " + result);
    }
    report(results.join("；"));
    ask(null);
  }
  const [dark, setDark] = useState(true);
  return (
    <div id="demo" className={collapsed ? "collapsed" : ""}>
      <header>
        <strong>AgentHub</strong>
        <span>多机器自动化 · 交互原型</span>
        <Search size={15} />
        <span style={{ flex: 1 }} />
        <button aria-label="切换机器栏" onClick={() => collapse(!collapsed)}>
          <PanelLeft size={16} />
        </button>
        <button
          aria-label="切换主题"
          onClick={() => {
            document.documentElement.classList.toggle("dark");
            setDark(!dark);
          }}
        >
          {dark ? <Sun size={16} /> : <Moon size={16} />}
        </button>
      </header>
      <aside>
        <TerminalSquare />
        <GitBranch />
        <ListChecks />
        <Clock />
      </aside>
      {!collapsed && (
        <nav className="flex flex-col min-h-0 overflow-y-auto gap-1 p-2">
          <h2 className="px-2 py-2 font-semibold border-b border-border-subtle">
            自动化
          </h2>
          <h3 className="px-2 pt-3 font-semibold">目标机器</h3>
          <div className="flex gap-2 px-2 py-1">
            <MachineSearch query={query} onChange={setQuery} />
            <ThemedSelect
              className="app-input w-24"
              aria-label="机器排序"
              value={ascending ? "asc" : "desc"}
              onChange={(e) => setAscending(e.target.value === "asc")}
            >
              <option value="asc">升序</option>
              <option value="desc">降序</option>
            </ThemedSelect>
          </div>
          <button
            className="applications-sidebar-item"
            aria-current={selected === "all" ? "page" : undefined}
            onClick={() => choose("all")}
          >
            <Layers size={15} />
            全部机器
            <span className="ml-auto text-muted">{machines.length}</span>
          </button>
          <MachineSidebarList
            machines={visible}
            loaded
            selectedId={selected}
            onSelect={choose}
            source={
              <div className="mx-2 my-2 border-t border-border-subtle pt-3 text-muted">
                远程机器来源 · default
              </div>
            }
          />
          <button
            className="app-button-secondary mt-auto"
            onClick={() => reconnect(!online)}
          >
            {online ? "模拟 dev-win 离线" : "模拟 dev-win 重连"}
          </button>
        </nav>
      )}
      <main>
        {selected === "all" ? (
          <div className="space-y-4">
            <div className="flex justify-between items-center">
              <div>
                <h1 className="app-page-title">全部机器</h1>
                <p className="app-page-subtitle">
                  Herdr Core · {machines.filter((m) => m.online).length} /{" "}
                  {machines.length} 台在线
                </p>
              </div>
              <button
                className="app-button-secondary"
                onClick={() => report("已刷新在线机器，离线机器保留上次记录。")}
              >
                <RefreshCw size={14} />
                刷新
              </button>
            </div>
            <section className="rounded-xl border border-border-subtle bg-surface overflow-auto">
              <header className="p-4 flex flex-wrap gap-2 items-center">
                <div className="mr-auto">
                  <h2 className="text-sm text-primary font-semibold">
                    清理磁盘缓存
                  </h2>
                  <p className="text-muted mt-1">
                    每天每 3 小时 · 按各机时区调度
                  </p>
                </div>
                <button
                  className="app-button-secondary"
                  onClick={() => ask(false)}
                >
                  <Pause size={14} />
                  全部暂停
                </button>
                <button
                  className="app-button-secondary"
                  onClick={() => ask(true)}
                >
                  <CalendarCheck size={14} />
                  全部恢复
                </button>
              </header>
              {confirm !== null && (
                <div
                  role="alertdialog"
                  className="p-3 bg-bg-secondary flex items-center flex-wrap gap-3"
                >
                  <span className="mr-auto">
                    确认{confirm ? "恢复" : "暂停"}以下机器的清理计划？{" "}
                    {rows
                      .filter(
                        ({ m, task }) =>
                          m.online &&
                          task &&
                          task.definition?.enabled !== confirm,
                      )
                      .map(({ m }) => m.name)
                      .join("、") || "无可更改项"}
                    。离线机器将跳过。
                  </span>
                  <button
                    className="app-button-secondary"
                    onClick={() => ask(null)}
                  >
                    取消
                  </button>
                  <button
                    className="app-button-primary"
                    onClick={() => toggle(confirm)}
                  >
                    确认
                  </button>
                </div>
              )}
              <table className="w-full text-left">
                <thead className="bg-bg-secondary text-muted">
                  <tr>
                    <th>执行机器</th>
                    <th>计划状态</th>
                    <th>最近结果</th>
                    <th>下次运行</th>
                    <th>操作</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ m, task }) => (
                    <tr key={m.id} className="border-t border-border-subtle">
                      <td>
                        <button
                          className="text-accent-light"
                          onClick={() => choose(m.id)}
                        >
                          {m.name}
                        </button>
                      </td>
                      <td>
                        {!m.online ? (
                          "离线 · 未知"
                        ) : task ? (
                          <AutomationStatusBadge status={task.status} />
                        ) : (
                          "未安装"
                        )}
                      </td>
                      <td>
                        {!m.online || !task?.last_result
                          ? "—"
                          : task.last_result === "ok"
                            ? "成功"
                            : task.last_result}
                      </td>
                      <td>
                        {m.online && task?.definition?.enabled ? "21:00" : "—"}
                      </td>
                      <td>
                        <button
                          className="app-button-secondary"
                          disabled={!m.online || !task || confirm !== null}
                          onClick={() =>
                            toggle(!task?.definition?.enabled, m.id)
                          }
                        >
                          {task?.definition?.enabled ? "暂停" : "恢复"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
            {notice && (
              <p role="status" className="text-accent-light">
                {notice}
              </p>
            )}
            <h2 className="text-sm font-semibold text-primary">其他任务</h2>
            {tasks
              .filter((t) => !members.has(t.id))
              .map((t) => (
                <button
                  className="applications-sidebar-item"
                  key={t.id}
                  onClick={() => choose(t.definition!.execution_device!.id)}
                >
                  <Clock size={14} />
                  <span className="mr-auto">{t.name}</span>
                  <span className="text-muted">
                    {t.definition?.execution_device?.name}
                  </span>
                  <AutomationStatusBadge status={t.status} />
                </button>
              ))}
          </div>
        ) : !machines.find((m) => m.id === selected)?.online ? (
          <div className="space-y-4 p-6">
            <h1 className="app-page-title">{current.name} 已离线</h1>
            <p>连接恢复后请刷新任务。不会自动补发操作。</p>
            <button
              onClick={() => choose("all")}
              className="app-button-secondary"
            >
              返回全部机器
            </button>
          </div>
        ) : (
          <MemoryRouter key={selected} initialEntries={["/automation"]}>
            <AppProvider>
              <p className="text-xs text-muted mb-3">
                当前管理 · {current.name}
              </p>
              <Automation />
            </AppProvider>
          </MemoryRouter>
        )}
      </main>
      <footer>
        <GitBranch size={13} /> main · agent-hub <span style={{ flex: 1 }} />{" "}
        演示数据 · 不执行脚本或连接真实设备
      </footer>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <I18nextProvider i18n={i18n}>
    <Demo />
  </I18nextProvider>,
);
