// Project and device labels are synthetic. Keep the scheduling and assignment
// combinations seen in the local 15-task inventory, not task files or run IDs.
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import { createInstance } from "i18next";
import zh from "../../../src/i18n/zh.json";
import type {
  AutomationTask,
  AutomationDraft,
  AutomationSchedule,
} from "../../../src/lib/tauri";
import { fleetSnapshot } from "../../../tests/browser/product-screenshot-fixtures";
import { automationOverviewCache } from "../../../src/lib/automationOverviewCache";
import { isStart, type Flow } from "./model";

export const translations = createInstance();
void translations.init({
  lng: "zh",
  resources: {
    zh: {
      translation: zh,
    },
  },
  initImmediate: false,
});
const interval = (minutes: number): AutomationSchedule => ({
  kind: "interval",
  minutes,
});
const daily = (hour: number, minute = 0): AutomationSchedule => ({
  kind: "daily",
  hour,
  minute,
  weekdays: false,
});
const times = (hours: number[]): AutomationSchedule => ({
  kind: "daily_times",
  times: hours.map((hour) => ({ hour, minute: 0 })),
  weekdays: false,
});
type Seed = [
  id: string,
  group: string,
  name: string,
  project: string,
  schedule: AutomationSchedule,
  mode: "active" | "assign" | "paused",
  agent: boolean,
  description: string,
  flow?: number,
];
const seeds: Seed[] = [
  [
    "intake",
    "worker",
    "LoopAgent·URM 转 Issue",
    "desktop",
    daily(6, 15),
    "assign",
    true,
    "反馈登记 · 查重并登记工单",
    1,
  ],
  [
    "repair",
    "worker",
    "LoopAgent·自动修复与分诊",
    "desktop",
    interval(15),
    "assign",
    true,
    "本机处理 · 复现、修复和验证",
    0,
  ],
  [
    "dispatch",
    "worker",
    "LoopAgent·多机派单",
    "",
    interval(10),
    "assign",
    false,
    "远端处理 · 匹配设备并核对回执",
    2,
  ],
  [
    "inspect",
    "worker",
    "LoopAgent·运行巡检",
    "desktop",
    { kind: "hourly", minute: 50 },
    "assign",
    true,
    "全程监控 · 检查异常与未决回执",
    3,
  ],
  [
    "retro",
    "worker",
    "LoopAgent·研发复盘",
    "desktop",
    daily(7, 10),
    "assign",
    true,
    "合入复盘 · 汇总证据",
    4,
  ],
  [
    "mirror",
    "delivery",
    "AgentHub Core 镜像到 Agent Flow",
    "agent-flow",
    interval(30),
    "active",
    true,
    "同步核心组件",
  ],
  [
    "release",
    "delivery",
    "AgentHub 桌面版每日发布检查",
    "agent-hub",
    daily(8),
    "active",
    true,
    "检查发布条件",
  ],
  [
    "audit",
    "delivery",
    "每日仓库审计",
    "agent-hub",
    daily(9),
    "active",
    true,
    "核对仓库状态",
  ],
  [
    "mr-flow",
    "review",
    "MR 评审 · Agent Flow",
    "agent-flow",
    interval(30),
    "paused",
    true,
    "跟踪合并请求",
  ],
  [
    "mr",
    "review",
    "MR 代码审查",
    "desktop",
    interval(10),
    "assign",
    true,
    "检查变更和评审意见",
  ],
  [
    "codex",
    "agents",
    "Codex 额度重置提醒",
    "",
    interval(5),
    "active",
    false,
    "检查可用额度",
  ],
  [
    "herdr",
    "agents",
    "Herdr Agent Supervisor",
    "desktop",
    interval(6),
    "assign",
    true,
    "检查运行中的会话",
  ],
  ["network", "ops", "定时重置网络", "", daily(7), "active", false, "网络维护"],
  [
    "disk",
    "ops",
    "清理磁盘缓存",
    "",
    times([0, 3, 6, 9, 12, 15, 18, 21]),
    "active",
    false,
    "每天八次检查磁盘缓存",
  ],
  [
    "news",
    "",
    "公众号 AI 热点早午稿",
    "notes",
    times([6, 11]),
    "active",
    true,
    "整理每日早稿与午稿",
  ],
];
export const memberships = Object.fromEntries(
  seeds.map(([id, group]) => [id, group]),
);
export const flowIds = new Map(seeds.map((row) => [row[0], row[8]]));
const projects = ["agent-hub", "agent-flow", "desktop", "notes"].map(
  (name) => ({
    name,
    id: name,
    path: "/workspace/" + name,
    workspace_type: "project",
  }),
);
const fleet = fleetSnapshot();
const local = {
  name: fleet.machines.find((m) => m.local)?.hostname || "工作站",
  id: "demo-host",
  generation: 1,
};
// Fixed, minute-resolution preview. Unknown times stay null, as in the task table.
const runTimes: Record<string, [string, string?]> = {
  mirror: ["01-01 12:25"],
  release: ["12-31 08:00", "01-02 08:00"],
  audit: ["12-31 09:00", "01-02 09:00"],
  codex: ["01-01 12:25"],
  "mr-flow": ["12-29 19:10"],
  network: ["01-01 07:00", "01-02 07:00"],
  news: ["01-01 11:18", "01-02 06:00"],
  disk: ["01-01 12:00", "01-01 15:00"],
};
const stamp = (time?: string) =>
  time
    ? (time.startsWith("12") ? "2026-" : "2027-") +
      time.replace(" ", "T") +
      ":00+08:00"
    : null;
const tasks: AutomationTask[] = seeds.map(
  ([id, , name, project, schedule, mode, agent, description]) => {
    const workdir = projects.find((p) => p.name === project)?.path ?? null;
    const enabled = mode === "active";
    const content = "printf 'preview'";
    const files = agent
      ? [
          {
            path: "config/agent.json",
            content: JSON.stringify({
              runner: { kind: "codex", title: name, session: "default" },
              launch: { arguments: [] },
              execution: { wait_timeout_seconds: 900 },
            }),
          },
          { path: "prompts/prompt.md", content: description },
        ]
      : [];
    return {
      id,
      name,
      project: workdir,
      definition: {
        name,
        description,
        provider: "system",
        content,
        files,
        workdir,
        schedule,
        enabled,
        ...(enabled ? { execution_device: local, sync_scope: "shared" } : {}),
      },
      source: "launchd",
      origin: "agent_hub",
      revision: 1,
      is_package: true,
      is_builtin: false,
      can_edit: true,
      needs_assignment: mode === "assign",
      can_run: mode !== "assign",
      status: enabled ? "active" : "paused",
      agent_kind: agent ? "codex" : undefined,
      bundle_id: null,
      identifier: id,
      icon: null,
      command: content,
      prompt: null,
      location: "/workspace/automations/" + id,
      schedule: "",
      next_run: stamp(runTimes[id]?.[1]),
      last_run: stamp(runTimes[id]?.[0]),
      last_result: enabled ? "0" : mode === "paused" ? "1" : null,
    };
  },
);
const starter = structuredClone(tasks[0].definition);
const external: AutomationTask[] = [60, 60, 0.5, 60].map((minutes, i) => ({
  ...tasks[0],
  id: "external-" + i,
  identifier: "external-" + i,
  name: "外部系统任务 " + (i + 1),
  origin: "external",
  definition: null,
  project: null,
  agent_kind: undefined,
  is_package: false,
  can_edit: i < 2,
  can_run: i < 2,
  needs_assignment: false,
  status: i === 3 ? "unknown" : "active",
  schedule: minutes === 0.5 ? "每 30 秒" : "每小时",
  command: null,
}));
function save(draft: AutomationDraft, id: string = crypto.randomUUID()) {
  const old = tasks.find((t) => t.id === id);
  const task: AutomationTask = {
    ...(old ?? tasks[0]),
    id,
    name: draft.name,
    identifier: id,
    definition: draft,
    project: draft.workdir,
    agent_kind: undefined,
    revision: (old?.revision ?? 0) + 1,
    needs_assignment: false,
    can_run: true,
    status: draft.enabled ? "active" : "paused",
    command: draft.content,
    next_run: null,
    last_run: old?.last_run ?? null,
    last_result: old?.last_result ?? null,
  };
  if (old) tasks[tasks.indexOf(old)] = task;
  else tasks.push(task);
  changed();
  return id;
}
const settings = new Map<string, string>([
  [
    "automation_task_groups",
    JSON.stringify({
      groups: [
        { id: "worker", name: "LoopAgent" },
        { id: "delivery", name: "AgentHub 交付" },
        { id: "review", name: "MR 评审" },
        { id: "agents", name: "Agent 运维" },
        { id: "ops", name: "设备维护" },
      ],
      assignment: memberships,
    }),
  ],
]);
let flows: Flow[] = [];
export function setPreviewFlows(definitions: Flow[]) {
  flows = definitions;
  void automationOverviewCache.load("zh", true, false);
}
export function previewTasks() {
  return tasks.map((task) => {
    const i = flowIds.get(task.id),
      flow = i === undefined ? undefined : flows[i];
    if (!flow || !task.definition) return task;
    const trigger = flow.nodes.find(isStart);
    if (!trigger || task.revision !== 1) return task;
    const match = trigger.value.match(/^每\s*(\d+)\s*分钟$/);
    const at = trigger.value.match(/^每天\s*(\d+):(\d+)$/);
    const hour = trigger.value.match(/^每小时\s*(\d+)\s*分$/);
    const schedule: AutomationSchedule =
      trigger.kind === "manual"
        ? { kind: "manual" }
        : match
          ? interval(Number(match[1]))
          : at
            ? daily(Number(at[1]), Number(at[2]))
            : hour
              ? { kind: "hourly", minute: Number(hour[1]) }
              : { kind: "custom", expression: trigger.value };
    return { ...task, definition: { ...task.definition, schedule } };
  });
}
mockWindows("main");
mockIPC(
  (command, args) => {
    const params = args as {
      id?: string;
      draft?: AutomationDraft;
      key?: string;
      value?: string;
      session?: string;
      target?: string;
      request?: { kind: string };
    };
    const task = tasks.find((t) => t.id === params?.id);
    switch (command) {
      case "get_automation_overview":
        return structuredClone({
          tasks: [...previewTasks(), ...external],
          execution_devices: [],
          local_device_name: local.name,
          issues: [],
          hermes_installed: false,
        });
      case "get_tool_status":
        return [
          ["codex", "Codex"],
          ["claude_code", "Claude Code"],
        ].map(([key, display_name]) => ({
          key,
          display_name,
          installed: true,
          enabled: true,
          skills_dir: "/workspace/skills",
          project_relative_skills_dir: ".agents/skills",
          category: "coding",
          is_custom: false,
          has_path_override: false,
          has_project_path_override: false,
        }));
      case "get_projects":
        return projects;
      case "fleet_monitor_snapshot":
        return fleet;
      case "fleet_monitor_settings":
        return { background: false, notifications: false };
      case "fleet_monitor_active_count":
        return 0;
      case "herdr_remote_automation": {
        if (params.request?.kind === "capabilities")
          return {
            providers: [],
            scope: params.target,
            invalid: 0,
            override_root: false,
          };
        const names =
          params.target === "remote:build-01"
            ? ["检查构建队列", "归档构建日志"]
            : params.target === "remote:build-02"
              ? ["检查构建环境"]
              : [];
        return {
          tasks: names.map((name, i) => ({
            id: "agent_hub:build-" + i,
            name,
            status: i ? "paused" : "active",
            enabled: !i,
            revision: 1,
            schedule: "0 8 * * *",
            can_run: false,
            can_toggle: false,
            next_run: null,
            last_run: null,
            last_result: null,
          })),
          issues: [],
        };
      }
      case "get_automation_history":
        return {
          kind: "executions",
          limited: false,
          runs: task?.last_run
            ? [
                {
                  id: "example",
                  started_at: task.last_run,
                  finished_at: task.last_run,
                  status: task.last_result === "0" ? "completed" : "error",
                  exit_code: Number(task.last_result),
                  has_output: true,
                },
              ]
            : [],
        };
      case "get_automation_output":
        return {
          available: true,
          kind: "system",
          truncated: false,
          content: "模拟记录，无真实输出。",
        };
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
        return { shell: "sh", templates: [], agent_starter: starter };
      case "save_automation":
        return save(params.draft!, params.id ?? undefined);
      case "remove_automation":
        if (task) tasks.splice(tasks.indexOf(task), 1);
        changed();
        return;
      case "run_automation":
        if (task) {
          task.last_run = new Date().toISOString();
          task.last_result = "0";
          changed();
        }
        return;
      case "agent_launch_plan":
        return { kind: "codex", program: "codex", arguments: [] };
      case "get_automation_workspace_path":
        return "/workspace/automations";
      case "agent_launch_settings":
        return {
          document: {
            schema_version: 1,
            default_agent: "codex",
            instructions: {},
          },
          defaults: { codex: "codex", claude_code: "claude" },
          revision: "demo",
        };
      case "get_settings":
        return settings.get(params.key!) ?? null;
      case "set_settings":
        settings.set(params.key!, params.value!);
        return;
      case "get_active_skill_group":
      case "plugin:dialog|open":
      case "plugin:dialog|save":
        return null;
      default:
        return [];
    }
  },
  { shouldMockEvents: true },
);

let revision = 0;
const listeners = new Set<() => void>();
export function getVersion() {
  return revision;
}
export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function changed() {
  revision++;
  listeners.forEach((listener) => listener());
}
