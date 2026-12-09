import { taskRunPrefix } from "../../src/lib/taskPrompt";
import { gitFixture } from "./git-fixture";
import type {
  RepositoryTask,
  RepositoryRunner,
  TaskBinding,
  PlatformAccountContext,
} from "../../src/lib/tauri";
import {
  makeTaskMetadata,
  makeReviewMetadata,
  makeTaskDevelopment,
} from "../fixtures/repositoryTask";

const bindings: TaskBinding[] = ["github", "gitlab"].map((provider, index) => ({
  id: `00000000-0000-4000-8000-00000000000${index + 1}`,
  project_id: `project-${index}`,
  provider: provider === "github" ? "github" : "gitlab",
  host: provider === "github" ? "github.com" : "gitlab.example.invalid",
  repository: index ? "demo/platform/demo-api" : "demo/demo-web",
  launcher: null,
}));
const accountContexts: PlatformAccountContext[] = [
  {
    id: "default-gitlab",
    provider: "gitlab",
    host: "gitlab.com",
    label: "",
    project_scoped: false,
    remembered: false,
  },
  {
    id: "default-github",
    provider: "github",
    host: "github.com",
    label: "",
    project_scoped: false,
    remembered: false,
  },
  {
    id: "default-gitlab",
    provider: "gitlab",
    host: "gitlab.example.invalid",
    label: "",
    project_scoped: false,
    remembered: false,
  },
];
let activeGithub = "demo";
const callbacks = new Map<string, (event: unknown) => void>();
const sequences = new Map<string, number>();
let nextTerminal = 0;
const statusFixture = new URLSearchParams(location.search).has(
  "task-agent-runs",
);
let installed = !new URLSearchParams(location.search).has("herdr-missing");
function emit(id: string, text: string) {
  const sequence = (sequences.get(id) || 0) + 1;
  sequences.set(id, sequence);
  const bytes = new TextEncoder().encode(text);
  callbacks.get(id)?.({
    kind: "output",
    seq: sequence,
    data: btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join("")),
  });
}
function task(
  binding: TaskBinding,
  index: number,
  review: boolean,
): RepositoryTask {
  return {
    key: `${binding.id}/${index}`,
    binding_id: binding.id,
    project_id: binding.project_id,
    provider: binding.provider,
    host: binding.host,
    repository: binding.repository,
    kind: review ? "review" : "issue",
    number: 120 + index,
    title: [
      "Improve project terminal keyboard input",
      "Keep task filters when returning from details",
      "Clarify repository connection errors",
      "Review the command palette interaction",
    ][index % 4],
    state: index % 3 ? "open" : "closed",
    updated_at: "2026-10-31T09:00:00Z",
    assignees: ["demo"],
    metadata: makeTaskMetadata({
      author: "demo",
      labels: ["parser", "priority::high", "needs review", "regression"],
      milestone: "v2.0",
      created_at: "2026-10-29T09:00:00Z",
      due_date: review ? null : "2026-11-05",
      comment_count: 4,
      task_count: review ? null : 5,
      completed_tasks: review ? null : 3,
      priority: binding.provider === "gitlab" && !review ? "High" : null,
      severity: binding.provider === "gitlab" && !review ? "S2" : null,
      review: review
        ? makeReviewMetadata({
            source_branch: "feature/parser",
            target_branch: "main",
            head_sha: "abcdef1234567890",
            draft: false,
            merge_status: "blocked",
            has_conflicts: false,
            discussions_resolved: false,
            reviewers: ["reviewer"],
            additions: 42,
            deletions: 8,
            changed_files: 3,
            commits: 2,
            pipeline:
              binding.provider === "gitlab"
                ? {
                    name: "Build",
                    status: "failed",
                    url: "https://gitlab.example.invalid/team/demo/-/pipelines/1",
                    sha: null,
                  }
                : null,
          })
        : null,
    }),
    url: `https://${binding.host}/${binding.repository}/issues/${120 + index}`,
  };
}
/** Synthetic IPC only: never starts a process, downloads a tool or reads credentials. */
export function taskTerminalFixture(
  command: string,
  raw: unknown,
): { handled: boolean; value?: unknown } {
  const args = typeof raw === "object" && raw !== null ? raw : {};
  const git = gitFixture(command, raw);
  if (git.handled) return git;
  if (command === "platform_account_contexts")
    return { handled: true, value: [...accountContexts] };
  if (command === "platform_account_cancel") return { handled: true };
  if (
    [
      "platform_account_list",
      "platform_account_switch",
      "platform_account_token_login",
    ].includes(command)
  ) {
    const target =
      "target" in args && args.target && typeof args.target === "object"
        ? args.target
        : {};
    const provider =
      "provider" in target && target.provider === "gitlab"
        ? "gitlab"
        : "github";
    const host =
      "host" in target && typeof target.host === "string"
        ? target.host
        : "github.com";
    if (host === "gitlab.com" && command === "platform_account_list")
      return { handled: true, value: [] };
    if (
      command === "platform_account_switch" &&
      "username" in args &&
      typeof args.username === "string"
    )
      activeGithub = args.username;
    if (
      command === "platform_account_token_login" &&
      !accountContexts.some(
        (context) => context.host === host && context.provider === provider,
      )
    )
      accountContexts.push({
        id: `default-${provider}`,
        provider,
        host,
        label: "",
        project_scoped: false,
        remembered: true,
      });
    return {
      handled: true,
      value: (provider === "github"
        ? [activeGithub, activeGithub === "demo" ? "reviewer" : "demo"]
        : ["demo"]
      ).map((username, index) => ({
        host,
        username,
        active: index === 0,
        authenticated: true,
        switchable: provider === "github",
      })),
    };
  }
  if (command === "platform_account_forget") {
    const target =
      "target" in args && args.target && typeof args.target === "object"
        ? args.target
        : {};
    const index = accountContexts.findIndex(
      (context) =>
        context.remembered && "host" in target && context.host === target.host,
    );
    if (index >= 0) accountContexts.splice(index, 1);
    return { handled: true };
  }
  if (command === "task_bindings")
    return { handled: true, value: [...bindings] };
  if (command === "task_schedule_progress") {
    return {
      handled: true,
      value: {
        total: 6,
        finished: 4,
        running: 1,
        waiting: 1,
        status: "running",
        limited: false,
      },
    };
  }
  if (command === "task_schedules") {
    const binding = bindings.find(
      (binding) => "bindingId" in args && binding.id === args.bindingId,
    );
    if (!binding)
      return { handled: true, value: { items: [], limited: false } };
    const gitlab = binding.provider === "gitlab";
    return {
      handled: true,
      value: {
        limited: false,
        items: [
          {
            id: "75",
            title: gitlab ? "每日自动检查" : "Scheduled checks",
            rules: [
              { cron: "0 1 * * *", timezone: gitlab ? "Asia/Shanghai" : "UTC" },
            ],
            target: gitlab ? "dev" : "main",
            active: true,
            last_status: gitlab ? "running" : "in_progress",
            last_run_id: 450,
            last_run_url: null,
            next_run_at: gitlab ? "2026-11-23T01:00:00+08:00" : null,
            owner: gitlab ? "Demo Owner" : null,
            url: `https://${binding.host}/${binding.repository}/${gitlab ? "-/pipeline_schedules" : "actions"}`,
          },
        ],
      },
    };
  }
  if (command === "task_runners") {
    const binding = bindings.find(
      (binding) => "bindingId" in args && binding.id === args.bindingId,
    );
    if (!binding)
      throw {
        kind: "not_connected",
        message: "Demo repository is not connected",
      };
    const github = binding.provider === "github";
    const runner: RepositoryRunner = {
      id: 128,
      name: github ? "desktop-macos" : "linux-build",
      short_id: github ? null : "demo1234",
      created_by: github ? null : "Demo Creator",
      created_at: github ? null : "2026-11-01T08:00:00Z",
      state: github ? "online" : "stale",
      paused: github ? null : true,
      busy: github ? true : false,
      os: github ? "macOS" : null,
      scope: github ? null : "project",
      can_update: !github,
      can_delete: !github,
      description: github ? null : "linux-build",
      owner_project: github ? null : "demo/platform/demo-api",
      run_untagged: github ? null : true,
      protected: github ? null : false,
      labels: github
        ? ["self-hosted", "ARM64", "local-macos-full-test-ci"]
        : null,
      contacted_at: null,
    };
    return {
      handled: true,
      value:
        "runnerId" in args
          ? {
              ...runner,
              os: "Linux",
              labels: ["linux-ci"],
              contacted_at: "2026-11-21T08:30:00Z",
            }
          : {
              items: github
                ? [runner]
                : [
                    runner,
                    {
                      ...runner,
                      id: 129,
                      name: "shared-instance",
                      scope: "instance",
                    },
                  ],
              assignable: github
                ? null
                : [{ ...runner, id: 130, name: "Available project runner" }],
              can_create_runner: !github,
              identity: github ? activeGithub : "demo",
              limited: false,
            },
    };
  }
  if (command === "herdr_inventory")
    return {
      handled: true,
      value: {
        installed: true,
        sessions: statusFixture
          ? [{ name: "default", backend: "core", running: true, default: true }]
          : [],
      },
    };
  if (command === "herdr_snapshot" && statusFixture)
    return {
      handled: true,
      value: {
        workspaces: [],
        agents: [
          {
            pane_id: "hc:task-working",
            terminal_id: "hc:task-working",
            workspace_id: "hc:demo-web",
            tab_id: "hc:task-working",
            cwd: "/projects/demo-web",
            agent_session: null,
            name: `${taskRunPrefix(task(bindings[0], 1, false))}-abcdef`,
            revision: 1,
            agent_status: "working",
          },
          {
            pane_id: "hc:task-blocked",
            terminal_id: "hc:task-blocked",
            workspace_id: "hc:demo-web",
            tab_id: "hc:task-blocked",
            cwd: "/projects/demo-web",
            agent_session: null,
            name: `${taskRunPrefix(task(bindings[0], 2, false))}-abcdef`,
            revision: 1,
            agent_status: "blocked",
          },
        ],
      },
    };
  if (command === "task_list" || command === "task_issue_counts") {
    const binding =
      bindings.find(
        (binding) => "bindingId" in args && binding.id === args.bindingId,
      ) || bindings[0];
    const review =
      "filters" in args &&
      typeof args.filters === "object" &&
      args.filters !== null &&
      "kind" in args.filters &&
      args.filters.kind === "review";
    const filters =
      "filters" in args &&
      typeof args.filters === "object" &&
      args.filters !== null
        ? args.filters
        : {};
    const items = Array.from({ length: 4 }, (_, index) =>
      task(binding, index + 1, review),
    ).filter((item) => {
      const state =
        command === "task_list" && "state" in filters ? filters.state : "all";
      if (state === "open" && item.state !== "open") return false;
      if (state === "closed" && item.state !== "closed") return false;
      if (state === "merged" || state === "draft") return false;
      if ("personal" in filters && filters.personal === "mentioned")
        if (item.number % 2 !== 0) return false;
      if (
        "labels" in filters &&
        Array.isArray(filters.labels) &&
        !filters.labels.every(
          (label) =>
            typeof label === "string" && item.metadata?.labels.includes(label),
        )
      )
        return false;
      for (const key of ["author", "assignee"] as const) {
        if (
          key in filters &&
          typeof filters[key] === "string" &&
          filters[key] &&
          !["@me", "demo"].includes(filters[key])
        )
          return false;
      }
      return (
        !("text" in filters) ||
        typeof filters.text !== "string" ||
        item.title.toLowerCase().includes(filters.text.toLowerCase())
      );
    });
    if (command === "task_issue_counts")
      return {
        handled: true,
        value: {
          open: items.filter((item) => item.state === "open").length,
          closed: items.filter((item) => item.state === "closed").length,
        },
      };
    return {
      handled: true,
      value: {
        items,
        identity: "demo",
        has_more: false,
        limited: false,
      },
    };
  }
  if (command === "task_detail") {
    const query =
      "query" in args && typeof args.query === "object" && args.query !== null
        ? args.query
        : {};
    const binding =
      bindings.find(
        (binding) => "binding_id" in query && binding.id === query.binding_id,
      ) || bindings[0];
    const index =
      "number" in query && typeof query.number === "number"
        ? query.number - 120
        : 1;
    return {
      handled: true,
      value: {
        summary: task(
          binding,
          index,
          "kind" in query && query.kind === "review",
        ),
        body: "## Expected behavior\n\nKeep the terminal spacious and preserve the current input.\n\n- Open the correct project\n- Inspect and copy the task context\n- Continue work in a normal Shell",
        comments: [
          {
            id: 1,
            author: "demo",
            body: "Please verify keyboard navigation and the narrow layout.",
            updated_at: "2026-10-31T09:00:00Z",
          },
        ],
        has_more_comments: false,
        development: makeTaskDevelopment({
          files: [
            {
              path: "src/parser.rs",
              status: "modified",
              additions: 1,
              deletions: 0,
              patch:
                '@@ -1,3 +1,4 @@\n pub fn parse(input: &str) -> Result<&str, &\'static str> {\n+    if input.is_empty() { return Err("empty input"); }\n     Ok(input.trim())\n }\n',
            },
          ],
          commits: [
            {
              sha: "abcdef1234567890",
              message: "Handle empty parser input",
              author: "demo",
              created_at: "2026-10-31T09:00:00Z",
              url: "",
            },
          ],
          approvals_required: 2,
          approvals_left: 1,
          checks: [
            {
              name: "Unit tests",
              status: "failure",
              url: "https://git.example.invalid/checks/1",
              sha: "abcdef1234567890",
            },
            {
              name: "Build",
              status: "success",
              url: "https://git.example.invalid/checks/2",
              sha: "abcdef1234567890",
            },
          ],
          related: [
            {
              title: "Handle empty parser input",
              kind: "closes",
              number: 3,
              url: "https://git.example.invalid/demo/parser/issues/3",
            },
          ],
          reviews: [
            {
              author: "reviewer",
              state: "CHANGES_REQUESTED",
              body: 'Handle the empty input before trimming.\n\n```rust\nif input.is_empty() { return Err("empty input"); }\n```',
              url: "",
              submitted_at: "2026-10-31T10:00:00Z",
              path: "src/parser.rs",
              line: 2,
              resolved: false,
            },
          ],
        }),
      },
    };
  }
  if (
    command === "task_cancel" ||
    command === "terminal_ack" ||
    command === "terminal_resize"
  )
    return { handled: true };
  if (command === "terminal_project_directory")
    return {
      handled: true,
      value: "worktreePath" in args ? args.worktreePath : "~/projects/demo-web",
    };
  if (command === "terminal_list") return { handled: true, value: [] };
  if (command === "terminal_create" || command === "platform_account_login") {
    const id = `preview-${++nextTerminal}`;
    if (
      "events" in args &&
      typeof args.events === "object" &&
      args.events !== null &&
      "onmessage" in args.events &&
      typeof args.events.onmessage === "function"
    ) {
      const channel = args.events;
      callbacks.set(id, (event) => {
        if (typeof channel.onmessage === "function") channel.onmessage(event);
      });
    }
    setTimeout(
      () =>
        emit(
          id,
          command === "platform_account_login"
            ? "First copy your one-time code: DEMO-1234\r\nPress Enter to open https://github.com/login/device in your browser..."
            : "\x1b[36mAgentHub terminal · synthetic preview\x1b[0m\r\n~/projects/demo-web $ ",
        ),
      80,
    );
    return {
      handled: true,
      value: {
        id,
        project_id: "project-0",
        cwd: "worktreePath" in args ? args.worktreePath : "~/projects/demo-web",
        exited: false,
      },
    };
  }
  if (command === "terminal_write") {
    if (
      "id" in args &&
      typeof args.id === "string" &&
      "data" in args &&
      typeof args.data === "string"
    )
      emit(args.id, args.data.replace(/\r/g, "\r\n~/projects/demo-web $ "));
    return { handled: true };
  }
  if (command === "terminal_close") {
    if ("id" in args && typeof args.id === "string") callbacks.delete(args.id);
    return { handled: true };
  }
  if (command === "terminal_launch_state")
    return {
      handled: true,
      value: { ready: true, revision: 0, herdr_active: false },
    };
  if (command === "herdr_detect")
    return {
      handled: true,
      value: installed
        ? { path: "<managed>/herdr", version: "0.9.4", managed: true }
        : null,
    };
  if (command === "herdr_install" || command === "herdr_update")
    return {
      handled: true,
      value: new Promise((resolve) =>
        setTimeout(() => {
          installed = true;
          resolve({ path: "<managed>/herdr", version: "0.9.5", managed: true });
        }, 1500),
      ),
    };
  if (command === "herdr_check_update")
    return {
      handled: true,
      value: { latest_version: "0.9.5", has_update: true, managed: true },
    };
  if (
    command === "plugin:clipboard-manager|write_text" ||
    command === "plugin:opener|open_url"
  )
    return { handled: true };
  return { handled: false };
}
