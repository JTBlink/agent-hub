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
  Monitor,
  Moon,
  Sun,
  Search,
} from "lucide-react";
import { AppProvider } from "../../../src/context/AppContext";
import { Automation } from "../../../src/views/Automation";
import { automationOverviewCache } from "../../../src/lib/automationOverviewCache";
import { ThemedSelect } from "../../../src/components/ThemedSelect";
import type { AutomationDraft, AutomationTask } from "../../../src/lib/tauri";
import zh from "../../../src/i18n/zh.json";
import "../../../src/index.css";
import "./demo.css";

const devices = ["MacBook Pro", "Mac mini", "Studio Linux"].map((name, i) => ({
  name,
  id: ["ab351f", "bf529d", "ce725a"][i],
  generation: 1,
}));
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
function save(draft: AutomationDraft, id = crypto.randomUUID()) {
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
    last_run: null,
    last_result: null,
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
          sync_scope: "backup",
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
  const [device, setDevice] = useState(current);
  const [dark, setDark] = useState(true);
  return (
    <div id="demo">
      <header>
        <strong>AgentHub</strong>
        <span>多机器自动化 · 交互原型</span>
        <Search size={15} />
        <span style={{ flex: 1 }} />
        <Monitor size={15} />
        <span>模拟当前设备</span>
        <ThemedSelect
          aria-label="模拟当前设备"
          className="app-input text-xs"
          value={device.id}
          onChange={(e) => {
            current = devices.find((d) => d.id === e.target.value)!;
            automationOverviewCache.clear();
            setDevice(current);
          }}
        >
          {devices.map((d) => (
            <option value={d.id} key={d.id}>
              {d.name}
            </option>
          ))}
        </ThemedSelect>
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
      <main>
        <MemoryRouter key={device.id} initialEntries={["/automation"]}>
          <AppProvider>
            <Automation />
          </AppProvider>
        </MemoryRouter>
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
