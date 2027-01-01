import { createRoot } from "react-dom/client";
import { MemoryRouter, useRoutes } from "react-router-dom";
import { makeProject, makeTool } from "../fixtures/workspace";
import { applyTextSize } from "../../src/lib/textScale";
import "../../src/index.css";

// Real components with synthetic IPC; this fixture cannot contact a daemon or account.
const params = new URLSearchParams(location.search);
const storage = new Map<string, string>();
let coreVersion = "0.1.23";
const coreLatest = "0.1.24";
const workspaceOrderStorageKey = "preview:herdr-workspace-order";
const followProjectStorageKey = "preview:herdr-follow-project";
Object.defineProperty(window, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, String(value)),
    removeItem: (key: string) => storage.delete(key),
    clear: () => storage.clear(),
    key: (index: number) => [...storage.keys()][index] ?? null,
    get length() {
      return storage.size;
    },
  },
});
Object.defineProperty(document, "hasFocus", {
  configurable: true,
  value: () => true,
});
Object.defineProperty(document, "visibilityState", {
  configurable: true,
  value: "visible",
});
document.documentElement.classList.toggle(
  "dark",
  params.get("theme") !== "light",
);
const project = { ...makeProject(), path: "/projects/demo" };
const remoteCase = params.has("remote");
const remoteMachine = {
  id: "fixture-core",
  name: "build-host",
  session: null,
  state: "connected",
  version: "0.1.23",
  target: "build.example.invalid",
  why: null,
  temporary: false,
  keeps_running_after_logout: true,
};

const secondRemoteMachine = {
  ...remoteMachine,
  id: "second-fixture",
  name: "test-host",
  version: "0.1.9",
  target: "test.example.invalid",
};
let fixtureMachines = [remoteMachine, secondRemoteMachine];

const sharedReorder = params.has("shared-reorder");
const sharedWorktrees = params.has("shared-worktrees");
const shared = params.has("shared-tabs") || sharedReorder || sharedWorktrees;
const mainSpace = shared ? "hc:space/demo" : "w1";
const mainWorkspace = {
  workspace_id: mainSpace,
  active_tab_id: `${mainSpace}:t1`,
  label: "demo-app",
  directory: project.path,
  branch: "main",
  worktree: {
    repo_key: "demo-repo",
    checkout_path: project.path,
    is_linked_worktree: false,
  },
};
const worktreeWorkspace = {
  workspace_id: sharedReorder || sharedWorktrees ? "hc:space/work-issue" : "w2",
  active_tab_id: "w2:t1",
  label: "work-issue",
  directory: "/projects/demo-work-issue",
  branch: "fix/issue-macos",
  worktree: {
    repo_key: sharedReorder ? "other-repo" : "demo-repo",
    checkout_path: "/projects/demo-work-issue",
    is_linked_worktree: !sharedReorder,
  },
};
const workspaces = [
  mainWorkspace,
  worktreeWorkspace,
  ...Array.from({ length: 12 }, (_, i) => ({
    workspace_id: `w${i + 3}`,
    active_tab_id: `w${i + 3}:t1`,
    label: "Demo workspace " + (i + 3),
    directory: `/projects/demo-${i + 3}`,
    branch: i % 2 ? "feature/terminal" : "main",
  })),
];
const attentionKinds = [
  "permission",
  "question",
  "auth",
  "error",
  undefined,
] as const;
const showAttention = params.has("attention");
const panes = workspaces.map((w, i) => ({
  pane_id: shared && i === 0 ? "hc:t1" : `${w.workspace_id}:p1`,
  workspace_id: w.workspace_id,
  tab_id: w.active_tab_id,
  terminal_id: shared && i === 0 ? "hc:shared-identity" : `native-${i}`,
  cwd: project.path,
  focused: true,
  revision: 1,
  pinned: false,
  agent_status:
    showAttention && i < attentionKinds.length
      ? "blocked"
      : ["idle", "working", "blocked", "done"][i % 4],
  attention_kind: showAttention ? attentionKinds[i] : undefined,
  agent: "codex" as string | null,
  name: `codex-${i + 1}`,
  title:
    showAttention && i === 5
      ? "[ . ] Action Required | Transient title | demo"
      : undefined,
  pane_title:
    showAttention && i === 5
      ? "Shared issue title"
      : shared && i === 0
        ? "MR !101 · CI verification"
        : undefined,
  agent_session: { id: `agent-${i}` },
}));
if (shared) {
  panes.push({
    ...panes[0],
    tab_id: `${mainSpace}:t2`,
    pane_id: "hc:t2",
    agent: null,
  });
  panes.push(
    ...[
      ["t1", "hc:t3", "test-fix"],
      ["t3", "hc:t4", "test-audit"],
      ["t4", "hc:t5", "test-release"],
    ].map(([tab, pane, name]) => ({
      ...panes[0],
      tab_id: `${mainSpace}:${tab}`,
      pane_id: pane,
      name,
      pane_title: pane === "hc:t3" ? "MR !102 · Repair" : undefined,
    })),
  );
}
const menuCalls: { command: string; args: Record<string, unknown> }[] = [];
const openCalls: { command: string; args: Record<string, unknown> }[] = [];
let callbackId = 0;
Object.assign(window, {
  previewMenuCalls: menuCalls,
  previewOpenCalls: openCalls,
  __TAURI_INTERNALS__: {
    metadata: { currentWindow: { label: "main" } },
    transformCallback: () => ++callbackId,
    invoke: async (command: string, args: Record<string, unknown> = {}) => {
      if (
        command === "plugin:clipboard-manager|write_text" ||
        command === "reveal_worktree_entry"
      ) {
        menuCalls.push({ command, args });
        return null;
      }
      if (
        command === "load_project_groups" ||
        command === "save_project_groups"
      ) {
        const key = "preview:groups:" + args.session;
        if (command === "save_project_groups") {
          sessionStorage.setItem(key, JSON.stringify(args.change));
        }
        return JSON.parse(
          sessionStorage.getItem(key) ??
            '{"groups":[],"cli":"agent-hub-cli","revision":"preview","legacy":false}',
        );
      }
      if (command === "get_project_worktrees")
        return [
          {
            path: project.path,
            branch: "main",
            head: null,
            is_main: true,
            locked: false,
            available: true,
          },
          {
            path: worktreeWorkspace.directory,
            branch: worktreeWorkspace.branch,
            head: null,
            is_main: false,
            locked: false,
            available: true,
          },
        ];
      if (
        typeof args.key === "string" &&
        args.key.startsWith("herdr_machine_pins:")
      ) {
        if (command === "get_settings") return sessionStorage.getItem(args.key);
        if (command === "set_settings" && typeof args.value === "string") {
          sessionStorage.setItem(args.key, args.value);
          return null;
        }
      }
      if (command === "get_settings")
        return args.key === "language"
          ? (params.get("language") ?? "zh")
          : args.key === "text_size"
            ? (params.get("text-size") ?? "default")
            : args.key === "herdr_workspace_order"
              ? sessionStorage.getItem(workspaceOrderStorageKey)
              : args.key === "herdr_follow_project"
                ? sessionStorage.getItem(followProjectStorageKey)
                : null;
      if (
        command === "set_settings" &&
        args.key === "herdr_follow_project" &&
        typeof args.value === "string"
      ) {
        sessionStorage.setItem(followProjectStorageKey, args.value);
        return null;
      }
      if (command === "herdr_prepare_session") {
        menuCalls.push({ command, args });
        return "default";
      }
      if (
        command === "set_settings" &&
        args.key === "herdr_workspace_order" &&
        typeof args.value === "string"
      ) {
        sessionStorage.setItem(workspaceOrderStorageKey, args.value);
        return null;
      }
      if (command === "get_projects") return [project];
      if (command === "get_tool_status")
        return [makeTool("codex"), makeTool("claude_code")];
      if (command === "get_active_skill_group") return null;
      if (command === "agent_launch_settings")
        return {
          document: { schema_version: 2, default_agent: "codex" },
          revision: "preview",
          defaults: { codex: "codex --search" },
        };
      if (command === "herdr_check_update")
        return {
          latest_version: coreLatest,
          has_update: coreVersion !== coreLatest,
          managed: false,
          self_update: true,
        };
      if (command === "herdr_detect" || command === "herdr_update") {
        if (command === "herdr_update") {
          menuCalls.push({ command, args });
          coreVersion = coreLatest;
        }
        return { path: "<workspace>/hc", version: coreVersion, managed: false };
      }
      if (
        command === "get_skill_groups" ||
        command === "get_managed_skills" ||
        command === "terminal_list"
      )
        return [];
      if (command === "herdr_machines")
        return remoteCase ? fixtureMachines : [];
      if (command === "herdr_machine_destinations") return [];
      if (command === "herdr_machine_ssh_hosts")
        return [
          {
            alias: "build.example.invalid",
            hostname: "192.0.2.42",
            user: "developer",
            port: 2222,
            identity: null,
          },
          {
            alias: "spare-host",
            hostname: "spare.example.invalid",
            user: "developer",
            port: 22,
            identity: null,
          },
        ];
      if (command === "herdr_machine_manage" && remoteCase) {
        const action = args.action as {
          action: string;
          input?: { target: string };
        };
        if (action.action === "add" && action.input) {
          fixtureMachines = [
            ...fixtureMachines,
            {
              ...remoteMachine,
              id: "added-fixture",
              name: action.input.target,
              target: action.input.target,
            },
          ];
        }
        menuCalls.push({ command, args });
        return fixtureMachines;
      }
      if (command === "herdr_remote_snapshot" && remoteCase) {
        const name = (args.machine as { name?: string }).name;
        const machine =
          fixtureMachines.find((host) => host.name === name) ?? remoteMachine;
        return {
          machine,
          spaces: [
            {
              id: "build",
              name: machine.name === remoteMachine.name ? "" : "Test workspace",
              folder: "/srv/build",
              presentation: {
                directory: "/srv/build/work",
                repository:
                  machine.name === remoteMachine.name
                    ? null
                    : {
                        checkout: "/srv/build",
                        common: "/srv/build/.git",
                        linked: false,
                        branch: "develop",
                        ahead: 1,
                        behind: 0,
                      },
              },
              tabs: [
                {
                  id: "shell",
                  name: "Build shell",
                  layout: { pane: "hc:t7" },
                  panes: [
                    {
                      address: "t7",
                      identity: "remote-shell",
                      name: "Build shell",
                      cwd: "/srv/build/work",
                      status: null,
                      app: null,
                    },
                  ],
                },
              ],
            },
          ],
        };
      }
      if (command === "herdr_remote_file" && remoteCase) {
        const action = args.action as { action: string };
        if (action.action === "list")
          return {
            entries: [{ name: "README.md", directory: false }],
            root: "/srv/build",
            truncated: false,
          };
        if (action.action === "read")
          return { content: "# Remote fixture", revision: "fixture" };
      }
      if (command === "herdr_remote_git" && remoteCase)
        return {
          branch: "develop",
          files: [],
          worktrees: [
            { path: "/srv/build", branch: "develop", available: true },
          ],
          truncated: false,
        };
      if (command === "herdr_remote_attach" && remoteCase) {
        menuCalls.push({ command, args });
        return { id: "remote-viewer", cwd: "/srv/build", project_id: "" };
      }
      if (command === "herdr_inventory" && remoteCase)
        return {
          installed: true,
          core: true,
          core_installed: true,
          sessions: [
            { name: "default", backend: "core", running: true, default: true },
          ],
        };
      if (command === "herdr_inventory")
        return params.has("mixed-sessions") || sharedReorder
          ? {
              installed: true,
              core: true,
              core_installed: true,
              legacy_tui: true,
              sessions: [
                {
                  name: "default",
                  backend: "core",
                  running: true,
                  default: true,
                },
                {
                  name: "hc:review",
                  backend: "core",
                  label: "review",
                  running: true,
                  default: false,
                },
                {
                  name: "tui:default",
                  backend: "tui",
                  label: "default",
                  running: true,
                  default: true,
                },
              ],
            }
          : {
              installed: true,
              core: shared,
              sessions: [{ name: "default", running: true, default: true }],
            };
      if (command === "herdr_manage_space" && sharedReorder) {
        const input = args.input as {
          action: string;
          workspace_id: string;
          over_workspace_id: string;
        };
        const from = workspaces.findIndex(
          (w) => w.workspace_id === input.workspace_id,
        );
        const to = workspaces.findIndex(
          (w) => w.workspace_id === input.over_workspace_id,
        );
        if (input.action === "move" && from >= 0 && to >= 0) {
          const [moved] = workspaces.splice(from, 1);
          workspaces.splice(to, 0, moved);
          menuCalls.push({ command, args });
        }
        return null;
      }
      if (command === "herdr_snapshot")
        return {
          version: "0.9.3",
          workspaces,
          tabs: [
            ...new Map(panes.map((pane) => [pane.tab_id, pane])).values(),
          ].map((pane) => ({
            tab_id: pane.tab_id,
            workspace_id: pane.workspace_id,
            label:
              pane.tab_id === `${mainSpace}:t2`
                ? "Review"
                : pane.tab_id === `${mainSpace}:t3`
                  ? "Audit"
                  : pane.tab_id === `${mainSpace}:t4`
                    ? "Release"
                    : "development",
          })),
          panes,
          agents: panes.filter((pane) => pane.agent),
          layouts: panes.map((p) => ({ tab_id: p.tab_id, zoomed: false })),
        };
      if (command === "herdr_open" || command === "herdr_ensure") {
        openCalls.push({ command, args });
        const pane =
          panes.find((p) => p.pane_id === args.paneId) ||
          panes.find((p) => p.workspace_id === args.workspaceId) ||
          panes[0];
        return {
          project_id: project.id,
          path: project.path,
          target: { session: "default", ...pane },
        };
      }
      if (command === "herdr_action") {
        if (args.action === "pin" || args.action === "unpin") {
          const target = args.target as {
            pane_id: string;
            terminal_id: string;
          };
          const pane = panes.find(
            (pane) =>
              pane.pane_id === target.pane_id &&
              pane.terminal_id === target.terminal_id,
          );
          if (!pane) throw new Error("Terminal identity changed");
          pane.pinned = args.action === "pin";
        }
        return {
          output: "Synthetic output for review\nAll checks passed.",
          target: null,
        };
      }
      if (command === "herdr_start_agent")
        return { target: { session: "default", ...panes[0] }, warning: null };
      if (command === "herdr_terminal_create" || command === "terminal_create")
        return {
          id: `preview-${++callbackId}`,
          project_id: project.id,
          cwd: project.path,
          exited: false,
        };
      if (command === "check_app_update") return { has_update: false };
      if (command === "herdr_sidebar_keys") return "\u0002b";
      return null;
    },
  },
});
const [
  { AppProvider },
  { SidebarHerdr },
  { TerminalWorkspace },
  i18n,
  { herdrModule },
] = await Promise.all([
  import("../../src/context/AppContext"),
  import("../../src/features/herdr/components/SidebarHerdr"),
  import("../../src/components/terminal/TerminalWorkspace"),
  import("../../src/i18n"),
  import("../../src/features/herdr/module"),
]);
await i18n.i18nReady;
applyTextSize(params.get("text-size") ?? "default");
export function WorkbenchFixture() {
  return useRoutes([
    ...(herdrModule.routes ?? []),
    { path: "*", element: <TerminalWorkspace projects={[project]} /> },
  ]);
}

createRoot(document.getElementById("root")!).render(
  <AppProvider>
    <MemoryRouter>
      <div className="fixed inset-0 flex min-h-0 bg-background text-primary">
        <aside className="w-72 shrink-0 border-r border-border">
          <SidebarHerdr active />
        </aside>
        <main className="flex min-w-0 flex-1">
          {remoteCase ? (
            <WorkbenchFixture />
          ) : (
            <TerminalWorkspace projects={[project]} />
          )}
        </main>
      </div>
    </MemoryRouter>
  </AppProvider>,
);
