import {
  AutomationFleet,
  type AutomationMachine,
} from "../../hooks/automationFleet";
import { SidebarVisibilityContext } from "../../hooks/sidebarVisibility";
// @vitest-environment jsdom
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { createInstance } from "i18next";
import { toast } from "sonner";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as api from "../../lib/tauri";
import zh from "../../i18n/zh.json";
import {
  MemoryRouter,
  Link,
  Routes,
  Route,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { Automation } from "../Automation";
import { automationOverviewCache } from "../../lib/automationOverviewCache";
import {
  readAutomationOverviewSummary,
  saveAutomationOverviewSummary,
} from "../../lib/automationOverviewStorage";
import { getAgentIconSrc } from "../../lib/agentIcons";
import { open } from "@tauri-apps/plugin-dialog";
import { codeEditor, installCodeEditorGeometry } from "../../test/codeEditor";
import {
  openDirectoryInVscode,
  openFileInVscode,
} from "../../lib/openInVscode";
import {
  getHerdrInventory,
  getHerdrSnapshot,
  ensureHerdrWorkspace,
  runHerdrAction,
  startHerdrAgent,
} from "@app/herdr";
import { AgentSidebar } from "../../components/AgentSidebar";
import { WindowTitleBar } from "../../components/WindowTitleBar";
import {
  AgentSidebarContext,
  useAgentContextSource,
  useAgentSidebarController,
} from "../../hooks/useAgentSidebar";
import { makeProject } from "../../../tests/fixtures/workspace";
import { WorkspaceFilesContext } from "../../hooks/useWorkspaceFiles";

// Exercise the Git-only sidebar used without fleet monitoring.
vi.mock("@app/fleet-monitor", () => ({ automationMachines: null }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(), save: vi.fn() }));
vi.mock("../../context/AppContext", () => ({
  useApp: () => ({ tools: localTools, projects: visibleProjects }),
}));
vi.mock("../../lib/openInVscode", () => ({
  openDirectoryInVscode: vi.fn(),
  openFileInVscode: vi.fn(),
}));
vi.mock("@app/herdr", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@app/herdr")>()),
  getHerdrInventory: vi.fn(),
  getHerdrSnapshot: vi.fn(),
  ensureHerdrWorkspace: vi.fn(),
  runHerdrAction: vi.fn(),
  startHerdrAgent: vi.fn(),
}));

vi.mock("../../lib/tauri", () => ({
  openAutomationWorkspace: vi.fn().mockResolvedValue("workspace-automations"),
  getAutomationWorkspacePath: vi
    .fn()
    .mockResolvedValue("/workspace/automations"),
  getProjectMetadata: vi.fn(),
  getProjects: vi.fn(),
  getToolStatus: vi.fn(),
  getAgentLaunchSettings: vi.fn(),
  getAgentLaunchPlan: vi.fn(),
  openWorkspaceWindow: vi.fn().mockResolvedValue("workspace-task"),
  getAutomationOverview: vi.fn(),
  saveAutomation: vi.fn(),
  getAutomationCopyDraft: vi.fn(),
  runAutomation: vi.fn(),
  removeAutomation: vi.fn(),
  getAutomationTemplates: vi.fn(),
  getAutomationBackups: vi.fn(),
  getAutomationOutput: vi.fn(),
  onAutomationChanged: vi.fn(),
  getAutomationHistory: vi.fn(),
  previewAutomationPackage: vi.fn(),
  importAutomationPackage: vi.fn(),
  exportAutomationPackage: vi.fn(),
  migrateAutomationPackage: vi.fn(),
  getSettings: vi.fn().mockResolvedValue(null),
  setSettings: vi.fn().mockResolvedValue(undefined),
}));
const i18n = createInstance();
await i18n.init({ lng: "zh", resources: { zh: { translation: zh } } });
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: i18n.t.bind(i18n), i18n }),
}));
vi.mock("../../i18n", () => ({ default: { t: (key: string) => i18n.t(key) } }));
Object.defineProperties(HTMLDialogElement.prototype, {
  showModal: {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.setAttribute("open", "");
    },
  },
  close: {
    configurable: true,
    value(this: HTMLDialogElement) {
      this.removeAttribute("open");
    },
  },
});
const native: api.AutomationTask = {
  id: "cron:audit",
  name: "系统备份",
  identifier: null,
  bundle_id: null,
  icon: null,
  source: "cron",
  origin: "external",
  can_edit: false,
  can_run: false,
  definition: null,
  revision: null,
  is_builtin: false,
  schedule: "0 9 * * 1-5",
  project: "<workspace>",
  status: "unknown",
  next_run: null,
  last_run: null,
  last_result: null,
  command: "/bin/backup",
  prompt: null,
  location: "crontab",
};
const hermes: api.AutomationTask = {
  ...native,
  id: "hermes:audit",
  name: "仓库审计",
  source: "hermes",
  status: "active",
  prompt: "检查依赖更新和测试失败，汇总建议。",
  command: null,
  location: "~/.hermes/cron/jobs.json",
  can_edit: true,
  can_run: true,
  definition: {
    name: "仓库审计",
    provider: "hermes",
    content: "检查依赖更新和测试失败，汇总建议。",
    workdir: null,
    schedule: { kind: "interval", minutes: 10 },
    enabled: true,
  },
};
const pausedHermes: api.AutomationTask = {
  ...hermes,
  status: "paused",
  definition: { ...hermes.definition!, enabled: false },
};
let visibleProjects: api.Project[] = [];
let root: Root;
let container: HTMLDivElement;
const localTools: api.ToolInfo[] = [
  ["claude_code", "Claude Code"],
  ["codex", "Codex"],
  ["opencode", "OpenCode"],
  ["hermes", "Hermes Agent"],
].map(([key, display_name]) => ({
  key,
  display_name,
  installed: true,
  enabled: true,
  is_custom: false,
  skills_dir: "<skills>",
  has_path_override: false,
  has_project_path_override: false,
  project_relative_skills_dir: null,
  category: key === "hermes" ? "lobster" : "coding",
}));
beforeEach(() => {
  automationOverviewCache.clear();
  visibleProjects = [];
  vi.mocked(getHerdrInventory)
    .mockReset()
    .mockResolvedValue({ installed: false, sessions: [] });
  vi.mocked(ensureHerdrWorkspace).mockReset();
  vi.mocked(getHerdrSnapshot).mockReset();
  vi.mocked(runHerdrAction).mockReset();
  vi.mocked(startHerdrAgent).mockReset();
  localStorage.removeItem("agent-hub:agent-sidebar-width");
  localStorage.removeItem("agent-hub:sidebar-agents");
  localStorage.removeItem("agent-hub:tool-order");
  localStorage.removeItem("agent-hub:lobster-tool-order");
  vi.mocked(api.getToolStatus).mockReset().mockResolvedValue(localTools);
  vi.mocked(api.getAgentLaunchSettings)
    .mockReset()
    .mockResolvedValue({
      document: { schema_version: 1, default_agent: "codex", instructions: {} },
      revision: "revision",
      defaults: { codex: "codex" },
    });
  vi.mocked(api.getProjectMetadata).mockReset().mockResolvedValue([]);
  vi.mocked(api.getProjects).mockReset().mockResolvedValue([]);
  vi.mocked(api.getSettings).mockReset().mockResolvedValue(null);
  vi.mocked(api.setSettings).mockReset().mockResolvedValue(undefined);
  vi.mocked(open).mockReset().mockResolvedValue(null);
  vi.mocked(openDirectoryInVscode).mockReset().mockResolvedValue();
  vi.mocked(openFileInVscode).mockReset().mockResolvedValue();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  installCodeEditorGeometry();
  vi.mocked(api.onAutomationChanged)
    .mockReset()
    .mockResolvedValue(() => {});
  vi.mocked(api.getAutomationOverview)
    .mockReset()
    .mockResolvedValue({
      tasks: [native, hermes],
      issues: [],
      hermes_installed: true,
    });
  vi.mocked(api.saveAutomation).mockReset().mockResolvedValue("created-id");
  vi.mocked(api.getAutomationCopyDraft).mockReset();
  vi.mocked(api.runAutomation).mockReset().mockResolvedValue();
  vi.mocked(api.removeAutomation).mockReset().mockResolvedValue();
  vi.mocked(api.previewAutomationPackage).mockReset();
  vi.mocked(api.importAutomationPackage)
    .mockReset()
    .mockResolvedValue("imported-task");
  vi.mocked(api.exportAutomationPackage).mockReset().mockResolvedValue();
  vi.mocked(api.migrateAutomationPackage).mockReset();
  vi.mocked(api.getAutomationTemplates)
    .mockReset()
    .mockResolvedValue({
      shell: "sh",
      agent_starter: {
        name: "",
        provider: "system",
        content: "sh './run.sh'",
        workdir: null,
        schedule: { kind: "daily", hour: 9, minute: 0, weekdays: true },
        enabled: true,
        files: [
          { path: "agent-task/prompt.md", content: "" },
          {
            path: "agent-task/config/agent.json",
            content: JSON.stringify({
              runner: {
                kind: "codex",
                session: "default",
                title: "Agent task",
              },
              launch: { arguments: [] },
              execution: { wait_timeout_seconds: 1800 },
            }),
          },
          { path: "run.sh", content: "python3 agent.py" },
        ],
      },
      templates: [
        {
          id: "disk-cleanup",
          title: "清理磁盘缓存",
          description: "每天清理过期临时文件和日志，并检查磁盘空间",
          draft: {
            name: "清理磁盘缓存",
            provider: "system",
            content: "df -h .",
            workdir: null,
            schedule: { kind: "daily", hour: 3, minute: 0, weekdays: false },
            enabled: true,
          },
        },
      ],
    });
  vi.mocked(api.getAutomationBackups).mockReset().mockResolvedValue([]);
  vi.mocked(api.getAutomationHistory)
    .mockReset()
    .mockResolvedValue({
      kind: "executions",
      limited: false,
      runs: [
        {
          id: "legacy",
          started_at: "2026-10-27T01:00:00Z",
          finished_at: "2026-10-27T01:00:02Z",
          status: "completed",
          exit_code: 0,
          has_output: true,
        },
      ],
    });
  vi.mocked(api.getAutomationOutput).mockReset().mockResolvedValue({
    content: "test output",
    truncated: false,
    available: true,
    kind: "system",
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});
function CurrentLocation() {
  return (
    <output data-current-location>
      {useLocation().pathname + useLocation().search}
    </output>
  );
}
async function recommendationsAsBackups() {
  const catalog = await api.getAutomationTemplates("zh");
  vi.mocked(api.getAutomationBackups).mockResolvedValue(
    catalog.templates.map((template) => ({
      schema_version: 1,
      id: template.id,
      shell: catalog.shell,
      draft: template.draft,
    })),
  );
}
async function render(
  path = "/automation",
  machines: AutomationMachine[] = [],
) {
  await act(async () =>
    root.render(
      <StrictMode>
        <MemoryRouter initialEntries={[path]}>
          {machines.length ? (
            <AutomationFleet.Provider value={machines}>
              <Automation />
            </AutomationFleet.Provider>
          ) : (
            <Automation />
          )}
          <CurrentLocation />
        </MemoryRouter>
      </StrictMode>,
    ),
  );
}
function button(name: string) {
  const found = [...container.querySelectorAll("button")].find(
    (node) =>
      node.textContent === name || node.getAttribute("aria-label") === name,
  );
  if (!found) throw new Error(`Missing button ${name}`);
  return found;
}
async function click(name: string) {
  await act(async () => button(name).click());
}

function attachmentMenuItem(label: string) {
  return document.querySelector<HTMLButtonElement>(
    `[role="menu"][aria-label="添加上下文"] [role="menuitem"][title="${label}"]`,
  );
}

async function refreshAgentContext() {
  await click("获取上下文");
}

function ExampleContextPanel() {
  useAgentContextSource(() => ({
    id: "example-panel",
    sections: [
      {
        id: "item",
        title: "Current selection",
        fields: [{ label: "ID", value: "example-42" }],
      },
    ],
  }));
  return null;
}

function DiagnosisWorkbench() {
  const sidebar = useAgentSidebarController();
  return (
    <AgentSidebarContext.Provider value={sidebar}>
      <WindowTitleBar onOpenCommands={vi.fn()} />
      <Link to="/example">Example</Link>
      <Link to="/blank">Blank</Link>
      <Routes>
        <Route path="/automation" element={<Automation />} />
        <Route path="/example" element={<ExampleContextPanel />} />
        <Route path="/blank" element={null} />
      </Routes>
      {sidebar.request && (
        <AgentSidebar
          key={sidebar.revision}
          id={sidebar.panelId}
          visible={sidebar.visible}
          request={sidebar.request}
          projects={visibleProjects}
          tools={localTools}
          onClose={sidebar.hide}
          onBusyChange={sidebar.setBusy}
          onContextChange={sidebar.setContext}
        />
      )}
    </AgentSidebarContext.Provider>
  );
}

it("captures the visible automation overview without opening a workspace or reading task history", async () => {
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [
      {
        ...native,
        origin: "agent_hub",
        status: "paused",
        can_edit: true,
        needs_assignment: true,
      },
      hermes,
    ],
    issues: [{ source: "launchd", message: "invalid plist" }],
    hermes_installed: true,
  });
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/automation"]}>
        <DiagnosisWorkbench />
      </MemoryRouter>,
    ),
  );
  expect(container.textContent).toContain("显示 0 个任务");
  await select("任务状态", "paused");
  await click("Agent 侧栏");
  const panel = container.querySelector("aside")!;
  expect(panel.textContent).toContain("自动化目录");
  expect(panel.textContent).toContain("/workspace/automations");
  expect(panel.textContent).toContain(native.name);
  expect(panel.textContent).toContain("执行设备 · 待指定");
  expect(panel.textContent).not.toContain("只读");
  expect(panel.textContent).not.toContain(hermes.name);
  expect(panel.textContent).toContain("invalid plist");
  expect(api.openAutomationWorkspace).not.toHaveBeenCalled();
  expect(api.getAutomationHistory).not.toHaveBeenCalled();
});

it("preserves the Agent draft and custom cards when reopening or recapturing page context", async () => {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/example"]}>
        <DiagnosisWorkbench />
      </MemoryRouter>,
    ),
  );
  await click("Agent 侧栏");
  const panel = container.querySelector("aside")!;
  await input("给 Agent 的请求", "核对当前选择");
  await click("添加自定义卡片");
  const editor = button("保存").closest("form")!;
  const title = editor.querySelector("input")!;
  const content = editor.querySelector("textarea")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(title, "验收说明");
    title.dispatchEvent(new Event("input", { bubbles: true }));
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!.call(content, "保留当前选择");
    content.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () =>
    panel
      .querySelector<HTMLButtonElement>('button[aria-label="关闭"]')!
      .click(),
  );
  expect(panel.closest("[hidden]")).not.toBeNull();
  await click("Agent 侧栏");
  expect(panel.closest("[hidden]")).toBeNull();
  expect(editor.querySelector("textarea")?.value).toBe("保留当前选择");
  await click("保存");
  await refreshAgentContext();
  const preview = panel.querySelector('[aria-label="发送内容"]');
  expect(preview?.textContent).toContain("核对当前选择");
  expect(preview?.textContent).toContain("Current selection");
  expect(preview?.textContent).toContain("保留当前选择");
  await act(async () =>
    panel
      .querySelector<HTMLButtonElement>(
        'section button[aria-label="移除卡片 验收说明"]',
      )!
      .click(),
  );
  expect(preview?.textContent).not.toContain("保留当前选择");
});

it("captures the execution list and then the selected run with opt-in output", async () => {
  const run = {
    started_at: "2026-10-27T01:00:00Z",
    finished_at: "2026-10-27T01:00:02Z",
    status: "completed" as const,
    exit_code: 0,
    has_output: true,
  };
  vi.mocked(api.getAutomationHistory).mockResolvedValue({
    kind: "executions",
    limited: false,
    runs: [
      { ...run, id: "other-run", status: "error" },
      { ...run, id: "selected-run", agent_activity: "check_only" },
    ],
  });
  vi.mocked(api.getAutomationOutput).mockResolvedValue({
    content: "old output\n" + "a".repeat(4_000) + "\nselected output",
    truncated: false,
    available: true,
    kind: "system",
  });
  await act(async () =>
    root.render(
      <MemoryRouter
        initialEntries={[`/automation?task=${encodeURIComponent(native.id)}`]}
      >
        <DiagnosisWorkbench />
      </MemoryRouter>,
    ),
  );
  await click("执行");
  await click("Agent 侧栏");
  const panel = container.querySelector("aside")!;
  expect(panel.textContent).toContain("other-run");
  expect(panel.textContent).toContain("selected-run");
  expect(panel.querySelector('input[type="checkbox"]')).toBeNull();

  await input("给 Agent 的请求", "核对这次执行");
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>('[data-run-id="selected-run"]')!
      .click(),
  );
  await refreshAgentContext();
  expect(panel.querySelector("textarea")?.value).toBe("核对这次执行");
  expect(panel.textContent).toContain("selected-run");
  expect(panel.textContent).toContain("仅检查");
  expect(panel.textContent).not.toContain("other-run");
  expect(panel.textContent).not.toContain("selected output");

  await act(async () =>
    panel.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click(),
  );
  expect(api.getAutomationOutput).toHaveBeenLastCalledWith(
    native.id,
    "selected-run",
  );
  expect(panel.textContent).toContain("selected output");
  expect(panel.textContent).not.toContain("old output");
  expect(startHerdrAgent).not.toHaveBeenCalled();
});

it("widens the Agent sidebar when dragging its left edge and saves the width", async () => {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/blank"]}>
        <DiagnosisWorkbench />
      </MemoryRouter>,
    ),
  );
  await click("Agent 侧栏");
  const resizeHandle = container.querySelector('[role="separator"]')!;
  const initialWidth = Number(resizeHandle.getAttribute("aria-valuenow"));
  Object.defineProperties(resizeHandle, {
    setPointerCapture: { value: vi.fn() },
    hasPointerCapture: { value: () => true },
    releasePointerCapture: { value: vi.fn() },
  });
  const pointer = (type: string, clientX: number) => {
    const event = new MouseEvent(type, { bubbles: true, button: 0, clientX });
    Object.defineProperty(event, "pointerId", { value: 1 });
    resizeHandle.dispatchEvent(event);
  };
  await act(async () => {
    pointer("pointerdown", 620);
    pointer("pointermove", 580);
    pointer("pointerup", 580);
  });
  expect(resizeHandle.getAttribute("aria-valuenow")).toBe(
    String(initialWidth + 40),
  );
  expect(localStorage.getItem("agent-hub:agent-sidebar-width")).toBe(
    String(initialWidth + 40),
  );
});

it("defaults to the open worktree and retains a manually selected workspace when refreshing context", async () => {
  const other = makeProject();
  const current = {
    ...other,
    id: "current",
    name: "Current workspace",
    path: "/workspace/current",
  };
  const currentWorktree = "/workspace/current-checkout";
  visibleProjects = [other, current];
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/example"]}>
        <WorkspaceFilesContext.Provider
          value={{
            checkout: { projectId: current.id, worktreePath: currentWorktree },
            files: {},
            setFiles: vi.fn(),
            setCheckout: vi.fn(),
          }}
        >
          <DiagnosisWorkbench />
        </WorkspaceFilesContext.Provider>
      </MemoryRouter>,
    ),
  );
  await click("Agent 侧栏");
  const panel = container.querySelector("aside")!;
  const workspace = panel.querySelector<HTMLSelectElement>(
    'select[aria-label="项目工作区"]',
  )!;
  const trigger = panel.querySelector(
    '[role="combobox"][aria-label="项目工作区"]',
  );
  expect(workspace.value).toBe(current.id);
  expect(trigger?.getAttribute("title")).toBe(currentWorktree);
  await act(async () => {
    workspace.value = other.id;
    workspace.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await refreshAgentContext();
  expect(workspace.value).toBe(other.id);
  expect(trigger?.getAttribute("title")).toBe(other.path);
});

it("targets the automation's repository instead of the open project", async () => {
  const bound = makeProject();
  const open = { ...bound, id: "open", name: "Open", path: "/workspace/open" };
  visibleProjects = [open, bound];
  const task: api.AutomationTask = {
    ...native,
    status: "error",
    project: `${bound.path}/`,
  };
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [task],
    issues: [],
    hermes_installed: false,
  });
  vi.mocked(api.getAutomationHistory).mockResolvedValue({
    kind: "executions",
    limited: false,
    runs: [],
  });
  await act(async () =>
    root.render(
      <MemoryRouter
        initialEntries={[`/automation?task=${encodeURIComponent(task.id)}`]}
      >
        <WorkspaceFilesContext.Provider
          value={{
            checkout: { projectId: open.id, worktreePath: open.path },
            files: {},
            setFiles: vi.fn(),
            setCheckout: vi.fn(),
          }}
        >
          <DiagnosisWorkbench />
        </WorkspaceFilesContext.Provider>
      </MemoryRouter>,
    ),
  );
  await click("用 Agent 排查");
  const panel = container.querySelector("aside")!;
  const composer = panel.querySelector("textarea")!;
  const diagnosis = composer.value;
  expect(diagnosis).toContain("自动诊断并修复该任务");
  expect(diagnosis).toContain("无需确认");
  await input("给 Agent 的请求", "");
  await refreshAgentContext();
  expect(composer.value).toBe(diagnosis);
  await input("给 Agent 的请求", "只分析失败原因");
  await click("用 Agent 排查");
  expect(composer.value).toBe("只分析失败原因");
  expect(
    panel.querySelector<HTMLSelectElement>('select[aria-label="项目工作区"]')!
      .value,
  ).toBe(bound.id);
  expect(
    panel
      .querySelector('[role="combobox"][aria-label="项目工作区"]')
      ?.getAttribute("title"),
  ).toBe(bound.path);
});

it("disables context capture on pages without a registered context", async () => {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/example"]}>
        <DiagnosisWorkbench />
      </MemoryRouter>,
    ),
  );
  await click("Agent 侧栏");
  expect(button("获取上下文").disabled).toBe(false);
  await click("添加上下文");
  expect(attachmentMenuItem("获取上下文")?.disabled).toBe(false);
  await click("添加上下文");
  await act(async () =>
    container.querySelector<HTMLAnchorElement>('a[href="/blank"]')?.click(),
  );
  await click("添加上下文");
  expect(attachmentMenuItem("添加图片")).not.toBeNull();
  expect(attachmentMenuItem("获取上下文")?.disabled).toBe(true);
  expect(button("获取上下文").disabled).toBe(true);
  await click("添加上下文");
  expect(container.querySelector("aside")?.textContent).toContain("example-42");
  await click("清空上下文");
  expect(container.querySelector("aside")?.textContent).not.toContain(
    "example-42",
  );
  expect(document.activeElement).toBe(
    container.querySelector("aside textarea"),
  );
});

it.each([null, "无法确认投递", "AGENT_LAUNCH_SETTINGS_RECOVERY_BUSY"])(
  "sends the active automation context through HC with warning %s",
  async (warning) => {
    const settingsBusy = warning === "AGENT_LAUNCH_SETTINGS_RECOVERY_BUSY";
    const submitted = vi.spyOn(toast, "success");
    const project = makeProject();
    const task: api.AutomationTask = {
      ...native,
      status: "error",
      project: project.path,
      last_result: "1",
    };
    vi.mocked(api.getProjectMetadata).mockResolvedValue([project]);
    vi.mocked(api.getAutomationOverview).mockResolvedValue({
      tasks: [task],
      issues: [],
      hermes_installed: false,
    });
    vi.mocked(api.getAutomationHistory).mockResolvedValue({
      kind: "executions",
      limited: false,
      runs: [
        {
          id: "failed-run",
          started_at: "2026-10-27T01:00:00Z",
          finished_at: "2026-10-27T01:00:02Z",
          status: "error",
          exit_code: 1,
          has_output: true,
          agent_activity: "not_triggered",
        },
      ],
    });
    vi.mocked(api.getAutomationOutput).mockResolvedValue({
      content: "launcher connection failed",
      truncated: false,
      available: true,
      kind: "system",
    });
    visibleProjects = [project];
    const target = {
      session: "default",
      workspace_id: "workspace",
      pane_id: "hc:source",
      terminal_id: "terminal",
      revision: 1,
      agent_session: null,
    };
    vi.mocked(getHerdrInventory).mockResolvedValue({
      installed: true,
      core_installed: true,
      sessions: [],
    });
    vi.mocked(ensureHerdrWorkspace).mockResolvedValue({
      project_id: project.id,
      path: project.path,
      target,
    });
    vi.mocked(startHerdrAgent).mockResolvedValue({
      target: { ...target, pane_id: "hc:agent" },
      warning,
      launch_command: {
        argv: ["/tools/claude-wrapper", "--model", "example", "--"],
        prompt_omitted: true,
      },
    });
    if (settingsBusy)
      vi.mocked(startHerdrAgent).mockRejectedValueOnce(new Error(warning));
    await act(async () =>
      root.render(
        <MemoryRouter
          initialEntries={[`/automation?task=${encodeURIComponent(task.id)}`]}
        >
          <DiagnosisWorkbench />
        </MemoryRouter>,
      ),
    );
    expect(api.getAutomationHistory).not.toHaveBeenCalled();
    expect(button("用 Agent 排查")).toBeDefined();
    await click("Agent 侧栏");
    const panel = container.querySelector("aside")!;
    const composer = panel.querySelector("textarea")!;
    const workspaceSelect = panel.querySelector<HTMLSelectElement>(
      'select[aria-label="项目工作区"]',
    )!;
    expect(workspaceSelect.value).toBe(project.id);
    expect(
      composer.compareDocumentPosition(workspaceSelect) &
        Node.DOCUMENT_POSITION_PRECEDING,
    ).toBeTruthy();
    expect(panel.textContent).toContain("failed-run");
    expect(panel.textContent).toContain("退出码 1");
    expect(ensureHerdrWorkspace).not.toHaveBeenCalled();
    expect(startHerdrAgent).not.toHaveBeenCalled();
    expect(api.getAutomationOutput).not.toHaveBeenCalled();

    const attach = panel.querySelector<HTMLInputElement>(
      'input[type="checkbox"]',
    )!;
    await act(async () => attach.click());
    expect(api.getAutomationOutput).toHaveBeenCalledExactlyOnceWith(
      task.id,
      "failed-run",
    );
    expect(panel.textContent).toContain("launcher connection failed");
    await click("Agent 侧栏");
    expect(panel.closest("[hidden]")).not.toBeNull();
    await click("Agent 侧栏");
    expect(panel.closest("[hidden]")).toBeNull();
    expect(attach.checked).toBe(true);
    const agent = panel.querySelector<HTMLSelectElement>(
      'select[aria-label="Agent"]',
    )!;
    await act(async () => {
      agent.value = "claude";
      agent.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const submittedText = composer.value;
    const sendButton = composer.form!.querySelector<HTMLButtonElement>(
      'button[type="submit"]',
    )!;
    const details = panel.querySelector("details")!;
    const summary = details.querySelector("summary")!;
    expect(summary.textContent).toBe("查看完整发送内容");
    expect(details.open).toBe(false);
    await act(async () => summary.click());
    expect(details.open).toBe(true);
    expect(details.textContent).toContain("Claude Code");
    expect(details.textContent).toContain(project.path);
    const previewedPrompt = details.querySelector("pre")!.textContent;
    expect(previewedPrompt).toContain("launcher connection failed");
    if (!warning) {
      const removeChip = panel.querySelector<HTMLButtonElement>(
        'form button[aria-label="移除卡片 系统备份"]',
      )!;
      await act(async () => removeChip.click());
      expect(details.querySelector("pre")?.textContent).not.toContain(task.id);
      expect(details.querySelector("pre")?.textContent).toContain("failed-run");
      await click("移除卡片 失败日志末尾");
      expect(details.querySelector("pre")?.textContent).not.toContain(
        "launcher connection failed",
      );
      expect(details.querySelector("pre")?.textContent).toContain("failed-run");
      expect(composer.value).toBe(submittedText);
    }
    const finalPrompt = details.querySelector("pre")!.textContent;
    expect(startHerdrAgent).not.toHaveBeenCalled();
    expect(panel.querySelector('button[aria-label="打开终端"]')).toBeNull();
    if (warning) {
      await act(async () => sendButton.click());
    } else {
      const pressEnter = (options: KeyboardEventInit = {}) =>
        act(async () =>
          composer.dispatchEvent(
            new KeyboardEvent("keydown", {
              key: "Enter",
              bubbles: true,
              cancelable: true,
              ...options,
            }),
          ),
        );
      expect(await pressEnter({ shiftKey: true })).toBe(true);
      expect(await pressEnter({ isComposing: true })).toBe(true);
      expect(await pressEnter({ keyCode: 229 })).toBe(true);
      expect(await pressEnter({ repeat: true })).toBe(false);
      expect(startHerdrAgent).not.toHaveBeenCalled();
      expect(await pressEnter()).toBe(false);
    }
    expect(ensureHerdrWorkspace).toHaveBeenCalledExactlyOnceWith(
      "default",
      project.id,
      project.path,
    );
    expect(startHerdrAgent).toHaveBeenCalledExactlyOnceWith(
      target,
      expect.objectContaining({
        kind: "claude",
        direction: "tab",
        include_launch_command: true,
        prompt: finalPrompt,
      }),
      expect.any(Function),
    );
    if (settingsBusy) {
      expect(panel.textContent).toContain("Agent 启动设置暂时被占用");
      expect(sendButton.disabled).toBe(false);
      expect(composer.value).toBe(submittedText);
      expect(panel.querySelector('button[aria-label="打开终端"]')).toBeNull();
      return;
    }
    expect(sendButton.disabled).toBe(true);
    const composerBar = panel.querySelector("form")?.previousElementSibling;
    expect(composerBar?.contains(button("打开终端"))).toBe(true);
    expect(composerBar?.contains(workspaceSelect)).toBe(true);
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
    if (warning) {
      expect(panel.textContent).toContain(warning);
      expect(composer.value).toBe(submittedText);
      expect(attach.checked).toBe(true);
      expect(submitted).not.toHaveBeenCalled();
      return;
    }
    expect(panel.textContent).not.toContain("已提交给 Agent");
    expect(submitted).toHaveBeenCalledExactlyOnceWith("已提交给 Agent");
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    await act(async () => button("打开终端").focus());
    expect(document.querySelector('[role="tooltip"] code')?.textContent).toBe(
      "'/tools/claude-wrapper' '--model' 'example' '--'",
    );
    expect(
      document.querySelector('[role="tooltip"]')?.textContent,
    ).not.toContain(submittedText);
    await act(async () => button("打开终端").blur());
    expect(composer.value).toBe("");
    expect(panel.querySelector('input[type="checkbox"]')).toBeNull();
    expect(panel.textContent).not.toContain("failed-run");
    expect(panel.querySelector('button[aria-label="清空上下文"]')).toBeNull();
    expect(agent.value).toBe("claude");
    await input("给 Agent 的请求", "继续核对当前项目");
    expect(sendButton.disabled).toBe(false);
    await act(async () =>
      container.querySelector<HTMLAnchorElement>('a[href="/example"]')?.click(),
    );
    expect(panel.textContent).not.toContain("failed-run");
    await refreshAgentContext();
    expect(panel.textContent).toContain("example-42");
    expect(submitted).toHaveBeenLastCalledWith("已获取当前上下文");
    expect(panel.textContent).not.toContain("failed-run");
    expect(panel.textContent).not.toContain("launcher connection failed");
    expect(composer.value).toBe("继续核对当前项目");
    await click("清空上下文");
    expect(panel.textContent).not.toContain("example-42");
    expect(panel.querySelector("details pre")?.textContent).toBe(
      "继续核对当前项目",
    );
    expect(composer.value).toBe("继续核对当前项目");
    await refreshAgentContext();
    const nextPanel = container.querySelector("aside")!;
    expect(nextPanel.textContent).toContain("example-42");
    expect(nextPanel.textContent).not.toContain("failed-run");
    expect(startHerdrAgent).toHaveBeenCalledTimes(1);
  },
);

it("continues the side panel conversation and starts a new one after the original closes", async () => {
  const project = makeProject();
  visibleProjects = [project];
  const workspaceTarget = {
    session: "default",
    workspace_id: "workspace",
    pane_id: "hc:shell",
    terminal_id: "hc:shell-instance",
    revision: 0,
    agent_session: null,
  };
  const agentTarget = {
    ...workspaceTarget,
    pane_id: "hc:sidebar-agent",
    terminal_id: "hc:agent-instance",
  };
  const pane = {
    workspace_id: "workspace",
    pane_id: agentTarget.pane_id,
    terminal_id: agentTarget.terminal_id,
    revision: 7,
    agent_session: { app: "codex", identity: "agent-instance" },
    cwd: project.path,
    tab_id: "sidebar-tab",
    agent: "codex",
    agent_status: "working",
    focused: false,
    name: null,
  };
  const snapshot = { version: "herdr-core", workspaces: [], tabs: [] };
  vi.mocked(getHerdrInventory).mockResolvedValue({
    installed: true,
    core_installed: true,
    sessions: [],
  });
  vi.mocked(ensureHerdrWorkspace).mockResolvedValue({
    project_id: project.id,
    path: project.path,
    target: workspaceTarget,
  });
  vi.mocked(startHerdrAgent).mockResolvedValue({
    target: agentTarget,
    warning: null,
  });
  vi.mocked(runHerdrAction).mockResolvedValue({ output: null, target: null });
  const renderWindow = (key: string) =>
    act(async () =>
      root.render(
        <MemoryRouter key={key} initialEntries={["/example"]}>
          <WorkspaceFilesContext.Provider
            value={{
              checkout: { projectId: project.id, worktreePath: project.path },
              files: {},
              setFiles: vi.fn(),
              setCheckout: vi.fn(),
            }}
          >
            <DiagnosisWorkbench />
          </WorkspaceFilesContext.Provider>
        </MemoryRouter>,
      ),
    );
  await renderWindow("initial");
  await click("Agent 侧栏");
  await input("给 Agent 的请求", "检查执行结果");
  await click("发送给 Agent");
  expect(startHerdrAgent).toHaveBeenCalledTimes(1);

  // The WebView can be recreated while the Core terminal remains alive.
  await renderWindow("reloaded");
  await click("Agent 侧栏");
  expect(getHerdrSnapshot).not.toHaveBeenCalled();
  expect(runHerdrAction).not.toHaveBeenCalled();
  await refreshAgentContext();
  await click("清空上下文");
  await input("给 Agent 的请求", "继续调查");
  vi.mocked(getHerdrSnapshot).mockResolvedValueOnce({
    ...snapshot,
    panes: [{ ...pane, agent_status: "blocked" }],
    agents: [],
  });
  await click("发送给 Agent");
  expect(container.querySelector("aside textarea")).toHaveProperty(
    "value",
    "继续调查",
  );
  expect(button("打开终端")).toBeDefined();
  expect(container.textContent).toContain("Agent 等待输入");
  vi.mocked(getHerdrSnapshot).mockResolvedValueOnce({
    ...snapshot,
    panes: [{ ...pane, attention_kind: "permission" }],
    agents: [],
  });
  await click("发送给 Agent");
  expect(container.textContent).toContain("Agent 等待审批");
  vi.mocked(getHerdrSnapshot).mockResolvedValueOnce({
    ...snapshot,
    panes: [{ ...pane, cwd: "/other" }],
    agents: [],
  });
  await click("发送给 Agent");
  expect(container.textContent).toContain("核对项目和 Agent");
  expect(runHerdrAction).not.toHaveBeenCalled();
  expect(startHerdrAgent).toHaveBeenCalledTimes(1);

  vi.mocked(getHerdrSnapshot).mockResolvedValueOnce({
    ...snapshot,
    panes: [pane],
    agents: [pane],
  });
  await click("发送给 Agent");
  expect(runHerdrAction).toHaveBeenCalledExactlyOnceWith(
    {
      ...agentTarget,
      revision: pane.revision,
      agent_session: pane.agent_session,
    },
    "continue_prompt",
    "继续调查",
  );
  expect(ensureHerdrWorkspace).toHaveBeenCalledTimes(1);
  expect(startHerdrAgent).toHaveBeenCalledTimes(1);

  vi.mocked(getHerdrSnapshot).mockResolvedValueOnce({
    ...snapshot,
    panes: [],
    agents: [],
  });
  await input("给 Agent 的请求", "重新检查");
  await click("发送给 Agent");
  expect(startHerdrAgent).toHaveBeenLastCalledWith(
    workspaceTarget,
    expect.objectContaining({ prompt: "重新检查" }),
    expect.any(Function),
  );
  expect(startHerdrAgent).toHaveBeenCalledTimes(2);
  expect(runHerdrAction).toHaveBeenCalledTimes(1);

  vi.mocked(getHerdrSnapshot).mockResolvedValueOnce({
    ...snapshot,
    panes: [pane],
    agents: [pane],
  });
  vi.mocked(runHerdrAction).mockRejectedValueOnce(new Error("投递结果未知"));
  await input("给 Agent 的请求", "核对补充结果");
  await click("发送给 Agent");
  expect(container.querySelector("aside textarea")).toHaveProperty(
    "value",
    "核对补充结果",
  );
  expect(button("发送给 Agent").disabled).toBe(true);
  expect(startHerdrAgent).toHaveBeenCalledTimes(2);
});

it.each([undefined, "/workspace/task-scripts"])(
  "opens the actual task directory in an independent workspace (%s)",
  async (script_dir) => {
    vi.mocked(api.getAutomationOverview).mockResolvedValue({
      tasks: [
        {
          ...hermes,
          definition: {
            ...hermes.definition!,
            script_dir,
            workdir: "/workspace/legacy-scripts",
            files: [],
          },
        },
      ],
      issues: [],
      hermes_installed: true,
    });
    await render("/automation?task=" + encodeURIComponent(hermes.id));
    await ariaClick("查看源码");
    expect(api.openWorkspaceWindow).toHaveBeenLastCalledWith(
      script_dir ?? "/workspace/legacy-scripts",
    );
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(api.saveAutomation).not.toHaveBeenCalled();
    expect(api.runAutomation).not.toHaveBeenCalled();
  },
);

it("omits task source when no local directory is available", async () => {
  await render("/automation?task=" + encodeURIComponent(native.id));
  expect(container.querySelector('button[aria-label="查看源码"]')).toBeNull();
});

it("shows explicit, default and native Agents with a placeholder for command tasks", async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.mocked(api.getAgentLaunchPlan).mockResolvedValue({
    key: "claude_code",
    kind: "claude",
    program: "/opt/claude",
    arguments: ["--verbose"],
  });
  const systemTask = (kind: string): api.AutomationTask => ({
    ...native,
    id: kind,
    name: kind,
    origin: "agent_hub",
    definition: {
      name: kind,
      provider: "system",
      content: "run",
      workdir: null,
      schedule: { kind: "manual" },
      enabled: true,
      files: [
        {
          path: "config/agent.json",
          content: JSON.stringify({
            runner: { kind, session: "default", title: "Review" },
            launch: { arguments: ["--name", "task name"], scheme_id: "custom" },
            execution: { wait_timeout_seconds: 300 },
          }),
        },
      ],
    },
  });
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [
      systemTask("claude"),
      systemTask("default"),
      { ...hermes, origin: "agent_hub" },
      { ...native, origin: "agent_hub" },
    ],
    issues: [],
    hermes_installed: true,
  });
  await render();
  const headers = [...container.querySelectorAll("thead th")];
  const agentIndex = headers.findIndex(
    (header) => header.textContent === "Agent",
  );
  expect(agentIndex).toBeGreaterThan(0);
  const cells = [...container.querySelectorAll("tbody tr")].map((row) =>
    row.children.item(agentIndex)!,
  );
  const agents = cells.map((cell) => cell.textContent);
  expect(agents).toHaveLength(4);
  expect(agents).toEqual(
    expect.arrayContaining(["Claude Code", "Codex", "Hermes Agent", "—"]),
  );
  for (const [name, key] of [
    ["Claude Code", "claude_code"],
    ["Codex", "codex"],
    ["Hermes Agent", "hermes"],
  ]) {
    const cell = cells.find((cell) => cell.textContent === name);
    expect(cell?.querySelector("img")?.getAttribute("src")).toBe(
      getAgentIconSrc(key),
    );
  }
  expect(
    cells.find((cell) => cell.textContent === "—")?.querySelector("img"),
  ).toBeNull();
  expect(
    readAutomationOverviewSummary("zh")?.tasks.find(
      (task) => task.id === "claude",
    )?.agent_kind,
  ).toBe("claude");
  expect(api.getAgentLaunchPlan).not.toHaveBeenCalled();
  const trigger = cells
    .find((cell) => cell.textContent === "Claude Code")!
    .querySelector("button")!;
  await act(async () =>
    trigger.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })),
  );
  expect(api.getAgentLaunchPlan).toHaveBeenCalledWith("claude", "custom");
  expect(document.querySelector('[role="tooltip"] code')?.textContent).toBe(
    "'/opt/claude' '--verbose' '--name' 'task name'",
  );
});

it("hides built-in maintenance by default and reveals it with a filter switch", async () => {
  const builtin = {
    ...native,
    id: "launchd:maintenance",
    name: "com.apple.maintenance",
    source: "launchd" as const,
    is_builtin: true,
  };
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [native, hermes, builtin],
    issues: [],
    hermes_installed: true,
  });
  await render();
  await select("任务创建者", "all");
  const toggle = container.querySelector<HTMLButtonElement>(
    '[role="switch"][aria-label="隐藏系统内置任务"]',
  )!;
  expect(toggle.getAttribute("aria-checked")).toBe("true");
  expect(container.querySelectorAll("tbody tr")).toHaveLength(2);
  expect(container.textContent).toContain("已隐藏 1 个系统内置任务");
  await act(async () => toggle.click());
  expect(container.querySelectorAll("tbody tr")).toHaveLength(3);
  expect(container.querySelector("tbody")?.textContent).toContain(
    "com.apple.maintenance",
  );
  await act(async () => toggle.click());
  expect(container.querySelectorAll("tbody tr")).toHaveLength(2);
  await chooseSource("hermes");
  expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
  expect(container.textContent).not.toContain("已隐藏");
  await click("刷新");
  expect(toggle.getAttribute("aria-checked")).toBe("true");
});

it("explains an empty filtered list when only built-in tasks exist", async () => {
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [{ ...native, is_builtin: true }],
    issues: [],
    hermes_installed: false,
  });
  await render();
  await select("任务创建者", "all");
  expect(container.textContent).toContain("已隐藏 1 个系统内置任务");
  expect(container.textContent).toContain("没有符合筛选条件的任务");
  expect(container.textContent).not.toContain("未发现自动化任务");
});

it("lists tasks in the persisted order with their descriptions", async () => {
  vi.mocked(api.getSettings).mockImplementation((key) =>
    Promise.resolve(
      key === "automation_task_order" ? JSON.stringify([hermes.id]) : null,
    ),
  );
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [
      {
        ...native,
        definition: {
          name: native.name,
          description: "每天备份工作区",
          provider: "system",
          content: "/bin/backup",
          workdir: null,
          schedule: { kind: "manual" },
          enabled: false,
        },
      },
      hermes,
    ],
    issues: [],
    hermes_installed: true,
  });
  await render();
  await select("任务创建者", "all");
  const rows = [...container.querySelectorAll("tbody tr")];
  expect(
    rows.map((row) =>
      row
        .querySelector("[data-automation-id]")
        ?.getAttribute("data-automation-id"),
    ),
  ).toEqual([hermes.id, native.id]);
  expect(rows[1]?.textContent).toContain("每天备份工作区");
  expect(container.querySelectorAll("[data-automation-drag]")).toHaveLength(2);
});

it("shows a friendly name in the list and keeps searchable identifiers in details", async () => {
  const task: api.AutomationTask = {
    ...native,
    id: "launchd:updater",
    source: "launchd",
    name: "Demo Updater",
    identifier: "org.example.DemoUpdater.wake",
    bundle_id: "org.example.DemoUpdater",
    icon: "data:image/png;base64,aWNvbg==",
  };
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [task],
    issues: [],
    hermes_installed: false,
  });
  await render();
  await select("任务创建者", "all");
  expect(container.querySelector("tbody")?.textContent).toContain(
    "Demo Updater",
  );
  expect(container.querySelector("tbody")?.textContent).not.toContain(
    "org.example",
  );
  const search = container.querySelector("input")!;
  expect(container.querySelector("tbody img")?.getAttribute("src")).toBe(
    task.icon,
  );
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(search, task.identifier);
    search.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
  await click("Demo Updater");
  expect(container.querySelector("h1")?.textContent).toBe(task.name);
  await click("技术信息");
  expect(container.textContent).toContain(`任务标识${task.identifier}`);
  expect(container.textContent).toContain(`Bundle ID${task.bundle_id}`);
  expect(container.querySelector("img")?.getAttribute("src")).toBe(task.icon);
  expect(container.querySelector('[role="dialog"]')).toBeNull();
});

it("starts across projects and keeps a manual selection on refresh and checkout changes", async () => {
  const first = { ...makeProject(), path: "/one/app" };
  const second = { ...first, id: "second", path: "/two/app" };
  visibleProjects = [first, second];
  vi.mocked(api.getProjectMetadata).mockResolvedValue(visibleProjects);
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [
      { ...native, origin: "agent_hub", project: "/two/app/" },
      { ...hermes, origin: "agent_hub", project: null },
    ],
    issues: [],
    hermes_installed: true,
  });
  const showProject = async (project: api.Project) =>
    act(async () =>
      root.render(
        <MemoryRouter initialEntries={["/automation"]}>
          <WorkspaceFilesContext.Provider
            value={{
              checkout: { projectId: project.id, worktreePath: "/checkout" },
              files: {},
              setFiles: vi.fn(),
              setCheckout: vi.fn(),
            }}
          >
            <Automation />
          </WorkspaceFilesContext.Provider>
        </MemoryRouter>,
      ),
    );
  await showProject(second);
  expect(api.getProjects).not.toHaveBeenCalled();
  const filter = container.querySelector<HTMLSelectElement>(
    'select[aria-label="任务项目"]',
  )!;
  expect(filter.value).toBe("all");
  expect(container.querySelectorAll("tbody tr")).toHaveLength(2);
  await select("任务项目", "path:/two/app");
  await click("刷新");
  expect(filter.value).toBe("path:/two/app");
  expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
  await showProject(first);
  expect(filter.value).toBe("path:/two/app");
  expect(container.querySelector("tbody")?.textContent).toContain(native.name);
});

it("filters by project path alongside source and counts only matching hidden tasks", async () => {
  vi.mocked(api.getProjectMetadata).mockResolvedValue([
    { ...makeProject(), path: "/one/app", name: "Portal" },
  ]);
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [
      { ...native, project: "/one/app/", origin: "agent_hub" },
      { ...hermes, project: "/two/app" },
      { ...native, id: "local", name: "本机维护", project: null },
      { ...native, id: "builtin", project: "/tools", is_builtin: true },
      { ...native, id: "hidden", project: "/one/app", is_builtin: true },
    ],
    issues: [],
    hermes_installed: true,
  });
  await render();
  const projectHeader = container.querySelector(
    'thead th[aria-label="项目工作区"]',
  )!;
  const trigger = projectHeader.querySelector('button[aria-label="任务项目"]')!;
  expect(trigger.textContent).toBe("全部项目");
  const labels = () =>
    Array.from(
      projectHeader.querySelectorAll("select option"),
      (option) => option.textContent,
    );
  expect(labels()).toEqual(["全部项目", "Portal"]);
  await select("任务创建者", "all");
  expect(labels()).toEqual(["全部项目", "—", "app", "Portal"]);
  await input(i18n.t("automation.search"), "本机维护");
  expect(labels()).toEqual(["全部项目", "—"]);
  await input(i18n.t("automation.search"), "");
  await select("任务项目", "path:/one/app");
  expect(trigger.textContent).toBe("Portal");
  expect(container.textContent).toContain("显示 1 个任务");
  expect(container.textContent).toContain("已隐藏 1 个系统内置任务");
  expect(container.querySelector("tbody")?.textContent).toContain("系统备份");
  await chooseSource("hermes");
  expect(labels()).toEqual(["全部项目", "app"]);
  expect(trigger.textContent).toBe("全部项目");
  await select("任务项目", "path:/two/app");
  expect(container.querySelector("tbody")?.textContent).toContain("仓库审计");
  await chooseSource("all");
  expect(labels()).toEqual(["全部项目", "—", "app", "Portal"]);
  await select("任务项目", "none");
  expect(trigger.textContent).toBe("—");
  expect(container.querySelector("tbody td:nth-child(3)")?.textContent).toBe(
    trigger.textContent,
  );
  expect(container.querySelector("tbody")?.textContent).toContain("本机维护");
  expect(container.textContent).not.toContain("已隐藏");
  await select("任务项目", "all");
  expect(trigger.textContent).toBe("全部项目");
  expect(container.querySelectorAll("tbody tr")).toHaveLength(3);
});

it("distinguishes same-named projects and clears a vanished selection on refresh", async () => {
  const first = { ...native, project: "/one/app" };
  const second = { ...hermes, project: "/two/app" };
  const overview = {
    tasks: [first, second],
    issues: [],
    hermes_installed: true,
  };
  vi.mocked(api.getAutomationOverview).mockResolvedValue(overview);
  await render();
  await select("任务创建者", "all");
  const filter = container.querySelector<HTMLSelectElement>(
    'select[aria-label="任务项目"]',
  )!;
  expect(Array.from(filter.options, (option) => option.textContent)).toEqual([
    "全部项目",
    "app (/one/app)",
    "app (/two/app)",
  ]);
  await select("任务项目", "path:/one/app");
  expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
  vi.mocked(api.getAutomationOverview).mockResolvedValueOnce({
    ...overview,
    tasks: [second],
  });
  await click("刷新");
  expect(filter.value).toBe("all");
  await click("刷新");
  expect(container.querySelectorAll("tbody tr")).toHaveLength(2);
});

it("aggregates system and Hermes tasks and filters by source and status", async () => {
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [native, pausedHermes],
    issues: [],
    hermes_installed: true,
  });
  await render();
  await select("任务创建者", "all");
  expect(button("任务状态").textContent).toBe("隐藏已停用");
  expect(container.querySelector("tbody")?.textContent).toContain(native.name);
  expect(container.querySelector("tbody")?.textContent).not.toContain(
    hermes.name,
  );
  await select("任务状态", "all");
  expect(api.getAutomationOverview).toHaveBeenCalledOnce();
  expect(api.getAutomationOverview).toHaveBeenCalledWith("zh");
  expect(container.querySelectorAll("tbody tr")).toHaveLength(2);
  await chooseSource("hermes");
  expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
  expect(container.querySelector("tbody")?.textContent).toContain("仓库审计");
  await chooseSource("system");
  expect(container.querySelector("tbody")?.textContent).toContain("系统备份");
  const statusTrigger = container.querySelector(
    'thead th[aria-label="状态"] button[aria-label="任务状态"]',
  );
  expect(statusTrigger?.textContent).toBe("状态");
  await select("任务状态", "paused");
  expect(statusTrigger?.textContent).toBe("已停用");
  expect(container.textContent).toContain("没有符合筛选条件的任务");
  await chooseSource("all");
  expect(container.textContent).toContain("显示 1 个任务");
  expect(container.querySelector("tbody")?.textContent).toContain("仓库审计");
  await select("任务状态", "all");
  expect(statusTrigger?.textContent).toBe("状态");
  expect(container.querySelectorAll("tbody tr")).toHaveLength(2);
});

it("opens a task when clicking its row while keeping row actions independent", async () => {
  await render();
  await select("任务创建者", "all");
  const row = container.querySelector("tbody tr")!;
  const projectCell = row.querySelectorAll("td")[2];
  await act(async () => projectCell.click());
  expect(container.querySelector("h1")?.textContent).toBe(native.name);

  await ariaClick("返回自动化列表");
  await select("任务创建者", "all");
  const action = container.querySelector<HTMLButtonElement>(
    '[aria-label="立即运行 仓库审计"]',
  )!;
  await act(async () => action.click());
  expect(container.querySelector("h1")?.textContent).not.toBe(hermes.name);
});

it("hides the Hermes entry unless executable installation evidence is present", async () => {
  vi.mocked(api.getToolStatus).mockResolvedValue(
    localTools.filter((tool) => tool.key !== "hermes"),
  );
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [native],
    issues: [],
    hermes_installed: false,
  });
  await render();
  expect(
    [...container.querySelectorAll('select[aria-label="任务来源"] option')].map(
      (node) => node.textContent,
    ),
  ).toEqual(["全部调度器", "系统任务"]);
  await click("新建自动化");
  expect(
    [
      ...container.querySelectorAll(
        'select[aria-label="智能体（可选）"] option',
      ),
    ].map((node) => node.textContent),
  ).toEqual(["不使用智能体", "Claude Code", "Codex", "OpenCode"]);
});

it("shows a persisted list before loading completes without restoring task actions or incomplete details", async () => {
  const task: api.AutomationTask = { ...hermes, origin: "agent_hub" };
  const data = { tasks: [task], issues: [], hermes_installed: true };
  saveAutomationOverviewSummary("zh", data);
  let complete!: (value: api.AutomationOverview) => void;
  vi.mocked(api.getAutomationOverview).mockReturnValueOnce(
    new Promise((resolve) => {
      complete = resolve;
    }),
  );
  await render();
  expect(container.textContent).toContain("显示上次读取的任务列表");
  expect(
    container.querySelector('button[data-automation-id="hermes:audit"]')
      ?.textContent,
  ).toContain(task.name);
  expect(
    container.querySelector('button[aria-label="立即运行 仓库审计"]'),
  ).toBeNull();
  await ariaClick("查看 仓库审计");
  expect(container.querySelector('button[aria-label="编辑自动化"]')).toBeNull();
  expect(api.runAutomation).not.toHaveBeenCalled();
  await act(async () => complete(data));
  expect(
    container.querySelector('button[aria-label="编辑自动化"]'),
  ).not.toBeNull();
  expect(container.textContent).not.toContain("显示上次读取的任务列表");
});

it("shows source failures alongside available tasks and refreshes the catalog", async () => {
  vi.mocked(api.getAutomationOverview).mockResolvedValueOnce({
    tasks: [native],
    issues: [{ source: "hermes", message: "invalid JSON" }],
    hermes_installed: true,
  });
  await render();
  await select("任务创建者", "all");
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    "invalid JSON",
  );
  expect(container.querySelector("tbody")?.textContent).toContain("系统备份");
  await click("刷新");
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(container.querySelectorAll("tbody tr")).toHaveLength(2);
});

it("opens Orca-style prompt and schedule details with unknown execution data", async () => {
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [native, pausedHermes],
    issues: [],
    hermes_installed: true,
  });
  await render();
  await select("任务状态", "all");
  await select("任务创建者", "all");
  await click("仓库审计");
  expect(container.querySelector("h1")?.textContent).toBe(hermes.name);
  const overview = container.querySelector('[role="tabpanel"]')!;
  expect(overview.textContent).toContain(hermes.prompt);
  expect(overview.textContent).toContain("下次运行已停用");
  expect(
    container.querySelector('[aria-label="立即运行 仓库审计"]'),
  ).not.toBeNull();
  await click("技术信息");
  expect(container.textContent).toContain(hermes.location);
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>('[aria-label="返回自动化列表"]')!
      .click(),
  );
  expect(container.querySelectorAll("tbody tr")).toHaveLength(2);
  expect(document.activeElement?.textContent).toContain(hermes.name);
});

it("searches task content and preserves tasks when refresh fails", async () => {
  await render();
  await select("任务创建者", "all");
  const search = container.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(search, "依赖更新");
    search.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
  vi.mocked(api.getAutomationOverview).mockRejectedValueOnce(
    new Error("query failed"),
  );
  await click("刷新");
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    "query failed",
  );
  expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
});

it("provides retry after an initial read failure and shows an actual empty state", async () => {
  vi.mocked(api.getAutomationOverview).mockRejectedValueOnce(
    new Error("unavailable"),
  );
  await render();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    "unavailable",
  );
  expect(container.textContent).not.toContain("未发现自动化任务");
  vi.mocked(api.getAutomationOverview).mockResolvedValueOnce({
    tasks: [],
    issues: [],
    hermes_installed: false,
  });
  await click("刷新");
  expect(container.textContent).toContain("未发现自动化任务");
});

it("does not claim there are no tasks when every available source failed", async () => {
  vi.mocked(api.getAutomationOverview).mockResolvedValueOnce({
    tasks: [],
    issues: [{ source: "launchd", message: "permission denied" }],
    hermes_installed: false,
  });
  await render();
  expect(container.textContent).toContain("任务读取失败，请刷新重试");
  expect(container.textContent).not.toContain("未发现自动化任务");
});

it("falls back to a generic icon if an application icon cannot be decoded", async () => {
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [{ ...native, icon: "data:image/png;base64,broken" }],
    issues: [],
    hermes_installed: false,
  });
  await render();
  await select("任务创建者", "all");
  const image = container.querySelector("tbody img")!;
  await act(async () => image.dispatchEvent(new Event("error")));
  expect(container.querySelector("tbody img")).toBeNull();
  expect(container.querySelector("tbody")?.textContent).toContain(native.name);
});

it("reloads localized names and ignores the old language response", async () => {
  let finish!: (value: api.AutomationOverview) => void;
  vi.mocked(api.getAutomationOverview)
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    )
    .mockResolvedValueOnce({
      tasks: [{ ...native, name: "English application" }],
      issues: [],
      hermes_installed: false,
    });
  await render();
  await select("任务创建者", "all");
  await act(async () => {
    await i18n.changeLanguage("en");
    root.render(
      <StrictMode>
        <MemoryRouter initialEntries={["/automation"]}>
          <Automation />
        </MemoryRouter>
      </StrictMode>,
    );
  });
  expect(api.getAutomationOverview).toHaveBeenLastCalledWith("en");
  await act(async () =>
    finish({
      tasks: [{ ...native, name: "旧语言名称" }],
      issues: [],
      hermes_installed: false,
    }),
  );
  expect(container.querySelector("tbody")?.textContent).toContain(
    "English application",
  );
  expect(container.textContent).not.toContain("旧语言名称");
  await i18n.changeLanguage("zh");
});

async function select(label: string, value: string) {
  const node = container.querySelector<HTMLSelectElement>(
    `select[aria-label="${label}"]`,
  )!;
  await act(async () => {
    node.value = value;
    node.dispatchEvent(new Event("change", { bubbles: true }));
  });
}
async function chooseSource(value: "all" | "system" | "hermes") {
  await select("任务来源", value);
}
async function input(label: string, value: string) {
  const node = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    `input[aria-label="${label}"], textarea[aria-label="${label}"]`,
  )!;
  await act(async () => {
    const prototype =
      node instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(node, value);
    node.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
async function ariaClick(label: string) {
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!
      .click(),
  );
}

it("keeps list filters on return and supports direct task links and missing tasks", async () => {
  await render("/automation?task=missing");
  expect(container.textContent).toContain("任务已移除或当前不可用");
  await ariaClick("返回自动化列表");
  await select("任务创建者", "all");
  await chooseSource("hermes");
  await click(hermes.name);
  await ariaClick("返回自动化列表");
  expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
  expect(
    container.querySelector<HTMLSelectElement>('select[aria-label="任务来源"]')!
      .value,
  ).toBe("hermes");
});

it("defaults to AgentHub ownership and lets users reveal other creators", async () => {
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [
      { ...native, name: "AgentHub-looking external job" },
      { ...hermes, origin: "agent_hub" },
    ],
    issues: [],
    hermes_installed: true,
  });
  await render();
  expect(
    container.querySelector<HTMLSelectElement>(
      'select[aria-label="任务创建者"]',
    )!.value,
  ).toBe("agent_hub");
  expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
  expect(container.querySelector("tbody")?.textContent).toContain(hermes.name);
  expect(container.querySelector("tbody")?.textContent).not.toContain(
    "AgentHub-looking external job",
  );
  expect(container.querySelector("tbody")?.textContent).not.toContain(
    "AgentHub 创建",
  );
  await select("任务创建者", "all");
  expect(container.querySelectorAll("tbody tr")).toHaveLength(2);
  expect(container.querySelector("tbody")?.textContent).toContain(
    "AgentHub 创建",
  );
  await select("任务创建者", "external");
  expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
  await click("刷新");
  expect(
    container.querySelector<HTMLSelectElement>(
      'select[aria-label="任务创建者"]',
    )!.value,
  ).toBe("external");
  expect(container.querySelector("tbody")?.textContent).toContain(
    "AgentHub-looking external job",
  );
});

it("keeps the AgentHub default when only external tasks are available", async () => {
  await render();
  expect(
    container.querySelector<HTMLSelectElement>(
      'select[aria-label="任务创建者"]',
    )!.value,
  ).toBe("agent_hub");
  expect(container.querySelectorAll("tbody tr")).toHaveLength(0);
  expect(container.textContent).toContain("没有符合筛选条件的任务");
  await select("任务创建者", "all");
  expect(container.querySelectorAll("tbody tr")).toHaveLength(2);
});

it("assigns a paused mirror to this device from the task list", async () => {
  const task: api.AutomationTask = {
    ...pausedHermes,
    origin: "agent_hub",
    is_package: true,
    needs_assignment: true,
    can_run: false,
    revision: 7,
  };
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [task],
    issues: [],
    hermes_installed: true,
  });
  await render();
  await select("任务状态", "paused");
  await select("筛选执行设备", "unassigned");
  const row = container.querySelector("tbody tr")!;
  expect(row.textContent).toContain("选择执行设备");
  expect(row.textContent).toContain("多台设备可见");
  await select("切换「仓库审计」的执行设备", "local");
  expect(api.saveAutomation).toHaveBeenCalledWith(task.id, 7, {
    ...task.definition,
    sync_scope: "shared",
    enabled: false,
  });
  expect(
    container.querySelector<HTMLSelectElement>(
      'select[aria-label="筛选执行设备"]',
    )?.value,
  ).toBe("all");
});

it("rebinds a project in the list and requires confirmation before handing off a task", async () => {
  const peer = { id: "device-b", name: "Studio", generation: 0 };
  const task: api.AutomationTask = {
    ...hermes,
    origin: "agent_hub",
    is_package: true,
    revision: 7,
    project: "/old",
    definition: {
      ...hermes.definition!,
      workdir: "/old",
      sync_scope: "backup",
    },
  };
  vi.mocked(api.getProjectMetadata).mockResolvedValue([
    { ...makeProject(), name: "Website", path: "/web" },
  ]);
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    local_device_name: "Laptop",
    execution_devices: [peer],
    hermes_installed: true,
    issues: [],
    tasks: [
      task,
      {
        ...task,
        id: "remote",
        name: "远端计划",
        status: "read_only",
        can_run: false,
        can_edit: false,
        definition: {
          ...task.definition!,
          sync_scope: "shared",
          execution_device: peer,
        },
      },
    ],
  });
  await render();
  await input(i18n.t("automation.search"), "Laptop");
  expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
  expect(container.querySelector("tbody")?.textContent).toContain(
    "本机 · Laptop",
  );
  await input(i18n.t("automation.search"), "");
  await select("筛选执行设备", peer.id);
  expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
  expect(container.querySelector("tbody")?.textContent).toContain("只读");
  expect(container.querySelector("tbody select")).toBeNull();
  await select("筛选执行设备", "all");
  await select("切换「仓库审计」的项目", "/web");
  expect(api.saveAutomation).toHaveBeenCalledWith(task.id, 7, {
    ...task.definition,
    workdir: "/web",
  });
  await select("切换「仓库审计」的执行设备", peer.id);
  expect(api.saveAutomation).toHaveBeenCalledTimes(1);
  const confirm = Array.from(
    document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button'),
  ).find((button) => button.textContent === "确认切换")!;
  vi.mocked(api.saveAutomation).mockRejectedValueOnce(new Error("offline"));
  await act(async () => confirm.click());
  expect(confirm.isConnected).toBe(true);
  await act(async () => confirm.click());
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  expect(api.saveAutomation).toHaveBeenLastCalledWith(
    task.id,
    7,
    expect.objectContaining({
      execution_device: peer,
      sync_scope: "shared",
      enabled: false,
    }),
  );
  expect(container.querySelector("h1")?.textContent).not.toBe(task.name);
});

it("joins the entire fleet by registered ID only and keeps unavailable hosts visible", async () => {
  const peer = { id: "registered", name: "old", generation: 0 };
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [],
    issues: [],
    hermes_installed: true,
    execution_devices: [peer],
  });
  const machine = {
    local: false,
    os: "macOS",
    connection: "online",
    name: "old",
  };
  await render("/automation", [
    {
      ...machine,
      id: "remote:a",
      automation_device_id: peer.id,
      hostname: "runner.local",
    },
    { ...machine, id: "remote:b" },
    { ...machine, id: "remote:c", name: "win", os: "Windows" },
    { ...machine, id: "remote:d", name: "studio", connection: "offline" },
  ]);
  await click("新建自动化");
  await select("同步范围", "shared");
  const menu = container.querySelector<HTMLSelectElement>(
    'select[aria-label="执行设备"]',
  )!;
  expect(Array.from(menu.options, (o) => [o.text, o.disabled])).toEqual([
    ["本机", false],
    ["runner", false],
    ["old · 待同步", true],
    ["win · Shell 不兼容", true],
    ["studio · 离线，未确认", true],
  ]);
  expect(menu.options[1].value).toBe(peer.id);
});

it("assigns a shared task to one peer and leaves it paused until reviewed there", async () => {
  const peer = { id: "device-b", name: "Studio", generation: 0 };
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [],
    issues: [],
    hermes_installed: false,
    local_device_name: "Laptop.local",
    execution_devices: [
      peer,
      { ...peer, id: "123456-a", name: "Runner.local" },
      { ...peer, id: "abcdef-b", name: "Runner" },
    ],
  });
  await render();
  await click("新建自动化");
  await input("名称", "指定设备");
  await input("执行命令", "printf test");
  await select("同步范围", "shared");
  const devices = container.querySelector<HTMLSelectElement>(
    'select[aria-label="执行设备"]',
  )!;
  expect(Array.from(devices.options, (option) => option.text)).toEqual([
    "本机 · Laptop",
    "Studio",
    "Runner · 123456",
    "Runner · abcdef",
  ]);
  await select("执行设备", peer.id);
  expect(container.querySelector("form")?.textContent).toContain(
    "请在 Studio 上确认",
  );
  await click("创建");
  expect(api.saveAutomation).toHaveBeenCalledWith(
    null,
    null,
    expect.objectContaining({
      sync_scope: "shared",
      execution_device: peer,
      enabled: false,
    }),
  );
});

it("lets a new task stay local without changing its schedule", async () => {
  await render();
  await click("新建自动化");
  expect(container.querySelector("form")?.textContent).toContain("云端备份");
  await input("名称", "本机清理");
  await input("执行命令", "printf test");
  await select("同步范围", "local");
  expect(container.querySelector("form")?.textContent).toContain(
    "不上传任务定义",
  );
  await click("创建");
  expect(api.saveAutomation).toHaveBeenCalledWith(
    null,
    null,
    expect.objectContaining({
      sync_scope: "local",
      enabled: true,
      schedule: expect.objectContaining({ kind: "daily" }),
    }),
  );
});

it("creates a manual command task with the shared DTO without running it on save", async () => {
  await render();
  await click("新建自动化");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("名称");
  expect(
    container.querySelector<HTMLInputElement>('[aria-label="任务版本"]')?.value,
  ).toBe("1.0.0");
  await input("任务版本", "1.2.0");
  await input("名称", "手动检查");
  await input("执行命令", "printf test");
  await select("日程", "manual");
  await act(async () => {
    container
      .querySelector<HTMLButtonElement>('button[type="submit"]')!
      .click();
  });
  expect(api.saveAutomation).toHaveBeenCalledWith(null, null, {
    sync_scope: "backup",
    package_options: { version: "1.2.0", dependencies: [], hermes: null },
    name: "手动检查",
    script_dir: null,
    provider: "system",
    content: "printf test",
    workdir: null,
    schedule: { kind: "manual" },
    enabled: true,
  });
  expect(api.runAutomation).not.toHaveBeenCalled();
  expect(container.querySelector('[role="dialog"]')).toBeNull();
});

it("chooses a working directory, opens it in VS Code and saves the selected path", async () => {
  vi.mocked(open).mockResolvedValue("/workspace/清理缓存 #demo");
  await render();
  await click("新建自动化");
  expect(
    container.querySelector<HTMLButtonElement>('[aria-label="VS Code 打开"]')!
      .disabled,
  ).toBe(true);
  await ariaClick("选择项目工作区目录");
  expect(open).toHaveBeenCalledWith({
    directory: true,
    multiple: false,
    title: "选择项目工作区目录",
  });
  expect(
    container.querySelector<HTMLInputElement>(
      'select[aria-label="项目工作区"]',
    )!.value,
  ).toBe("/workspace/清理缓存 #demo");
  await ariaClick("VS Code 打开");
  expect(openDirectoryInVscode).toHaveBeenCalledWith(
    "/workspace/清理缓存 #demo",
  );
  expect(api.saveAutomation).not.toHaveBeenCalled();
  expect(api.runAutomation).not.toHaveBeenCalled();
  await input("名称", "检查");
  await input("执行命令", "exit 0");
  await act(async () =>
    container
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  expect(api.saveAutomation).toHaveBeenCalledWith(
    null,
    null,
    expect.objectContaining({ workdir: "/workspace/清理缓存 #demo" }),
  );
});

it("selects a registered project without moving scripts and saves both directories", async () => {
  vi.mocked(api.getProjects).mockResolvedValue([
    {
      id: "review-project",
      name: "review-project",
      path: "/workspace/review-project",
      workspace_type: "project",
      linked_agent_name: null,
      supports_skill_toggle: true,
      sort_order: 0,
      skill_count: 0,
      created_at: 1,
      updated_at: 1,
      visited_at: null,
      sync_health: {
        in_sync: 0,
        project_newer: 0,
        center_newer: 0,
        diverged: 0,
        project_only: 0,
      },
    },
  ]);
  await render();
  await click("新建自动化");
  await input("名称", "Agent 巡检");
  await input("执行命令", "sh ./run.sh");
  await input("脚本目录", "/workspace/task-scripts");
  await select("项目工作区", "/workspace/review-project");
  expect(
    container.querySelector<HTMLInputElement>(
      'select[aria-label="项目工作区"]',
    )!.value,
  ).toBe("/workspace/review-project");
  expect(
    container.querySelector<HTMLInputElement>('[aria-label="脚本目录"]')!.value,
  ).toBe("/workspace/task-scripts");
  expect(
    container.querySelector('[aria-label="脚本目录"]')!.closest("details"),
  ).toBeNull();
  await ariaClick("在 VS Code 中打开脚本目录");
  expect(openDirectoryInVscode).toHaveBeenLastCalledWith(
    "/workspace/task-scripts",
  );
  await ariaClick("VS Code 打开");
  expect(openDirectoryInVscode).toHaveBeenLastCalledWith(
    "/workspace/review-project",
  );
  await act(async () =>
    container
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  expect(api.saveAutomation).toHaveBeenCalledWith(
    null,
    null,
    expect.objectContaining({
      script_dir: "/workspace/task-scripts",
      workdir: "/workspace/review-project",
    }),
  );
});

it.each([undefined, "/workspace/scripts"])(
  "opens saved script directories independently of project edits (%s)",
  async (script_dir) => {
    const task: api.AutomationTask = {
      ...native,
      origin: "agent_hub",
      can_edit: true,
      definition: {
        ...hermes.definition!,
        provider: "system",
        content: "sh './run.sh'",
        script_dir,
        workdir: "/workspace/legacy-scripts",
        files: [{ path: "scripts/run.sh", content: "echo check" }],
      },
    };
    vi.mocked(api.getAutomationOverview).mockResolvedValue({
      tasks: [task],
      issues: [],
      hermes_installed: false,
    });
    await render("/automation?task=" + encodeURIComponent(task.id));
    await click("编辑自动化");
    vi.mocked(open).mockResolvedValueOnce("/workspace/another-project");
    expect(container.textContent).not.toContain("从执行命令识别脚本目录");
    await ariaClick("选择项目工作区目录");
    vi.mocked(openDirectoryInVscode).mockRejectedValueOnce(
      new Error("VS Code unavailable"),
    );
    await ariaClick("在 VS Code 中打开脚本目录");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "VS Code unavailable",
    );
    await ariaClick("在 VS Code 中打开脚本目录");
    expect(openDirectoryInVscode).toHaveBeenLastCalledWith(
      script_dir ?? "/workspace/legacy-scripts",
    );
    expect(container.querySelector('[role="alert"]')).toBeNull();
    expect(api.saveAutomation).not.toHaveBeenCalled();
    expect(api.runAutomation).not.toHaveBeenCalled();
    await click("打开");
    await act(async () =>
      document
        .querySelector<HTMLButtonElement>('dialog [aria-label="VS Code 打开"]')!
        .click(),
    );
    expect(openFileInVscode).toHaveBeenLastCalledWith(
      script_dir ?? "/workspace/legacy-scripts",
      "scripts/run.sh",
    );
  },
);

it("shows the resolved concrete Agent for a legacy default task without offering a default option", async () => {
  const task: api.AutomationTask = {
    ...native,
    id: "agent-hub:default-agent",
    origin: "agent_hub",
    can_edit: true,
    can_run: true,
    definition: {
      ...hermes.definition!,
      provider: "system",
      name: "CLI 巡检",
      content: "sh './run.sh'",
      files: [
        { path: "prompts/prompt.md", content: "检查项目" },
        {
          path: "config/agent.json",
          content: JSON.stringify({
            runner: { kind: "default", session: "default", title: "巡检" },
            launch: { arguments: [] },
            execution: { wait_timeout_seconds: 1800 },
          }),
        },
      ],
    },
  };
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [task],
    issues: [],
    hermes_installed: false,
  });
  await render("/automation?task=" + encodeURIComponent(task.id));
  await click("编辑自动化");
  expect(
    container.querySelector<HTMLSelectElement>(
      'select[aria-label="智能体（可选）"]',
    )?.value,
  ).toBe("codex");
  expect(
    container.querySelector<HTMLSelectElement>(
      'select[aria-label="智能体（可选）"] option[value="default"]',
    ),
  ).toBeNull();
  expect(container.textContent).not.toContain("未安装或未启用");
});

it.each([
  { selection: null, expected: "default", unavailable: false },
  { selection: null, expected: "default", unavailable: true },
  { selection: "claude", expected: "claude", unavailable: false },
  { selection: "claude", expected: "claude", unavailable: true },
  { selection: "", expected: undefined, unavailable: true },
])(
  "saves a legacy default task as $expected after selecting $selection (settings unavailable: $unavailable)",
  async ({ selection, expected, unavailable }) => {
    let rejectSettings!: (error: Error) => void;
    if (unavailable) {
      vi.mocked(api.getAgentLaunchSettings).mockReturnValue(
        new Promise((_, reject) => {
          rejectSettings = reject;
        }),
      );
    }
    const task: api.AutomationTask = {
      ...native,
      id: "agent-hub:default-agent-save",
      origin: "agent_hub",
      can_edit: true,
      can_run: true,
      definition: {
        ...hermes.definition!,
        provider: "system",
        name: "CLI 巡检",
        content: "sh './run.sh'",
        files: [
          { path: "prompts/prompt.md", content: "检查项目" },
          {
            path: "config/agent.json",
            content: JSON.stringify({
              runner: { kind: "default", session: "default", title: "巡检" },
              launch: { arguments: [] },
              execution: { wait_timeout_seconds: 1800 },
            }),
          },
        ],
      },
    };
    vi.mocked(api.getAutomationOverview).mockResolvedValue({
      tasks: [task],
      issues: [],
      hermes_installed: false,
    });
    await render("/automation?task=" + encodeURIComponent(task.id));
    await click("编辑自动化");
    if (unavailable) {
      expect(button("智能体（可选）").textContent).toContain("加载中");
      await act(async () => rejectSettings(new Error("Settings unavailable")));
      expect(button("智能体（可选）").textContent).toContain(
        "无法解析默认 Agent",
      );
    }
    if (selection === null) {
      await input("名称", "更新后的巡检名称");
    }
    if (selection !== null) {
      await act(async () =>
        container
          .querySelector<HTMLButtonElement>(
            '[role="combobox"][aria-label="智能体（可选）"]',
          )!
          .click(),
      );
      await act(async () => {
        expect(
          document.querySelector('[role="listbox"]')?.textContent,
        ).not.toContain("无法解析默认 Agent");
        const option = [
          ...document.querySelectorAll<HTMLButtonElement>(
            '[role="listbox"] [role="option"]',
          ),
        ].find((node) =>
          node.textContent?.includes(
            selection === "" ? "不使用智能体" : "Claude Code",
          ),
        )!;
        option.click();
      });
    }
    if (selection === "") await input("执行命令", "printf test");
    await click("保存");
    const saved = vi.mocked(api.saveAutomation).mock.calls[0][2];
    const config = saved.files?.find((file) =>
      file.path.endsWith("agent.json"),
    );
    expect(config && JSON.parse(config.content).runner.kind).toBe(expected);
    if (selection === null) {
      expect(saved.name).toBe("更新后的巡检名称");
      expect(config?.content).toBe(
        task.definition?.files?.find((file) => file.path.endsWith("agent.json"))
          ?.content,
      );
    }
  },
);

it("edits an agent prompt directly in the unified layout with a one-line launcher", async () => {
  vi.mocked(api.getAutomationTemplates).mockResolvedValue({
    shell: "sh",
    templates: [
      {
        id: "agent-maintenance",
        title: "每小时维护检查（Herdr）",
        description: "Herdr 维护任务",
        draft: {
          name: "每小时维护检查（Herdr）",
          provider: "system",
          content: "sh './run.sh'",
          workdir: null,
          schedule: { kind: "hourly", minute: 15 },
          enabled: true,
          files: [
            {
              path: "agent-maintenance/prompt.md",
              content: "检查项目，只报告问题",
            },
            {
              path: "agent-maintenance/config/agent.json",
              content: JSON.stringify({
                runner: { kind: "codex", session: "default", title: "巡检" },
                launch: { arguments: ["--sandbox", "read-only"] },
                execution: { wait_timeout_seconds: 1800 },
              }),
            },
            { path: "run.sh", content: "python3 agent.py" },
          ],
        },
      },
    ],
  });
  await recommendationsAsBackups();
  await render();
  await openBackupRestore();
  await ariaClick("每小时维护检查（Herdr）");
  const advanced = Array.from(container.querySelectorAll("summary")).find(
    (summary) => summary.textContent === "高级设置",
  );
  expect(advanced?.closest("details")?.open).toBe(false);
  expect(advanced?.closest("details")?.textContent).toContain("自定义操作");
  const prompt =
    container.querySelector<HTMLTextAreaElement>('[aria-label="提示词"]')!;
  expect(prompt.value).toBe("检查项目，只报告问题");
  expect(
    container.querySelectorAll('[aria-label="agent-maintenance/prompt.md"]'),
  ).toHaveLength(0);
  expect(
    container.querySelector<HTMLTextAreaElement>('[aria-label="执行命令"]')!
      .rows,
  ).toBe(1);
  expect(
    container.querySelector('[aria-label="执行命令"]')!.closest("details"),
  ).toBeNull();
  await input("提示词", "");
  expect(button("创建").disabled).toBe(true);
  await input("提示词", "只检查失败的验证，保留所有文件。");
  await input("每小时的第几分钟", "27");
  await select("智能体（可选）", "claude");
  await act(async () =>
    container
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  const saved = vi.mocked(api.saveAutomation).mock.calls[0][2];
  expect(saved.content).toBe("sh './run.sh'");
  expect(saved.schedule).toEqual({ kind: "hourly", minute: 27 });
  expect(
    saved.files?.find((file) => file.path.endsWith("prompt.md"))?.content,
  ).toBe("只检查失败的验证，保留所有文件。");
  expect(
    JSON.parse(
      saved.files!.find((file) => file.path.endsWith("agent.json"))!.content,
    ),
  ).toEqual({
    runner: { kind: "claude", session: "default", title: "巡检" },
    launch: { arguments: [] },
    execution: { wait_timeout_seconds: 1800 },
  });
});

it("saves extra agent arguments from advanced settings and resets them when switching agents", async () => {
  await render();
  await click("新建自动化");
  await input("名称", "自定义巡检");
  await select("智能体（可选）", "claude");
  const argumentsField = container.querySelector<HTMLTextAreaElement>(
    '[aria-label="额外的智能体参数"]',
  )!;
  const agentGroup = argumentsField.closest("details")!.parentElement!;
  expect(
    agentGroup.contains(
      container.querySelector('select[aria-label="智能体（可选）"]'),
    ),
  ).toBe(true);
  expect(
    agentGroup.contains(
      container.querySelector('select[aria-label="项目工作区"]'),
    ),
  ).toBe(false);
  await input("额外的智能体参数", "--model another-model");
  await select("智能体（可选）", "codex");
  expect(
    container.querySelector<HTMLTextAreaElement>(
      '[aria-label="额外的智能体参数"]',
    )!.value,
  ).toBe("");
  await input(
    "额外的智能体参数",
    "-m model-id -c 'name=\"value with spaces\"'",
  );
  await input("Herdr 会话", "scheduled");
  await input("提示词", "检查项目，只报告问题。");
  await act(async () =>
    container
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  const saved = vi.mocked(api.saveAutomation).mock.calls[0][2];
  expect(
    JSON.parse(
      saved.files!.find((file) => file.path.endsWith("agent.json"))!.content,
    ),
  ).toEqual(
    expect.objectContaining({
      runner: expect.objectContaining({ kind: "codex", session: "scheduled" }),
      launch: { arguments: ["-m model-id -c 'name=\"value with spaces\"'"] },
    }),
  );
});

it("offers the same installed agents and order as the global workspace and preserves both inputs", async () => {
  localStorage.setItem(
    "agent-hub:tool-order",
    JSON.stringify(["opencode", "claude_code", "codex"]),
  );
  vi.mocked(api.getToolStatus).mockResolvedValue([
    ...localTools,
    {
      ...localTools[1],
      key: "gemini_cli",
      display_name: "Gemini CLI",
      installed: false,
    },
    { ...localTools[1], key: "windsurf", display_name: "Windsurf" },
  ]);
  await render();
  await click("新建自动化");
  expect(
    [
      ...container.querySelectorAll(
        'select[aria-label="智能体（可选）"] option',
      ),
    ].map((node) => node.textContent),
  ).toEqual([
    "不使用智能体",
    "OpenCode",
    "Claude Code",
    "Codex",
    "Hermes Agent",
  ]);
  const prompt = () =>
    container.querySelector<HTMLTextAreaElement>('[aria-label="提示词"]')!;
  expect(prompt().disabled).toBe(true);
  await input("名称", "自定义任务");
  await input("执行命令", "printf original-command");
  await select("智能体（可选）", "codex");
  expect(prompt().disabled).toBe(false);
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>(
        '[role="combobox"][aria-label="智能体（可选）"]',
      )!
      .click(),
  );
  expect(container.querySelector("[data-herdr-icon]")).toBeNull();
  expect(
    document.querySelector('[role="listbox"] [data-herdr-icon]'),
  ).toBeNull();
  expect(
    document
      .querySelector(
        '[role="listbox"] [role="option"][aria-selected="true"] img',
      )
      ?.getAttribute("src"),
  ).toBe(getAgentIconSrc("codex"));
  await act(async () =>
    document
      .querySelector<HTMLButtonElement>(
        '[role="listbox"] [role="option"][aria-selected="true"]',
      )!
      .click(),
  );
  await input("提示词", "检查当前项目，不修改文件。");
  await select("智能体（可选）", "");
  expect(
    container.querySelector<HTMLTextAreaElement>('[aria-label="执行命令"]')!
      .value,
  ).toBe("printf original-command");
  expect(prompt().value).toBe("检查当前项目，不修改文件。");
  expect(prompt().disabled).toBe(true);
  await select("智能体（可选）", "opencode");
  expect(prompt().value).toBe("检查当前项目，不修改文件。");
  await act(async () =>
    container
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  const saved = vi.mocked(api.saveAutomation).mock.calls[0][2];
  expect(saved.provider).toBe("system");
  expect(saved.name).toBe("自定义任务");
  expect(
    JSON.parse(
      saved.files!.find((file) => file.path.endsWith("agent.json"))!.content,
    ).runner.kind,
  ).toBe("opencode");
});

it("opens Agent settings from the scheduled Agent selector footer", async () => {
  await render();
  await click("新建自动化");
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>(
        '[role="combobox"][aria-label="智能体（可选）"]',
      )!
      .click(),
  );
  const settings = [
    ...document.querySelectorAll<HTMLButtonElement>("[role=listbox] button"),
  ].find((button) => button.textContent === "智能体设置…");
  expect(settings).not.toBeUndefined();
  await act(async () => settings!.click());
  expect(
    container.querySelector("output[data-current-location]")?.textContent,
  ).toBe("/settings");
});

it("launches a newly selected Hermes Agent through Herdr rather than changing its scheduler", async () => {
  await render();
  await click("新建自动化");
  await input("名称", "Hermes 检查");
  await select("智能体（可选）", "hermes");
  await input("提示词", "检查项目状态。");
  await act(async () =>
    container
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  const saved = vi.mocked(api.saveAutomation).mock.calls[0][2];
  expect(saved.provider).toBe("system");
  expect(
    JSON.parse(
      saved.files!.find((file) => file.path.endsWith("agent.json"))!.content,
    ).runner.kind,
  ).toBe("hermes");
});

it("keeps directory input usable when the project list fails and retries loading", async () => {
  vi.mocked(api.getProjects).mockRejectedValue(
    new Error("Projects unavailable"),
  );
  await render();
  await click("新建自动化");
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    "Projects unavailable",
  );
  vi.mocked(open).mockResolvedValueOnce("/workspace/custom-project");
  await ariaClick("选择项目工作区目录");
  vi.mocked(api.getProjects).mockResolvedValue([]);
  const retry = container.querySelector<HTMLButtonElement>(
    '[role="alert"] button',
  )!;
  await act(async () => retry.click());
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(
    container.querySelector<HTMLInputElement>(
      'select[aria-label="项目工作区"]',
    )!.value,
  ).toBe("/workspace/custom-project");
});

it("keeps the entered workdir on picker cancellation or launch failure and allows retry", async () => {
  await render();
  await click("新建自动化");
  vi.mocked(open).mockResolvedValueOnce("/workspace/demo");
  await ariaClick("选择项目工作区目录");
  await ariaClick("选择项目工作区目录");
  expect(open).toHaveBeenCalledWith(
    expect.objectContaining({ defaultPath: "/workspace/demo" }),
  );
  expect(
    container.querySelector<HTMLInputElement>(
      'select[aria-label="项目工作区"]',
    )!.value,
  ).toBe("/workspace/demo");
  vi.mocked(openDirectoryInVscode).mockRejectedValueOnce(
    new Error("VS Code unavailable"),
  );
  await ariaClick("VS Code 打开");
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    "VS Code unavailable",
  );
  expect(
    container.querySelector<HTMLInputElement>(
      'select[aria-label="项目工作区"]',
    )!.value,
  ).toBe("/workspace/demo");
  await ariaClick("VS Code 打开");
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(api.saveAutomation).not.toHaveBeenCalled();
});

it("preserves editor content and retry controls after save failure", async () => {
  vi.mocked(api.saveAutomation).mockRejectedValueOnce(
    new Error("scheduler unavailable"),
  );
  await render();
  await click("新建自动化");
  await input("名称", "检查");
  await input("执行命令", "exit 0");
  await act(async () =>
    container
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  expect(
    container.querySelector('[role="dialog"] [role="alert"]')?.textContent,
  ).toContain("scheduler unavailable");
  expect(container.querySelector<HTMLTextAreaElement>("textarea")!.value).toBe(
    "exit 0",
  );
  await ariaClick("关闭");
  expect(container.querySelector('[role="dialog"]')).toBeNull();
});

it("manual run requests are separate from saving and keep the original schedule", async () => {
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [native, { ...hermes, status: "active" }],
    issues: [],
    hermes_installed: true,
  });
  await render();
  await select("任务创建者", "all");
  await ariaClick("立即运行 仓库审计");
  expect(api.runAutomation).toHaveBeenCalledWith(hermes.id);
  expect(api.saveAutomation).not.toHaveBeenCalled();
  expect(container.textContent).toContain("已请求运行");
  await click(hermes.name);
  await ariaClick("编辑自动化");
  expect(
    container.querySelector<HTMLInputElement>('[aria-label="名称"]')!.value,
  ).toBe(hermes.name);
  await input("名称", "审计更新");
  await act(async () =>
    container
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  expect(api.saveAutomation).toHaveBeenCalledWith(
    hermes.id,
    null,
    expect.objectContaining({
      name: "审计更新",
      schedule: hermes.definition!.schedule,
    }),
  );
});

it("prevents repeat triggers while a manual request is pending and reports failures", async () => {
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [native, { ...hermes, status: "active" }],
    issues: [],
    hermes_installed: true,
  });
  let reject!: (reason: unknown) => void;
  vi.mocked(api.runAutomation).mockReturnValueOnce(
    new Promise((_, fail) => {
      reject = fail;
    }),
  );
  await render();
  await select("任务创建者", "all");
  await ariaClick("立即运行 仓库审计");
  expect(
    container.querySelector<HTMLButtonElement>(
      '[aria-label="立即运行 仓库审计"]',
    )!.disabled,
  ).toBe(true);
  await act(async () => reject(new Error("already running")));
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    "already running",
  );
  expect(
    container.querySelector<HTMLButtonElement>(
      '[aria-label="立即运行 仓库审计"]',
    )!.disabled,
  ).toBe(false);
});

async function openBackupRestore() {
  await ariaClick("更多操作");
  const restore =
    document.querySelector<HTMLButtonElement>('[role="menuitem"]')!;
  expect(restore.textContent).toBe("从备份恢复");
  await act(async () => restore.click());
}

it("opens the automation workspace root with no tasks and reports failures for retry", async () => {
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [],
    issues: [],
    hermes_installed: false,
  });
  vi.mocked(api.openAutomationWorkspace).mockRejectedValueOnce(
    new Error("Folder unavailable"),
  );
  await render();
  const openRoot = async () => {
    await ariaClick("更多操作");
    const item = [
      ...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
    ].find((button) => button.textContent === "打开自动化任务根目录")!;
    await act(async () => item.click());
  };
  await openRoot();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    "Folder unavailable",
  );
  await openRoot();
  expect(api.openAutomationWorkspace).toHaveBeenCalledTimes(2);
  expect(api.openAutomationWorkspace).toHaveBeenCalledWith();
  expect(container.textContent).not.toContain("Folder unavailable");
});

it("shows the generic Agent configuration from the automation overflow menu", async () => {
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [
      {
        ...hermes,
        origin: "agent_hub",
        definition: {
          ...hermes.definition!,
          provider: "system",
          script_dir: "/workspace/task",
          files: [{ path: "config/agent.json", content: "{}" }],
        },
      },
    ],
    issues: [],
    hermes_installed: false,
  });
  await render();
  await ariaClick("更多操作");
  const item = [
    ...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
  ].find((button) => button.textContent === "自动化配置")!;
  await act(async () => item.click());
  const dialog = document.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain("运行器");
  expect(dialog.textContent).toContain("任务专属参数");
  expect(dialog.textContent).toContain("仓库审计");
});

it("routes a blank new task to recommended discovery without creating anything", async () => {
  await render();
  await click("新建自动化");
  await click("从发现添加");
  expect(container.querySelector("[data-current-location]")?.textContent).toBe(
    "/discover?type=automations&automationSource=recommended",
  );
  expect(container.querySelector("form")).toBeNull();
  expect(api.saveAutomation).not.toHaveBeenCalled();
  expect(api.runAutomation).not.toHaveBeenCalled();
  expect(api.getAutomationBackups).not.toHaveBeenCalled();
});
it("retains a draft when cancelling navigation to discovery and leaves only after confirmation", async () => {
  await render();
  await click("新建自动化");
  await input("名称", "Unsaved task");
  await click("从发现添加");
  expect(
    container.querySelector('[role="alertdialog"]')?.textContent,
  ).toContain("尚未保存");
  const cancel = [
    ...container.querySelectorAll<HTMLButtonElement>(
      '[role="alertdialog"] button',
    ),
  ].find((node) => node.textContent === "取消")!;
  await act(async () => cancel.click());
  expect(
    container.querySelector<HTMLInputElement>('[aria-label="名称"]')?.value,
  ).toBe("Unsaved task");
  await click("从发现添加");
  const confirm = [
    ...container.querySelectorAll<HTMLButtonElement>(
      '[role="alertdialog"] button',
    ),
  ].find((node) => node.textContent === "从发现添加")!;
  await act(async () => confirm.click());
  expect(
    container.querySelector("[data-current-location]")?.textContent,
  ).toContain("/discover?type=automations");
  expect(api.saveAutomation).not.toHaveBeenCalled();
});

it("restored templates create paused copies and preserve existing task IDs", async () => {
  vi.mocked(api.getAutomationBackups).mockResolvedValue([
    {
      schema_version: 1,
      id: "agent_hub:11111111-1111-4111-8111-111111111111",
      shell: "sh",
      draft: {
        name: "备份检查",
        provider: "system",
        content: "pwd",
        workdir: null,
        schedule: { kind: "daily", hour: 9, minute: 0, weekdays: true },
        enabled: true,
      },
    },
  ]);
  await render();
  await openBackupRestore();
  expect(container.querySelector("h2")?.textContent).toBe("从备份恢复");
  expect(container.textContent).toContain("这里保存的是自动化任务配置");
  expect(container.textContent).not.toContain("内置模板");
  expect(container.querySelector('[aria-label="清理磁盘缓存"]')).toBeNull();
  expect(api.saveAutomation).not.toHaveBeenCalled();
  await ariaClick("备份检查");
  expect(container.textContent).toContain("暂停");
  await act(async () =>
    container
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  expect(api.saveAutomation).toHaveBeenCalledWith(
    null,
    null,
    expect.objectContaining({ enabled: false }),
  );
  expect(api.runAutomation).not.toHaveBeenCalled();
});

it("cancels backup recovery and restores focus without creating a task", async () => {
  await render();
  const trigger = container.querySelector<HTMLButtonElement>(
    '[aria-label="更多操作"]',
  )!;
  await act(async () => {
    trigger.focus();
    trigger.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );
  });
  const item = document.querySelector<HTMLButtonElement>('[role="menuitem"]')!;
  expect(document.activeElement).toBe(item);
  await act(async () =>
    item.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    ),
  );
  expect(document.querySelector('[role="menu"]')).toBeNull();
  expect(document.activeElement).toBe(trigger);
  await openBackupRestore();
  expect(
    container.querySelector('button[type="submit"]:disabled'),
  ).not.toBeNull();
  await click("返回自动化列表");
  expect(container.querySelector('[role="dialog"]')).toBeNull();
  expect(document.activeElement).toBe(trigger);
  expect(api.saveAutomation).not.toHaveBeenCalled();
  expect(api.runAutomation).not.toHaveBeenCalled();
});

it("retries backup reads and prevents restoring incompatible shell definitions", async () => {
  vi.mocked(api.getAutomationBackups)
    .mockRejectedValueOnce(new Error("backup unavailable"))
    .mockResolvedValueOnce([
      {
        schema_version: 1,
        id: "agent_hub:11111111-1111-4111-8111-111111111111",
        shell: "powershell",
        draft: {
          ...hermes.definition!,
          name: "其他平台任务",
          provider: "system",
        },
      },
    ]);
  await render();
  await openBackupRestore();
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    "backup unavailable",
  );
  await act(async () => {
    container
      .querySelector<HTMLButtonElement>('[role="alert"] button')!
      .click();
  });
  expect(container.querySelector('[role="alert"]')).toBeNull();
  expect(
    container.querySelector<HTMLButtonElement>('[aria-label="其他平台任务"]')!
      .disabled,
  ).toBe(true);
  expect(api.saveAutomation).not.toHaveBeenCalled();
});

it("Escape dismisses the themed menu before closing its parent editor", async () => {
  await render();
  await click("新建自动化");
  const trigger = container.querySelector<HTMLButtonElement>(
    'button[role="combobox"][aria-label="日程"]',
  )!;
  await act(async () => trigger.click());
  expect(document.querySelector('[role="listbox"]')).not.toBeNull();
  await act(async () =>
    trigger.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  expect(document.querySelector('[role="listbox"]')).toBeNull();
  expect(container.querySelector('[role="dialog"]')).not.toBeNull();
  await act(async () =>
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", cancelable: true }),
    ),
  );
  expect(container.querySelector('[role="dialog"]')).toBeNull();
});

it("shows an empty backup state when only uninstalled Hermes definitions are available", async () => {
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [native],
    issues: [],
    hermes_installed: false,
  });
  vi.mocked(api.getAutomationBackups).mockResolvedValue([
    {
      schema_version: 1,
      id: "agent_hub:11111111-1111-4111-8111-111111111111",
      shell: "sh",
      draft: hermes.definition!,
    },
  ]);
  await render();
  await openBackupRestore();
  expect(container.textContent).toContain("暂无可恢复的任务配置");
  expect(container.querySelector('button[aria-label="仓库审计"]')).toBeNull();
});

it("allows editing a running task and refreshes its finished state automatically", async () => {
  vi.useFakeTimers();
  const task = {
    ...hermes,
    source: "launchd" as const,
    origin: "agent_hub" as const,
    status: "running" as const,
    definition: {
      ...hermes.definition!,
      provider: "system" as const,
      enabled: true,
    },
  };
  const overview = { tasks: [task], issues: [], hermes_installed: false };
  vi.mocked(api.getAutomationOverview).mockResolvedValue(overview);
  await render("/automation?task=hermes%3Aaudit");
  const edit = container.querySelector<HTMLButtonElement>(
    'button[aria-label="编辑自动化"]',
  )!;
  expect(edit.disabled).toBe(false);
  await act(async () => edit.click());
  expect(document.querySelector('[role="dialog"]')).not.toBeNull();
  expect(document.body.textContent).toContain("可修改任务配置");
  await click("取消");
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    ...overview,
    tasks: [{ ...task, status: "active", last_result: "0" }],
  });
  await act(async () => {
    const change = vi.mocked(api.onAutomationChanged).mock.calls.at(-1)![0];
    change();
    await vi.advanceTimersByTimeAsync(200);
  });
  expect(api.getAutomationOverview).toHaveBeenCalledTimes(2);
  await act(async () => vi.advanceTimersByTimeAsync(12000));
  expect(api.getAutomationOverview).toHaveBeenCalledTimes(2);
  expect(container.textContent).toContain("执行成功");
  expect(
    container.querySelector<HTMLButtonElement>(
      'button[aria-label="立即运行 仓库审计"]',
    )!.disabled,
  ).toBe(false);
});

it("opens a saved run and supports retry on a failed output read", async () => {
  vi.mocked(api.getAutomationOutput).mockRejectedValue(
    new Error("output unavailable"),
  );
  await render("/automation?task=hermes%3Aaudit");
  await click("执行");
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>('button[data-run-id="legacy"]')!
      .click(),
  );
  expect(container.textContent).toContain("output unavailable");
  expect(container.textContent).toContain("仅保存在本机，不参与同步备份");
  vi.mocked(api.getAutomationOutput).mockResolvedValue({
    content: "disk check passed",
    truncated: false,
    available: true,
    kind: "system",
  });
  await click("重试");
  expect(container.textContent).toContain("disk check passed");
  expect(api.getAutomationOutput).toHaveBeenLastCalledWith(hermes.id, "legacy");
  expect(container.textContent).not.toContain("output unavailable");
});

it("keeps displayed output and focus while a refresh is pending", async () => {
  await render("/automation?task=hermes%3Aaudit");
  await click("执行");
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>('button[data-run-id="legacy"]')!
      .click(),
  );
  expect(container.textContent).toContain("test output");
  let resolve!: (output: api.AutomationRunOutput) => void;
  vi.mocked(api.getAutomationOutput).mockReturnValue(
    new Promise((done) => {
      resolve = done;
    }),
  );
  button("刷新").focus();
  await click("刷新");
  expect(
    container.querySelector("#automation-detail-panel-runs pre")?.textContent,
  ).toBe("test output");
  expect(document.activeElement).toBe(button("刷新"));
  await act(async () =>
    resolve({
      content: "updated output",
      truncated: false,
      available: true,
      kind: "system",
    }),
  );
  expect(
    container.querySelector("#automation-detail-panel-runs pre")?.textContent,
  ).toBe("updated output");
});

it("fills a scheduled cleanup template and lets the user choose manual execution before saving", async () => {
  const content = "python3 './disk-cleanup/disk-cleanup.py'";
  const files = [
    {
      path: "disk-cleanup/disk-cleanup.py",
      content: "TEMP_RETENTION_DAYS = 7\nLOG_RETENTION_DAYS = 30\n",
    },
  ];
  vi.mocked(api.getAutomationTemplates).mockResolvedValue({
    shell: "sh",
    templates: [
      {
        id: "disk-cleanup",
        title: "清理磁盘缓存",
        description: "清理工作目录 tmp 中超过 7 天、logs 中超过 30 天的文件。",
        draft: {
          name: "清理磁盘缓存",
          provider: "system",
          content,
          files,
          workdir: null,
          schedule: { kind: "daily", hour: 3, minute: 0, weekdays: false },
          enabled: true,
        },
      },
    ],
  });
  await recommendationsAsBackups();
  await render();
  await openBackupRestore();
  await ariaClick("清理磁盘缓存");
  expect(container.querySelector<HTMLTextAreaElement>("textarea")!.value).toBe(
    content,
  );
  expect(
    container.querySelector<HTMLInputElement>('input[type="time"]')!.value,
  ).toBe("03:00");
  expect(api.saveAutomation).not.toHaveBeenCalled();
  expect(api.runAutomation).not.toHaveBeenCalled();
  const schedule = container.querySelector<HTMLSelectElement>(
    'select[aria-label="日程"]',
  )!;
  expect(
    container.querySelector(
      '[role="textbox"][aria-label="disk-cleanup/disk-cleanup.py"]',
    ),
  ).toBeNull();
  await click("打开");
  await act(async () =>
    document
      .querySelector<HTMLButtonElement>(
        'dialog button[aria-label="disk-cleanup/disk-cleanup.py"]',
      )!
      .click(),
  );
  const script = codeEditor(document);
  await act(async () => {
    script.dispatch({
      changes: {
        from: 0,
        to: script.state.doc.length,
        insert: "TEMP_RETENTION_DAYS = 14\nLOG_RETENTION_DAYS = 60\n",
      },
    });
  });
  // Escape belongs to the native reader, not the underlying automation editor.
  await act(async () => {
    script.contentDOM.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        cancelable: true,
      }),
    );
    document
      .querySelector("dialog")!
      .dispatchEvent(new Event("cancel", { cancelable: true }));
  });
  expect(document.querySelector("dialog")).toBeNull();
  expect(container.querySelector("form")).not.toBeNull();
  await act(async () => {
    schedule.value = "manual";
    schedule.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await act(async () =>
    container
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  expect(api.saveAutomation).toHaveBeenCalledWith(
    null,
    null,
    expect.objectContaining({
      content,
      files: [
        {
          path: "disk-cleanup/disk-cleanup.py",
          content: "TEMP_RETENTION_DAYS = 14\nLOG_RETENTION_DAYS = 60\n",
        },
      ],
      schedule: { kind: "manual" },
    }),
  );
  expect(api.runAutomation).not.toHaveBeenCalled();
});

it("keeps separate saved run outputs when switching between execution records", async () => {
  const run = {
    started_at: "2026-10-27T01:00:00Z",
    finished_at: "2026-10-27T01:00:02Z",
    status: "completed" as const,
    exit_code: 0,
    has_output: true,
  };
  vi.mocked(api.getAutomationHistory).mockResolvedValue({
    kind: "executions",
    limited: false,
    runs: [
      { ...run, id: "new", agent_activity: "triggered" },
      { ...run, id: "old", exit_code: 7, status: "error" },
      { ...run, id: "check", agent_activity: "check_only" },
      { ...run, id: "skipped", agent_activity: "not_triggered" },
      { ...run, id: "pending", agent_activity: "unconfirmed" },
    ],
  });
  vi.mocked(api.getAutomationOutput).mockImplementation(async (_task, id) => ({
    content: id === "new" ? "new output" : "old failure",
    available: true,
    kind: "system",
    truncated: false,
  }));
  await render("/automation?task=hermes%3Aaudit");
  await click("执行");
  expect(container.querySelectorAll("button[data-run-id]")).toHaveLength(5);
  expect(container.querySelector("thead")?.textContent).toContain("Agent 触发");
  const icons = [...container.querySelectorAll('tbody [role="img"]')];
  expect(icons.map((icon) => icon.getAttribute("aria-label"))).toEqual([
    "已触发",
    "无记录",
    "仅检查",
    "未触发",
    "触发未确认",
  ]);
  expect(
    icons.every((icon) => icon.querySelector("svg") && !icon.textContent),
  ).toBe(true);
  expect(icons[0].querySelector("svg.lucide-bot")).not.toBeNull();
  expect(icons[2].querySelector("svg.lucide-scan-search")).not.toBeNull();
  expect(icons[2].getAttribute("title")).toContain("本轮仅巡检");
  expect(
    icons[4].querySelector("svg.lucide-bot-message-square"),
  ).not.toBeNull();
  expect(icons[4].getAttribute("title")).toContain("尚无 Agent 开始执行的回执");
  await act(async () =>
    container
      .querySelector<HTMLElement>("tbody tr:nth-child(2) td:nth-child(2)")!
      .click(),
  );
  expect(container.textContent).toContain("old failure");
  await click("返回执行记录");
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>('button[data-run-id="new"]')!
      .click(),
  );
  expect(container.textContent).toContain("new output");
  expect(
    container.querySelector(
      'section[aria-label="执行记录"] dl [role="img"][aria-label="已触发"]',
    ),
  ).not.toBeNull();
  await click("返回执行记录");
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>('button[data-run-id="old"]')!
      .click(),
  );
  expect(container.textContent).toContain("old failure");
  expect(container.textContent).not.toContain("new output");
  expect(api.getAutomationOutput).toHaveBeenLastCalledWith(hermes.id, "old");
});

it("labels Hermes result files as saved output instead of inventing execution status", async () => {
  vi.mocked(api.getAutomationHistory).mockResolvedValue({
    kind: "hermes_outputs",
    limited: false,
    runs: [
      {
        id: "2026-10-27_09-00-00.md",
        started_at: null,
        finished_at: "2026-10-27 09:00:00",
        status: "unknown",
        exit_code: null,
        has_output: true,
      },
    ],
  });
  await render("/automation?task=hermes%3Aaudit");
  await click("执行");
  expect(container.textContent).toContain("文件存在不代表执行成功");
  expect(container.querySelector("thead")?.textContent).not.toContain(
    "Agent 触发",
  );
  await act(async () =>
    container.querySelector<HTMLButtonElement>("button[data-run-id]")!.click(),
  );
  const panel = container.querySelector("#automation-detail-panel-runs")!;
  expect(panel.textContent).toContain("已保存");
  expect(panel.textContent).not.toContain("退出码");
  expect(panel.textContent).not.toContain("结束时间");
});

it("combines scheduler and creator dropdowns without duplicating filter controls", async () => {
  const ownedHermes = {
    ...hermes,
    id: "agent_hub:hermes-audit",
    name: "托管审计",
    origin: "agent_hub" as const,
  };
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [native, hermes, ownedHermes],
    issues: [],
    hermes_installed: true,
  });
  await render();
  await select("任务创建者", "all");
  const group = container.querySelector('select[aria-label="任务来源"]')!;
  expect(
    [...group.querySelectorAll("option")].map((node) => node.textContent),
  ).toEqual(["全部调度器", "系统任务", "Hermes"]);
  await chooseSource("hermes");
  expect(container.querySelectorAll("tbody tr")).toHaveLength(2);
  await select("任务创建者", "external");
  expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
  expect(container.querySelector("tbody")?.textContent).toContain(hermes.name);
  await select("任务创建者", "agent_hub");
  expect(container.querySelector("tbody")?.textContent).toContain(
    ownedHermes.name,
  );
  await chooseSource("system");
  expect(container.querySelectorAll("tbody tr")).toHaveLength(0);
  await chooseSource("all");
  expect(container.querySelectorAll("tbody tr")).toHaveLength(1);
  expect(container.querySelector("tbody")?.textContent).toContain(
    ownedHermes.name,
  );
});

const removable: api.AutomationTask = {
  ...hermes,
  id: "agent_hub:11111111-1111-4111-8111-111111111111",
  origin: "agent_hub",
  name: "清理磁盘缓存",
  source: "launchd",
  prompt: null,
  command: "exit 0",
  definition: {
    name: "清理磁盘缓存",
    provider: "system",
    content: "exit 0",
    workdir: "<workspace>",
    schedule: { kind: "manual" },
    enabled: false,
  },
};
async function expectTaskMenu(labels: string[]) {
  const trigger = button("更多操作");
  await ariaClick("更多操作");
  const menu = document.querySelector<HTMLElement>(
    '[role="menu"][aria-label="更多操作"]',
  )!;
  expect(
    [...menu.querySelectorAll('[role="menuitem"]')].map(
      (item) => item.textContent,
    ),
  ).toEqual(labels);
  await act(async () => {
    menu.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
  });
  expect(menu.isConnected).toBe(false);
  expect(document.activeElement).toBe(trigger);
}

async function selectTaskAction(label: string) {
  await ariaClick("更多操作");
  const item = document.querySelector<HTMLButtonElement>(
    `[role="menu"][aria-label="更多操作"] [role="menuitem"][title="${label}"]`,
  );
  expect(item).not.toBeNull();
  await act(async () => item!.click());
}

async function openRemoval(task = removable) {
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [task],
    issues: [],
    hermes_installed: true,
  });
  await render(`/automation?task=${encodeURIComponent(task.id)}`);
  await selectTaskAction("删除自动化");
}

it("preserves local task data unless the removal checkbox is explicitly selected", async () => {
  await openRemoval();
  const dialog = container.querySelector('[role="alertdialog"]')!;
  const checkbox = dialog.querySelector<HTMLInputElement>(
    'input[type="checkbox"]',
  )!;
  expect(checkbox.checked).toBe(false);
  expect(dialog.textContent).toContain("自定义或其他任务使用的目录会保留");
  expect(document.activeElement?.textContent).toBe("取消");
  await click("删除");
  expect(api.removeAutomation).toHaveBeenCalledWith(removable.id, false);
  expect(container.querySelector('[role="alertdialog"]')).toBeNull();
});

it("keeps the cleanup choice and deletion error in the dialog so it can be retried", async () => {
  vi.mocked(api.removeAutomation).mockRejectedValueOnce(
    new Error("cleanup permission denied"),
  );
  await openRemoval();
  await act(async () =>
    container
      .querySelector<HTMLInputElement>(
        '[role="alertdialog"] input[type="checkbox"]',
      )!
      .click(),
  );
  await click("删除");
  const dialog = container.querySelector('[role="alertdialog"]')!;
  expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
    "cleanup permission denied",
  );
  expect(
    dialog.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked,
  ).toBe(true);
  await click("删除");
  expect(api.removeAutomation).toHaveBeenNthCalledWith(2, removable.id, true);
  expect(container.querySelector('[role="alertdialog"]')).toBeNull();
});

it("resets the cleanup checkbox after cancellation and prevents duplicate pending deletion", async () => {
  await openRemoval();
  await act(async () =>
    container
      .querySelector<HTMLInputElement>(
        '[role="alertdialog"] input[type="checkbox"]',
      )!
      .click(),
  );
  await click("取消");
  expect(api.removeAutomation).not.toHaveBeenCalled();
  await selectTaskAction("删除自动化");
  const checkbox = container.querySelector<HTMLInputElement>(
    '[role="alertdialog"] input[type="checkbox"]',
  )!;
  expect(checkbox.checked).toBe(false);
  let finish: (() => void) | undefined;
  vi.mocked(api.removeAutomation).mockImplementation(
    () =>
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
  );
  await click("删除");
  expect(checkbox.disabled).toBe(true);
  expect(api.removeAutomation).toHaveBeenCalledTimes(1);
  expect(
    container.querySelector<HTMLButtonElement>(
      '[role="alertdialog"] button:last-child',
    )!.disabled,
  ).toBe(true);
  await act(async () => finish?.());
});

it("does not offer local data cleanup for unowned Hermes tasks", async () => {
  await openRemoval(hermes);
  expect(
    container.querySelector('[role="alertdialog"] input[type="checkbox"]'),
  ).toBeNull();
  await click("删除");
  expect(api.removeAutomation).toHaveBeenCalledWith(hermes.id, false);
});

it("prefers the registered workspace name in the list, search and detail while retaining its path", async () => {
  const path = "/workspace/repository-folder";
  vi.mocked(api.getProjectMetadata).mockResolvedValue([
    {
      id: "demo",
      name: "项目工作区 Demo",
      path,
      workspace_type: "project",
      linked_agent_name: null,
      supports_skill_toggle: true,
      sort_order: 0,
      skill_count: 0,
      created_at: 1,
      updated_at: 1,
      visited_at: null,
      sync_health: {
        in_sync: 0,
        project_newer: 0,
        center_newer: 0,
        diverged: 0,
        project_only: 0,
      },
    },
  ]);
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [{ ...native, project: path + "/", origin: "agent_hub" }],
    issues: [],
    hermes_installed: false,
  });
  await render();
  const cell = [...container.querySelectorAll("td")].find(
    (node) => node.title === path + "/",
  )!;
  expect(cell.textContent).toBe("项目工作区 Demo");
  await input(i18n.t("automation.search"), "项目工作区 Demo");
  expect(container.querySelector("tbody")!.textContent).toContain(native.name);
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>('[data-automation-id="cron:audit"]')!
      .click(),
  );
  expect(container.querySelector("header p[title]")?.textContent).toBe(
    "项目工作区 Demo",
  );
  expect(
    container.querySelector("header p[title]")?.getAttribute("title"),
  ).toBe(path + "/");
});

it("falls back to the final directory name if workspaces cannot be loaded", async () => {
  vi.mocked(api.getProjectMetadata).mockRejectedValue(new Error("unavailable"));
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [{ ...native, project: "C:\\projects\\demo", origin: "agent_hub" }],
    issues: [],
    hermes_installed: false,
  });
  await render();
  expect(
    [...container.querySelectorAll("td")].find(
      (node) => node.title === "C:\\projects\\demo",
    )?.textContent,
  ).toBe("demo");
});

it("allows an editable external LaunchAgent to save in place and delete without local file cleanup", async () => {
  const external: api.AutomationTask = {
    ...native,
    id: "launchd:/workspace/audit.plist",
    source: "launchd",
    can_edit: true,
    can_run: true,
    revision: 42,
    definition: {
      ...hermes.definition!,
      name: native.name,
      provider: "system",
      content: "sh '/workspace/start.sh'",
      schedule: { kind: "interval", minutes: 10 },
      enabled: true,
    },
  };
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [external],
    issues: [],
    hermes_installed: false,
  });
  vi.mocked(api.saveAutomation).mockResolvedValue(external.id);
  await render("/automation?task=" + encodeURIComponent(external.id));
  await click("编辑自动化");
  const scriptDirectory = container.querySelector<HTMLInputElement>(
    '[aria-label="脚本目录"]',
  )!;
  expect(scriptDirectory.value).toBe("/workspace");
  expect(scriptDirectory.readOnly).toBe(true);
  expect(scriptDirectory.closest("details")).toBeNull();
  expect(container.querySelector('[aria-label="选择脚本目录"]')).toBeNull();
  await ariaClick("在 VS Code 中打开脚本目录");
  expect(openDirectoryInVscode).toHaveBeenLastCalledWith("/workspace");
  expect(
    container.querySelector('select[aria-label="日程"] option[value="manual"]'),
  ).toBeNull();
  await input("执行命令", "sh '/workspace/other/new-start.sh'");
  await ariaClick("在 VS Code 中打开脚本目录");
  expect(openDirectoryInVscode).toHaveBeenLastCalledWith("/workspace/other");
  await click("保存");
  expect(api.saveAutomation).toHaveBeenCalledWith(
    external.id,
    42,
    expect.objectContaining({
      content: "sh '/workspace/other/new-start.sh'",
      script_dir: null,
    }),
  );
  await selectTaskAction("删除自动化");
  expect(container.textContent).not.toContain("同时删除本地任务数据");
  await click("删除");
  expect(api.removeAutomation).toHaveBeenCalledWith(external.id, false);
});

it("imports the exact previewed task paused without running it", async () => {
  const preview: api.AutomationPackage = {
    schema_version: 1,
    shell: "sh",
    dependencies: [{ kind: "command", name: "git" }],
    draft: {
      name: "导入示例",
      provider: "system",
      content: "sh './scripts/run.sh'",
      workdir: null,
      schedule: { kind: "manual" },
      enabled: false,
      files: [{ path: "scripts/run.sh", content: "printf ready" }],
    },
  };
  vi.mocked(open).mockResolvedValue("/workspace/task.json");
  vi.mocked(api.previewAutomationPackage).mockResolvedValue(preview);
  await render();
  await click("导入任务");
  const confirm = () =>
    [
      ...container.querySelectorAll<HTMLButtonElement>(
        '[role="alertdialog"] button',
      ),
    ].find((node) => node.textContent === "导入任务")!;
  expect(confirm().disabled).toBe(true);
  await click("选择 JSON 文件");
  expect(api.previewAutomationPackage).toHaveBeenCalledWith(
    "/workspace/task.json",
  );
  expect(container.textContent).toContain("导入示例");
  expect(confirm().disabled).toBe(false);
  await act(async () => confirm().click());
  expect(api.importAutomationPackage).toHaveBeenCalledWith(preview, null);
  expect(api.runAutomation).not.toHaveBeenCalled();
  expect(api.saveAutomation).not.toHaveBeenCalled();
});

it("keeps a failed package preview open and prevents importing unreadable content", async () => {
  vi.mocked(open).mockResolvedValue("/workspace/task.json");
  vi.mocked(api.previewAutomationPackage).mockRejectedValue(
    new Error("Invalid package entry"),
  );
  await render();
  await click("导入任务");
  await click("选择任务目录");
  expect(container.querySelector('[role="alertdialog"]')).not.toBeNull();
  expect(container.textContent).toContain("Invalid package entry");
  expect(api.importAutomationPackage).not.toHaveBeenCalled();
  const confirm = [
    ...container.querySelectorAll<HTMLButtonElement>(
      '[role="alertdialog"] button',
    ),
  ].find((node) => node.textContent === "导入任务")!;
  expect(confirm.disabled).toBe(true);
});

it("runs a paused package and resumes its schedule without an installation step", async () => {
  const task: api.AutomationTask = {
    ...hermes,
    id: "package-task",
    name: "独立任务",
    origin: "agent_hub",
    source: "launchd",
    is_package: true,
    status: "paused",
    can_edit: true,
    can_run: true,
    definition: {
      ...hermes.definition!,
      provider: "system",
      enabled: false,
      schedule: { kind: "hourly", minute: 15 },
    },
  };
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [task],
    issues: [],
    hermes_installed: false,
  });
  await render("/automation?task=package-task");
  expect(container.textContent).not.toContain("安装任务");
  expect(container.textContent).not.toContain("卸载任务");
  await click("立即运行");
  expect(api.runAutomation).toHaveBeenCalledWith(task.id);
  await ariaClick("启用定时运行");
  expect(api.saveAutomation).toHaveBeenCalledWith(
    task.id,
    task.revision,
    expect.objectContaining({ enabled: true }),
  );
});

it("manages a system LaunchDaemon in place with administrator context and retains failed confirmations", async () => {
  const system: api.AutomationTask = {
    ...native,
    id: "launchd:/Library/LaunchDaemons/org.example.audit.plist",
    name: "System audit",
    source: "launchd",
    origin: "external",
    can_edit: true,
    can_run: true,
    requires_admin: true,
    status: "active",
    revision: 42,
    definition: {
      name: "System audit",
      provider: "system",
      content: "'/usr/local/libexec/example-audit'",
      workdir: null,
      schedule: { kind: "daily", hour: 7, minute: 0, weekdays: false },
      enabled: true,
    },
  };
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [system],
    issues: [],
    hermes_installed: false,
  });
  vi.mocked(api.saveAutomation).mockResolvedValue(system.id);
  await render("/automation?task=" + encodeURIComponent(system.id));
  expect(container.querySelector('[role="note"]')?.textContent).toContain(
    "macOS 管理员授权",
  );
  await click("编辑自动化");
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain(
    "macOS 管理员授权",
  );
  await input("名称", "Renamed system audit");
  await click("保存");
  expect(api.saveAutomation).toHaveBeenCalledWith(
    system.id,
    42,
    expect.objectContaining({ name: "Renamed system audit" }),
  );
  await ariaClick("停用定时运行");
  expect(api.saveAutomation).toHaveBeenCalledWith(
    system.id,
    42,
    expect.objectContaining({ enabled: false }),
  );
  await ariaClick("立即运行 System audit");
  expect(api.runAutomation).toHaveBeenCalledWith(system.id);
  await selectTaskAction("删除自动化");
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain(
    "原脚本与日志会保留",
  );
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain(
    "macOS 管理员授权",
  );
  vi.mocked(api.removeAutomation).mockRejectedValueOnce(
    new Error("Administrator authorization cancelled"),
  );
  await click("删除");
  expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain(
    "Administrator authorization cancelled",
  );
  await click("删除");
  expect(api.removeAutomation).toHaveBeenLastCalledWith(system.id, false);
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
});

it("shows the refreshed next calendar run after enabling and clears it after pausing", async () => {
  const next = "2030-01-01T12:30:00+08:00";
  const task: api.AutomationTask = {
    ...native,
    id: "agent_hub:next-run",
    origin: "agent_hub",
    source: "launchd",
    name: "MR processing",
    status: "paused",
    is_package: true,
    can_edit: true,
    can_run: true,
    revision: 3,
    definition: {
      name: "MR processing",
      provider: "system",
      content: "pwd",
      workdir: null,
      schedule: { kind: "hourly", minute: 30 },
      enabled: false,
    },
    next_run: null,
  };
  const overview = { tasks: [task], issues: [], hermes_installed: false };
  vi.mocked(api.getAutomationOverview).mockResolvedValue(overview);
  vi.mocked(api.saveAutomation).mockImplementation(
    async (_id, _revision, draft) => {
      vi.mocked(api.getAutomationOverview).mockResolvedValue({
        ...overview,
        tasks: [
          {
            ...task,
            definition: draft,
            status: draft.enabled ? "active" : "paused",
            next_run: draft.enabled ? next : null,
          },
        ],
      });
      return task.id;
    },
  );
  await render("/automation?task=" + encodeURIComponent(task.id));
  const nextMetric = () =>
    [...container.querySelectorAll("dt")].find(
      (node) => node.textContent === "下次运行",
    )?.nextElementSibling?.textContent;
  expect(nextMetric()).toBe("已停用");
  expect(button("编辑自动化").textContent).toBe("编辑");
  expect(container.textContent).not.toContain("导出任务");
  await expectTaskMenu(["复制任务", "导出任务", "删除自动化"]);
  expect(button("启用定时运行").textContent).toBe("启用");
  await ariaClick("启用定时运行");
  expect(nextMetric()).toBe(new Date(next).toLocaleString("zh"));
  expect(button("停用定时运行").textContent).toBe("停用");
  await ariaClick("停用定时运行");
  expect(nextMetric()).toBe("已停用");
});

it("copies a complete task from the list and edits prompts, scripts, settings and schedule independently", async () => {
  const definition: api.AutomationDraft = {
    name: "Request review",
    provider: "system",
    package_options: {
      version: "2.0.0",
      dependencies: [{ kind: "command", name: "git" }],
      hermes: null,
    },
    content: "sh './scripts/run.sh'",
    workdir: "/workspace/demo",
    script_dir: "/tasks/request-review",
    schedule: { kind: "hourly", minute: 20 },
    enabled: true,
    files: [
      { path: "prompts/prompt.md", content: "Review requests" },
      { path: "scripts/run.sh", content: "echo original" },
      { path: "config/settings.json", content: '{"limit":3}' },
    ],
  };
  const task: api.AutomationTask = {
    ...hermes,
    id: "agent_hub:review",
    name: definition.name,
    source: "launchd",
    origin: "agent_hub" as const,
    is_package: true,
    revision: 7,
    definition,
  };
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [task],
    issues: [],
    hermes_installed: true,
  });
  vi.mocked(api.getAutomationCopyDraft).mockResolvedValue({
    ...definition,
    script_dir: null,
    enabled: false,
  });
  await render();
  await ariaClick("复制任务 Request review");
  expect(api.getAutomationCopyDraft).toHaveBeenCalledWith(task.id, 7);
  expect(document.activeElement?.getAttribute("aria-label")).toBe("名称");
  await input("名称", "Review copy");
  await input("提示词", "Review only the selected repository");
  await select("日程", "manual");
  await click("打开");
  for (const [path, content] of [
    ["scripts/run.sh", "echo copied"],
    ["config/settings.json", '{"limit":5}'],
  ]) {
    await act(async () =>
      document
        .querySelector<HTMLButtonElement>(
          `dialog button[aria-label="${path}"]`,
        )!
        .click(),
    );
    const editor = codeEditor(document);
    await act(async () =>
      editor.dispatch({
        changes: { from: 0, to: editor.state.doc.length, insert: content },
      }),
    );
  }
  await act(async () =>
    document
      .querySelector("dialog")!
      .dispatchEvent(new Event("cancel", { cancelable: true })),
  );
  vi.mocked(api.saveAutomation).mockRejectedValueOnce(
    new Error("scheduler unavailable"),
  );
  await act(async () =>
    container
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    "scheduler unavailable",
  );
  expect(
    container.querySelector<HTMLInputElement>('[aria-label="名称"]')?.value,
  ).toBe("Review copy");
  await click("创建");
  expect(api.saveAutomation).toHaveBeenLastCalledWith(null, null, {
    ...definition,
    sync_scope: "backup",
    name: "Review copy",
    script_dir: null,
    enabled: false,
    schedule: { kind: "manual" },
    files: [
      {
        path: "prompts/prompt.md",
        content: "Review only the selected repository",
      },
      { path: "scripts/run.sh", content: "echo copied" },
      { path: "config/settings.json", content: '{"limit":5}' },
    ],
  });
  expect(definition.files?.[1].content).toBe("echo original");
  expect(api.runAutomation).not.toHaveBeenCalled();
});

it("cancels a copy from task details without creating or editing the original", async () => {
  const task = { ...hermes, origin: "agent_hub" as const };
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [task],
    issues: [],
    hermes_installed: true,
  });
  vi.mocked(api.getAutomationCopyDraft).mockResolvedValue(task.definition!);
  await render("/automation?task=" + encodeURIComponent(task.id));
  await selectTaskAction("复制任务");
  await click("取消");
  expect(container.querySelector("form")).toBeNull();
  expect(api.saveAutomation).not.toHaveBeenCalled();
  expect(api.runAutomation).not.toHaveBeenCalled();
});

it("only displays the active prompt in details and switches it through the task editor after a successful save", async () => {
  const definition: api.AutomationDraft = {
    ...hermes.definition!,
    content: "Only review",
    files: [
      {
        path: "config/prompt-variants.json",
        content: JSON.stringify({
          version: 1,
          active_id: "review",
          variants: [
            { id: "review", name: "Review" },
            { id: "repair", name: "Repair", content: "Repair and verify" },
          ],
        }),
      },
    ],
  };
  let task = {
    ...hermes,
    origin: "agent_hub" as const,
    prompt: definition.content,
    definition,
    revision: 7,
  };
  vi.mocked(api.getAutomationOverview).mockImplementation(async () => ({
    tasks: [task],
    issues: [],
    hermes_installed: true,
  }));
  vi.mocked(api.saveAutomation).mockRejectedValueOnce(new Error("save failed"));
  await render("/automation?task=hermes%3Aaudit");
  const summary = () =>
    container.querySelector('section[aria-label="提示词"]')!;
  expect(summary().textContent).toContain("Only review");
  expect(
    [...summary().querySelectorAll("li")].map((item) => item.textContent),
  ).toEqual(["Review", "Repair"]);
  expect(
    summary().querySelector('[aria-label="当前使用"]')?.parentElement
      ?.textContent,
  ).toBe("Review");
  expect(summary().querySelector("button, input")).toBeNull();
  expect(container.querySelector('input[type="radio"]')).toBeNull();
  await ariaClick("编辑自动化");
  await act(async () =>
    container
      .querySelector<HTMLInputElement>('input[type="radio"][value="repair"]')!
      .click(),
  );
  await click("保存");
  expect(summary().textContent).toContain("Only review");
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    "save failed",
  );
  expect(
    container.querySelector<HTMLInputElement>('input[type="radio"]:checked')
      ?.value,
  ).toBe("repair");
  vi.mocked(api.saveAutomation).mockImplementationOnce(
    async (_id, _revision, draft) => {
      task = { ...task, prompt: draft.content, definition: draft, revision: 8 };
      return task.id;
    },
  );
  await click("保存");
  expect(container.querySelector("form")).toBeNull();
  expect(summary().textContent).toContain("Repair and verify");
  expect(
    summary().querySelector('[aria-label="当前使用"]')?.parentElement
      ?.textContent,
  ).toBe("Repair");
  expect(summary().querySelector("button, input")).toBeNull();
  expect(api.runAutomation).not.toHaveBeenCalled();
});

it("keeps running task details read-only and does not save cancelled variant edits", async () => {
  const task: api.AutomationTask = {
    ...hermes,
    origin: "agent_hub",
    status: "running",
  };
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [task],
    issues: [],
    hermes_installed: true,
  });
  await render("/automation?task=hermes%3Aaudit");
  expect(
    container
      .querySelector('section[aria-label="提示词"]')
      ?.querySelector("button, input"),
  ).toBeNull();
  expect(container.querySelector('section[aria-label="提示词"] ul')).toBeNull();
  task.status = "paused";
  await click("刷新");
  await ariaClick("编辑自动化");
  await click("新增方案");
  await input("提示词", "Alternative body");
  await click("取消");
  expect(api.saveAutomation).not.toHaveBeenCalled();
  expect(container.querySelectorAll('input[type="radio"]')).toHaveLength(0);
});

it("opens shared scheme settings and restores the unsaved task when returning", async () => {
  function SettingsReturn() {
    const navigate = useNavigate();
    return <button onClick={() => navigate(-1)}>Return to task</button>;
  }
  await act(async () =>
    root.render(
      <StrictMode>
        <MemoryRouter initialEntries={["/automation"]}>
          <Routes>
            <Route path="/automation" element={<Automation />} />
            <Route path="/settings" element={<SettingsReturn />} />
          </Routes>
          <CurrentLocation />
        </MemoryRouter>
      </StrictMode>,
    ),
  );
  await click("新建自动化");
  await select("智能体（可选）", "codex");
  const name =
    container.querySelector<HTMLInputElement>('input[aria-label="任务名称"]') ??
    container.querySelector<HTMLInputElement>("form input");
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )!.set!.call(name, "Unsaved task draft");
    name!.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>(
        '[role="combobox"][aria-label="启动方案"]',
      )!
      .click(),
  );
  const manage = [
    ...document.querySelectorAll<HTMLButtonElement>("[role=listbox] button"),
  ].find((button) => button.textContent === "管理启动方案…")!;
  await act(async () => manage.click());
  expect(container.querySelector("form")).toBeNull();
  expect(
    container.querySelector("output[data-current-location]")?.textContent,
  ).toBe("/settings?agent=codex");
  await click("Return to task");
  expect(container.querySelector<HTMLInputElement>("form input")?.value).toBe(
    "Unsaved task draft",
  );
  expect(api.saveAutomation).not.toHaveBeenCalled();
});

it("edits an unassigned mirror in place without enabling its schedule", async () => {
  const task: api.AutomationTask = {
    ...native,
    id: "unassigned",
    origin: "agent_hub",
    source: "launchd",
    is_package: true,
    status: "paused",
    needs_assignment: true,
    can_edit: true,
    can_run: false,
    revision: 2,
    definition: {
      name: "Daily",
      provider: "system",
      enabled: false,
      workdir: "/work",
      script_dir: "/local/tasks",
      content: "echo daily",
      schedule: { kind: "daily", hour: 8, minute: 0, weekdays: false },
    },
  };
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [task],
    issues: [],
    hermes_installed: false,
  });
  await render("/automation?task=unassigned");
  expect(readAutomationOverviewSummary("zh")?.tasks[0]).toMatchObject({
    needs_assignment: true,
    can_edit: false,
    can_run: false,
  });
  expect(container.querySelector('[aria-label="启用定时运行"]')).toBeNull();
  await expectTaskMenu(["创建本机副本", "导出任务"]);
  await ariaClick("编辑自动化");
  expect(container.querySelector("form")?.textContent).toContain(
    "计划保持暂停",
  );
  await click("保存");
  expect(api.saveAutomation).toHaveBeenCalledWith(
    task.id,
    2,
    expect.objectContaining({
      enabled: false,
      schedule: task.definition!.schedule,
    }),
  );
});

it("loads only the matching synced task and keeps local bindings until save", async () => {
  const task: api.AutomationTask = {
    ...native,
    id: "synced-task",
    origin: "agent_hub",
    source: "launchd",
    is_package: true,
    can_edit: true,
    can_run: true,
    revision: 7,
    definition: {
      name: "Local",
      provider: "system",
      enabled: true,
      workdir: "/work",
      script_dir: "/local/tasks",
      content: "echo old",
      schedule: { kind: "manual" },
    },
  };
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [task],
    issues: [],
    hermes_installed: false,
  });
  vi.mocked(api.getAutomationBackups).mockResolvedValue(
    ["other", task.id].map((id) => ({
      id,
      schema_version: 1,
      shell: "sh",
      draft: {
        ...task.definition!,
        name: id,
        enabled: false,
        workdir: null,
        script_dir: null,
        content: "echo updated",
      },
    })),
  );
  await render("/automation?task=synced-task");
  await ariaClick("编辑自动化");
  const form = container.querySelector("form");
  expect(form?.textContent).toContain("多台设备可见");
  await click("载入同步版本");
  await select("同步范围", "local");
  expect(form?.textContent).not.toContain("载入同步版本");
  expect(form?.textContent).toContain("不会自动停止");
  await select("同步范围", "backup");
  expect(button("载入同步版本").disabled).toBe(true);
  expect(api.saveAutomation).not.toHaveBeenCalled();
  await click("保存");
  expect(api.saveAutomation).toHaveBeenCalledWith(
    task.id,
    7,
    expect.objectContaining({
      name: task.id,
      sync_scope: "backup",
      enabled: true,
      workdir: "/work",
      script_dir: "/local/tasks",
      content: "echo updated",
    }),
  );
});

it("marks an unmatched project and blocks saving until the user picks a local one", async () => {
  const task: api.AutomationTask = {
    ...native,
    id: "pending",
    project: null,
    pending_project: "my-repo",
    needs_assignment: true,
    status: "paused",
    origin: "agent_hub",
    source: "launchd",
    is_package: true,
    can_edit: true,
    revision: 1,
    definition: {
      name: "Local",
      provider: "system",
      enabled: false,
      workdir: null,
      script_dir: "/local/tasks",
      content: "echo test",
      schedule: { kind: "manual" },
    },
  };
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [task],
    issues: [],
    hermes_installed: false,
  });
  await render("/automation?task=pending");
  await expectTaskMenu(["导出任务"]);
  expect(container.textContent).toContain("待关联 · my-repo");
  await ariaClick("编辑自动化");
  expect(document.body.textContent).toContain("请选择本机项目");
  expect(
    document.querySelector<HTMLButtonElement>('button[type="submit"]')
      ?.disabled,
  ).toBe(true);
});

it.each([true, false])(
  "toggles scheduled rows without opening the editor (enabled %s)",
  async (enabled) => {
    const task: api.AutomationTask = {
      ...hermes,
      origin: "agent_hub",
      is_package: true,
      revision: 9,
      status: enabled ? "active" : "paused",
      definition: { ...hermes.definition!, enabled },
    };
    vi.mocked(api.getAutomationOverview).mockResolvedValue({
      tasks: [task],
      issues: [],
      hermes_installed: true,
    });
    await render();
    if (!enabled) await select("任务状态", "paused");
    await ariaClick(
      (enabled ? "停用定时运行" : "启用定时运行") + " · 仓库审计",
    );
    expect(api.saveAutomation).toHaveBeenCalledWith(task.id, 9, {
      ...task.definition,
      enabled: !enabled,
    });
    expect(api.runAutomation).not.toHaveBeenCalled();
  },
);

it("opens an independent paused local draft for an unassigned shared task", async () => {
  const task: api.AutomationTask = {
    ...hermes,
    origin: "agent_hub",
    is_package: true,
    revision: 9,
    status: "read_only",
    can_edit: false,
    can_run: false,
  };
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    tasks: [task],
    issues: [],
    hermes_installed: true,
  });
  vi.mocked(api.getAutomationCopyDraft).mockResolvedValue({
    ...hermes.definition!,
    sync_scope: "local",
    enabled: false,
  });
  await render();
  expect(
    container.querySelector('[aria-label="启用定时运行 · 仓库审计"]'),
  ).toBeNull();
  await ariaClick("创建本机副本 仓库审计");
  expect(api.getAutomationCopyDraft).toHaveBeenCalledWith(task.id, 9);
  await click("创建");
  expect(api.saveAutomation).toHaveBeenCalledWith(
    null,
    null,
    expect.objectContaining({ enabled: false, sync_scope: "local" }),
  );
});

it("selects synchronized tasks through the machine sidebar and shows empty peers", async () => {
  const sidebar = document.createElement("div");
  const peer = { id: "device-b", name: "Studio", generation: 1 };
  const local: api.AutomationTask = { ...hermes, origin: "agent_hub" };
  vi.mocked(api.getAutomationOverview).mockResolvedValue({
    local_device_name: "Laptop",
    execution_devices: [peer, { ...peer, id: "device-c", name: "Empty" }],
    issues: [],
    hermes_installed: true,
    tasks: [
      local,
      {
        ...local,
        is_package: true,
        id: "remote",
        name: "远端计划",
        status: "read_only",
        can_edit: false,
        can_run: false,
        definition: {
          ...local.definition!,
          sync_scope: "shared",
          execution_device: peer,
        },
      },
    ],
  });
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/automation"]}>
        <SidebarVisibilityContext.Provider
          value={{
            resourcePanelVisible: true,
            setResourcePanelVisible: () => {},
            routeSidebarContainer: sidebar,
          }}
        >
          <Automation />
        </SidebarVisibilityContext.Provider>
      </MemoryRouter>,
    ),
  );
  const choose = async (name: string) =>
    act(async () =>
      Array.from(sidebar.querySelectorAll("button"))
        .find((b) => b.textContent?.includes(name))!
        .click(),
    );
  const directory = sidebar.querySelector<HTMLButtonElement>(
    '[aria-label="目标机器"]',
  )!;
  await act(async () => directory.click());
  await choose("Studio");
  const tree = () => sidebar.querySelector(".group-tree")!;
  const count = () => tree().querySelector(".group-all small")?.textContent;
  expect(count()).toBe("1");
  await act(async () =>
    tree().querySelector<HTMLButtonElement>(".fold")!.click(),
  );
  expect(tree().textContent).toContain("远端计划");
  expect(tree().textContent).not.toContain("仓库审计");
  expect(sidebar.querySelector(".machine-name")?.textContent).toContain(
    "Studio",
  );
  expect(container.querySelector("tbody")?.textContent).toContain("远端计划");
  expect(container.querySelector("tbody")?.textContent).not.toContain(
    "仓库审计",
  );
  let resolveDraft!: (draft: api.AutomationDraft) => void;
  vi.mocked(api.getAutomationCopyDraft).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveDraft = resolve;
      }),
  );
  await ariaClick("创建本机副本 远端计划");
  await act(async () => directory.click());
  await choose("Empty");
  expect(count()).toBe("0");
  expect(tree().querySelector(".member")).toBeNull();
  await act(async () => resolveDraft(local.definition!));
  expect(container.querySelector('[role="dialog"]')).toBeNull();
  expect(container.querySelector("tbody")?.textContent).not.toContain(
    "远端计划",
  );
  await act(async () => directory.click());
  await choose("Laptop");
  expect(count()).toBe("1");
  expect(tree().textContent).not.toContain("远端计划");
  expect(container.querySelector("tbody")?.textContent).toContain("仓库审计");
});
