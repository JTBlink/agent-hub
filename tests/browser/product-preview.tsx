import contentFiles from "../../src-tauri/default-content.json";
import bundledSkills from "virtual:agent-hub-recommended-skills";
import { mockWindows } from "@tauri-apps/api/mocks";
import { fleetSnapshot, scheduledReviews } from "./product-screenshot-fixtures";
import { worktreeFixture } from "./worktree-fixture";
import { taskTerminalFixture } from "./task-terminal-fixture";
import { teamFixture } from "./agent-team-fixture";
import React from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes, Outlet } from "react-router-dom";
import { PreviewRouteMarker } from "./PreviewRouteMarker";
import type {
  ManagedSkill,
  Project,
  SkillGroup,
  ToolInfo,
  AutomationTask,
  AutomationDraft,
  AutomationTemplate,
} from "../../src/lib/tauri";
import "../../src/index.css";

const publishedSkills = bundledSkills.map((skill) => ({
  ...skill,
  rel_path: skill.repo_path.slice("skills/".length),
}));

const networkManifestCatalog = JSON.parse(
  contentFiles["automations/system/network-reset/config/catalog.json"],
);
const diskCleanupManifestPackage = JSON.parse(
  contentFiles["automations/system/disk-cleanup/config/task.json"],
);
const issueManifestPackage = JSON.parse(
  contentFiles[
    "automations/engineering/agent-issue-processing/config/task.json"
  ],
);
const mrManifestPackage = JSON.parse(
  contentFiles["automations/engineering/agent-mr-processing/config/task.json"],
);
const maintenanceManifestPackage = JSON.parse(
  contentFiles["automations/engineering/agent-maintenance/config/task.json"],
);
const networkManifestPackage = JSON.parse(
  contentFiles["automations/system/network-reset/config/task.json"],
);
const networkLauncher =
  contentFiles["automations/system/network-reset/scripts/network-reset.py"];
const networkSetup =
  contentFiles["automations/system/network-reset/scripts/setup.sh"];
const networkReset =
  contentFiles["automations/system/network-reset/scripts/reset.sh"];
const networkReadme = contentFiles["automations/system/network-reset/TASK.md"];
const maintenanceManifestCatalog = JSON.parse(
  contentFiles["automations/engineering/agent-maintenance/config/catalog.json"],
);
const mrManifestCatalog = JSON.parse(
  contentFiles[
    "automations/engineering/agent-mr-processing/config/catalog.json"
  ],
);
const mrPrompt =
  contentFiles["automations/engineering/agent-mr-processing/prompts/prompt.md"];
const mrConfig =
  contentFiles["automations/engineering/agent-mr-processing/config/agent.json"];
const issueManifestCatalog = JSON.parse(
  contentFiles[
    "automations/engineering/agent-issue-processing/config/catalog.json"
  ],
);
const issuePrompt =
  contentFiles[
    "automations/engineering/agent-issue-processing/prompts/prompt.md"
  ];
const issueConfig =
  contentFiles[
    "automations/engineering/agent-issue-processing/config/agent.json"
  ];
const diskCleanupManifestCatalog = JSON.parse(
  contentFiles["automations/system/disk-cleanup/config/catalog.json"],
);
const diskCleanupScript =
  contentFiles["automations/system/disk-cleanup/scripts/disk-cleanup.py"];
const herdrScript = contentFiles["automations/_shared/agent-entry.py"];
const maintenancePrompt =
  contentFiles["automations/engineering/agent-maintenance/prompts/prompt.md"];
const maintenanceConfig =
  contentFiles["automations/engineering/agent-maintenance/config/agent.json"];

const networkManifest = {
  ...networkManifestCatalog,
  ...networkManifestPackage.draft,
  version: networkManifestPackage.version,
};
const maintenanceManifest = {
  ...maintenanceManifestCatalog,
  ...maintenanceManifestPackage.draft,
  version: maintenanceManifestPackage.version,
};
const mrManifest = {
  ...mrManifestCatalog,
  ...mrManifestPackage.draft,
  version: mrManifestPackage.version,
};
const issueManifest = {
  ...issueManifestCatalog,
  ...issueManifestPackage.draft,
  version: issueManifestPackage.version,
};
const diskCleanupManifest = {
  ...diskCleanupManifestCatalog,
  ...diskCleanupManifestPackage.draft,
  version: diskCleanupManifestPackage.version,
};
const previewAgentTemplates: AutomationTemplate[] = [
  {
    manifest: maintenanceManifest,
    prompt: maintenancePrompt,
    config: maintenanceConfig,
  },
  { manifest: mrManifest, prompt: mrPrompt, config: mrConfig },
  { manifest: issueManifest, prompt: issuePrompt, config: issueConfig },
].map(({ manifest, prompt, config }) => ({
  id: manifest.id,
  title: manifest.title.zh,
  description: manifest.description.zh,
  draft: {
    package_options: {
      version: manifest.version,
      dependencies: [],
      hermes: null,
    },
    name: manifest.title.zh,
    provider: "system",
    content: "sh './scripts/run.sh'",
    workdir: null,
    script_dir: null,
    schedule: { kind: "hourly", minute: manifest.schedule.minute },
    enabled: true,
    files: [
      { path: "scripts/agent.py", content: herdrScript },
      { path: "prompts/prompt.md", content: prompt },
      {
        path: "config/prompt-variants.json",
        content: JSON.stringify({
          version: 1,
          active_id: "inspect",
          variants: [
            { id: "inspect", name: "仅检查" },
            {
              id: "repair",
              name: "检查后修复",
              content:
                "先检查本轮指定项目，确认问题并记录证据后，按项目规范修复并验证。",
            },
          ],
        }),
      },
      { path: "config/agent.json", content: config },
      {
        path: "scripts/run.sh",
        content:
          'exec "${AGENT_HUB_PYTHON:-python3}" "$AGENT_HUB_TASK_DIR/scripts/agent.py"',
      },
    ],
  },
}));

// Documentation-only fixture: current product components, synthetic data, no disk access.
const previewParams = new URLSearchParams(location.search);
if (previewParams.has("capture")) {
  const style = document.createElement("style");
  style.textContent =
    "*,*::before,*::after{transition:none!important;animation:none!important}";
  document.head.append(style);
}
const automationPreferences = new Map<string, string>();
const automationTasks: AutomationTask[] = [
  {
    id: "launchd:backup",
    name: "每日项目备份",
    identifier: null,
    bundle_id: null,
    icon: null,
    source: "launchd",
    origin: "external",
    can_edit: false,
    can_run: false,
    definition: null,
    revision: null,
    is_builtin: false,
    schedule: "Hour=18 Minute=0",
    project: "~/projects/demo-web",
    status: "active",
    next_run: null,
    last_run: null,
    last_result: null,
    command: "/bin/sh ~/scripts/backup.sh",
    prompt: null,
    location: "~/Library/LaunchAgents/org.example.backup.plist",
  },
  {
    id: "hermes:audit",
    name: "工作日仓库审计",
    identifier: null,
    bundle_id: null,
    icon: null,
    source: "hermes",
    origin: "external",
    can_edit: false,
    can_run: false,
    definition: null,
    revision: null,
    is_builtin: false,
    schedule: "0 9 * * 1-5",
    project: "~/projects/demo-web",
    status: "active",
    next_run: "2026-10-28T09:00:00+08:00",
    last_run: "2026-10-27T09:00:00+08:00",
    last_result: "ok",
    command: null,
    prompt:
      "检查仓库运行状况、依赖更新、失败的测试与 lint/类型检查状态。汇总发现的问题，并建议下一步行动。",
    location: "~/.hermes/cron/jobs.json",
  },
  {
    id: "hermes:health",
    name: "项目健康检查",
    identifier: null,
    bundle_id: null,
    icon: null,
    source: "hermes",
    origin: "external",
    can_edit: false,
    can_run: false,
    definition: null,
    revision: null,
    is_builtin: false,
    schedule: "@every 30m",
    project: "~/projects/demo-api",
    status: "paused",
    next_run: null,
    last_run: "2026-10-26T14:30:00+08:00",
    last_result: "ok",
    command: null,
    prompt: "检查项目健康状况并生成简明报告。",
    location: "~/.hermes/cron/jobs.json",
  },
  {
    id: "cron:cleanup",
    name: "清理临时构建产物",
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
    schedule: "0 2 * * 0",
    project: null,
    status: "unknown",
    next_run: null,
    last_run: null,
    last_result: null,
    command: "/bin/sh ~/scripts/cleanup.sh",
    prompt: null,
    location: "crontab",
  },
];
if (previewParams.has("system-launchd"))
  automationTasks.push({
    id: "launchd:system-audit",
    name: "Scheduled Tasks · System Audit",
    identifier: "org.example.system-audit",
    bundle_id: null,
    icon: null,
    source: "launchd",
    origin: "external",
    can_edit: true,
    can_run: true,
    requires_admin: true,
    definition: {
      name: "Scheduled Tasks · System Audit",
      provider: "system",
      content: "'/usr/local/libexec/example-audit'",
      workdir: null,
      schedule: { kind: "daily", hour: 7, minute: 0, weekdays: false },
      enabled: true,
    },
    revision: 42,
    is_builtin: false,
    schedule: "Hour=7 Minute=0",
    project: null,
    next_run: null,
    last_run: null,
    status: "active",
    last_result: "0",
    command: "/usr/local/libexec/example-audit",
    prompt: null,
    location: "/Library/LaunchDaemons/org.example.system-audit.plist",
  });

// Explicit synthetic creation record for previewing AgentHub ownership.
automationTasks[0] = {
  ...automationTasks[0],
  id: "agent_hub:11111111-1111-4111-8111-111111111111",
  origin: "agent_hub",
  last_run: "2026-10-27T09:00:00+08:00",
  last_result: "0",
  can_edit: true,
  can_run: true,
  revision: 1,
  definition: {
    name: "每日项目备份",
    provider: "system",
    content: "/bin/sh ~/scripts/backup.sh",
    workdir: "~/projects/demo-web",
    schedule: { kind: "daily", hour: 18, minute: 0, weekdays: false },
    enabled: true,
  },
};
for (const task of automationTasks.filter((task) => task.source === "hermes")) {
  task.can_edit = true;
  task.can_run = true;
  task.definition = {
    name: task.name,
    provider: "hermes",
    content: task.prompt ?? "",
    workdir: task.project,
    schedule: { kind: "custom", expression: task.schedule },
    enabled: task.status !== "paused",
  };
}
automationTasks.push({
  ...automationTasks[0],
  id: "launchd:demo-updater",
  origin: "external",
  can_edit: false,
  can_run: false,
  definition: null,
  revision: null,
  name: "示例输入法",
  identifier: "org.example.DemoUpdater.wake",
  bundle_id: "org.example.DemoUpdater",
  icon: "/icons/32x32.png",
  location: "~/Library/LaunchAgents/org.example.DemoUpdater.wake.plist",
});
automationTasks.push({
  ...automationTasks[0],
  id: "launchd:builtin",
  origin: "external",
  can_edit: false,
  can_run: false,
  definition: null,
  revision: null,
  name: "System Maintenance",
  identifier: "com.apple.maintenance",
  is_builtin: true,
  location: "/System/Library/LaunchDaemons/com.apple.maintenance.plist",
});
if (previewParams.has("scheduled-reviews"))
  automationTasks.push(...scheduledReviews(automationTasks[0]));
const empty = previewParams.has("empty");
const showUndeployed = previewParams.has("undeployed");
const timestamp = 1791676800;
const groupNames = ["开发", "设计", "研究"];
if (previewParams.has("many-groups"))
  groupNames.push(
    "自动化",
    "文档",
    "数据",
    "测试",
    "运维",
    "工具",
    "写作",
    "协作",
    "效率",
    "归档",
  );
let groups: SkillGroup[] = groupNames.map((name, index) => ({
  id: `group-${index}`,
  name,
  description: null,
  icon: null,
  sort_order: index,
  skill_count: 4,
  created_at: timestamp,
  updated_at: timestamp,
}));
const tools: ToolInfo[] = [
  ["claude_code", "Claude Code"],
  ["codex", "Codex"],
  ["cursor", "Cursor"],
  ["opencode", "OpenCode"],
  ["hermes", "Hermes Agent"],
].map(([key, display_name]) => ({
  key,
  display_name,
  installed: true,
  enabled: true,
  skills_dir: `~/demo/${key}/skills`,
  is_custom: false,
  has_path_override: false,
  project_relative_skills_dir: ".agents/skills",
  has_project_path_override: false,
  category: key === "hermes" ? "lobster" : "coding",
}));
const entries = [
  ["code-review", "检查代码变更，关注可维护性、边界行为与回归风险。", "开发"],
  [
    "frontend-design",
    "设计清晰、有辨识度的界面，建立一致的视觉与交互语言。",
    "设计",
  ],
  ["research", "围绕问题收集一手资料，整理证据并形成可追溯的结论。", "研究"],
  ["diagnosing-bugs", "从可复现的行为出发，定位原因并验证修复效果。", "开发"],
  ["ui-ux-pro-max", "检查信息层级、布局、色彩、可访问性与交互反馈。", "设计"],
  ["docx", "创建与编辑文档，统一标题、段落、表格和页面格式。", "研究"],
  ["tdd", "用行为测试描述需求，逐步完成实现与重构。", "开发"],
  ["diagram-generator", "将流程与系统关系整理为易于理解的图示。", "设计"],
  ["pdf", "读取、合并与整理 PDF 内容，提取需要的文档信息。", "研究"],
  ["code-simplifier", "简化复杂逻辑，减少重复，保持公开行为一致。", "开发"],
  ["prototype", "用小型原型验证设计想法，快速获得可观察的反馈。", "设计"],
  ["xlsx", "整理表格与数据，使用公式生成清晰的分析结果。", "研究"],
];
const skills: ManagedSkill[] = entries.map(
  ([name, description, tag], index) => ({
    id: `skill-${index}`,
    name,
    description,
    version: "1.0.0",
    source_type: "local",
    source_ref: `~/demo/skills/${name}`,
    source_ref_resolved: `~/demo/skills/${name}`,
    source_subpath: null,
    source_branch: null,
    source_revision: null,
    source_agent: null,
    remote_revision: null,
    update_status: "up_to_date",
    last_checked_at: timestamp,
    last_check_error: null,
    central_path: `~/.agent-hub/skills/${name}`,
    enabled: true,
    created_at: timestamp,
    updated_at: timestamp - index * 60,
    status: "ok",
    targets: (showUndeployed && index >= 5
      ? []
      : tools.slice(0, (index % 3) + 1)
    ).map((tool) => ({
      id: `${index}-${tool.key}`,
      skill_id: `skill-${index}`,
      tool: tool.key,
      target_path: `${tool.skills_dir}/${name}`,
      mode: "symlink",
      status: "ok",
      synced_at: timestamp,
    })),
    skill_group_ids:
      previewParams.has("ungrouped") && index >= 8
        ? []
        : [groups[index % 3].id],
    tags: previewParams.has("many-tags")
      ? [tag, ...Array.from({ length: 9 }, (_, i) => `demo-tag-${i + 1}`)]
      : [tag],
  }),
);
const projects: Project[] = (
  previewParams.has("many-projects")
    ? Array.from({ length: 12 }, (_, i) => `demo-project-${i + 1}`)
    : ["demo-web", "demo-api"]
).map((name, index) => ({
  id: `project-${index}`,
  name,
  path: `~/projects/${name}`,
  workspace_type: "project",
  linked_agent_name: null,
  supports_skill_toggle: true,
  sort_order: index,
  skill_count: 4,
  sync_health: {
    in_sync: 4,
    project_newer: 0,
    center_newer: 0,
    diverged: 0,
    project_only: 0,
  },
  created_at: timestamp,
  updated_at: timestamp,
}));
const contributionSyncSettings = new Map<
  "github" | "gitlab",
  {
    schedule: "daily" | "six_hours" | "paused";
    concurrency: number;
    vendor_directories: string[];
  }
>();
const previewCallbacks = new Map<number, (message: unknown) => void>();
const previewEventListeners = new Map<string, number[]>();
/** Platforms whose `?sync=demo` run has finished and now have a report to show. */
const previewSynced = new Set<"github" | "gitlab">();
/** Orders preview sync changes the way the backend does, across repeated syncs. */
let previewSyncSequence = 0;
type PreviewScope = "member" | { selected: string[] };
let gitlabScope: PreviewScope = "member";
const previewRepos = {
  host: "gitlab.example.invalid",
  members: [
    {
      id: 1,
      name: "orbit/gateway",
      description: "API routing and service discovery",
    },
    { id: 3, name: "orbit/web-console", description: "Administration console" },
    { id: 4, name: "platform/identity" },
  ],
  others: [
    {
      id: 2,
      name: "shared/components",
      description: "Shared interface components and design tokens",
    },
    { id: 5, name: "tools/release-scripts" },
    {
      id: 6,
      name: "platform/search-indexer",
      description: "Indexing and search for the developer portal",
    },
  ],
  failure: null,
};
let nextPreviewCallback = 1;
const demoNames = [
  "orbit/gateway",
  "orbit/billing-service",
  "orbit/web-console",
  "platform/identity",
  "platform/search-indexer",
  "platform/notification-hub",
  "tools/release-scripts",
  "tools/lint-presets",
  "mobile/companion-app",
  "data/warehouse-jobs",
];
/** `?sync=demo` streams scanning progress like a real multi-repository sync. */
async function streamPreviewSync(provider: "github" | "gitlab", host: string) {
  const emit = (sequence: number, change: object) =>
    previewEventListeners.get("contribution-sync")?.forEach((listener) =>
      previewCallbacks.get(listener)?.({
        event: "contribution-sync",
        id: listener,
        payload: { provider, sequence, ...change },
      }),
    );
  const send = (progress: unknown) =>
    emit(++previewSyncSequence, { kind: "progress", progress });
  const finish = () => {
    previewSynced.add(provider);
    emit(++previewSyncSequence, { kind: "finished", failed: false });
  };
  // Without `?sync=demo` a refresh completes at once, as an unchanged platform would.
  if (previewParams.get("sync") !== "demo") {
    await Promise.resolve();
    finish();
    return;
  }
  const outcomes = ["synced", "unchanged", "idle", "idle", "synced", "failed"];
  const names = Array.from(
    { length: 48 },
    (_, index) =>
      `${demoNames[index % demoNames.length]}${index < demoNames.length ? "" : `-${Math.floor(index / demoNames.length) + 1}`}`,
  );
  send({ stage: "discovering", host });
  await new Promise((done) => setTimeout(done, 1200));
  for (let completed = 0; completed <= names.length; completed += 2) {
    const finished = names
      .slice(Math.max(0, completed - 2), completed)
      .map((name, offset) => {
        const outcome = outcomes[(completed + offset) % outcomes.length];
        const active = outcome === "synced" || outcome === "unchanged";
        return {
          name,
          outcome,
          commits: active ? ((completed * 7) % 23) + 1 : 0,
          requests: active ? completed % 4 : 0,
          failure: outcome === "failed" ? "rate_limit" : null,
        };
      });
    send({
      stage: "scanning",
      host,
      completed,
      total: names.length,
      inventory:
        completed === 0
          ? names.map((name, index) => ({ id: index + 1, name }))
          : undefined,
      active: names.slice(completed, completed + 4),
      finished,
    });
    await new Promise((done) => setTimeout(done, 450));
  }
  send({ stage: "finalizing", host });
  await new Promise((done) => setTimeout(done, 600));
  finish();
}
/** Register a preview sync the way the backend does: its snapshot first, then its events. */
function startPreviewSync(provider: "github" | "gitlab") {
  const snapshot = {
    sequence: ++previewSyncSequence,
    scope: provider === "gitlab" ? gitlabScope : "member",
    started_at: Date.now(),
    scan_started_at: null,
    progress: null,
    finished: [],
  };
  setTimeout(
    () => void streamPreviewSync(provider, `${provider}.example.invalid`),
  );
  return snapshot;
}
Object.assign(window, {
  __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => {} },
  __TAURI_INTERNALS__: {
    transformCallback: (callback?: (message: unknown) => void) => {
      const id = nextPreviewCallback++;
      if (callback) previewCallbacks.set(id, callback);
      return id;
    },
    unregisterCallback: () => {},
    invoke: async (
      command: string,
      args?: {
        key?: string;
        value?: string;
        id?: string;
        ids?: string[];
        draft?: AutomationDraft;
        provider?: "github" | "gitlab";
        scope?: PreviewScope;
        event?: string;
        handler?: number;
        settings?: {
          schedule: "daily" | "six_hours" | "paused";
          concurrency: number;
          vendor_directories: string[];
        };
      },
    ) => {
      if (
        ["agents", "messages", "workflows"].includes(
          previewParams.get("view") ?? "",
        ) ||
        previewParams.has("workspace-chat")
      ) {
        const response = teamFixture(command, args);
        if (response.handled) return response.value;
      }
      const worktreePreview = worktreeFixture(command, args);
      if (worktreePreview.handled) return worktreePreview.value;
      const taskPreview = taskTerminalFixture(command, args);
      if (taskPreview.handled) return taskPreview.value;
      switch (command) {
        case "fleet_monitor_snapshot":
          return fleetSnapshot();
        case "fleet_monitor_settings":
          return { background: true, notifications: false };
        case "fleet_monitor_active_count":
          return 0;
        case "contribution_repository_choices":
          return [previewRepos];
        case "contribution_sync":
          if (args?.provider === "gitlab" && args.scope)
            gitlabScope = args.scope;
          return startPreviewSync(args?.provider ?? "github");
        case "contribution_state": {
          const provider = args?.provider ?? "github";
          const github = provider === "github";
          const date = "2026-12-12T02:41:00Z";
          // `?sync=demo` opens without a report, ready for a manual sync.
          if (
            previewParams.get("sync") === "demo" &&
            !previewSynced.has(provider)
          ) {
            return {
              sequence: previewSyncSequence,
              report: null,
              sync: null,
              failed: false,
              synced_at: null,
            };
          }
          const author = {
            id: "account:1",
            name: "Demo contributor",
            login: "demo",
          };
          const report = {
            provider,
            scope: github ? "member" : gitlabScope,
            anchor: "2026-12-12",
            sources: [
              {
                host: github
                  ? "github.example.invalid"
                  : "gitlab.example.invalid",
                username: "demo",
                updated_at: date,
                failure: null,
                repositories: [
                  {
                    repository: {
                      id: 1,
                      name: github ? "atlas/workbench" : "orbit/gateway",
                      description: previewRepos.members[0].description,
                      branch: "main",
                    },
                    failure: null,
                    commits: [
                      {
                        sha: "a".repeat(40),
                        title: "Update activity feed",
                        date,
                        author,
                        code: {
                          additions: github ? 43 : 200,
                          deletions: 9,
                          tests: 12,
                          partial: false,
                        },
                        lines: { additions: github ? 55 : 212, deletions: 9 },
                        vendor: { additions: 0, deletions: 0 },
                      },
                    ],
                    requests: [
                      {
                        number: 2,
                        opened_at: date,
                        merged_at: github ? date : null,
                        title: "Update activity feed",
                        author,
                      },
                    ],
                  },
                ],
              },
            ],
          };
          if (!github) {
            const scope = gitlabScope;
            const first = report.sources[0].repositories[0];
            const repos =
              scope === "member"
                ? previewRepos.members
                : [...previewRepos.members, ...previewRepos.others].filter(
                    (repo) =>
                      scope.selected.includes(
                        previewRepos.host + "/" + repo.id,
                      ),
                  );
            report.sources[0].repositories = repos.map((repo) =>
              repo.id === 1
                ? first
                : {
                    ...first,
                    repository: { ...repo, branch: "main" },
                    commits: [],
                    requests: [],
                  },
            );
          }
          return {
            sequence: previewSyncSequence,
            report,
            sync: null,
            failed: false,
            synced_at: Date.now(),
          };
        }
        case "contribution_sync_settings":
          return (
            contributionSyncSettings.get(args?.provider ?? "github") ?? {
              schedule: "six_hours",
              concurrency: 4,
              vendor_directories: ["third_party", "vendor", "Pods"],
            }
          );
        case "save_contribution_sync_settings":
          if (args?.settings)
            contributionSyncSettings.set(
              args.provider ?? "github",
              args.settings,
            );
          return null;
        case "get_system_load":
          return {
            cpu_percent: 37,
            memory_used_bytes: 23.68 * 1024 ** 3,
            memory_total_bytes: 32 * 1024 ** 3,
            disk_available_bytes: 128 * 1024 ** 3,
            disk_total_bytes: 1024 ** 4,
          };
        case "get_agent_usage":
          return [
            {
              provider: "claude",
              status: "ready",
              windows: [
                {
                  key: "five_hour",
                  used_percent: 23,
                  resets_at: Math.floor(Date.now() / 1000) + 7200,
                  window_minutes: 300,
                },
                {
                  key: "seven_day",
                  used_percent: 81,
                  resets_at: Math.floor(Date.now() / 1000) + 172800,
                  window_minutes: 10080,
                },
              ],
              updated_at: Math.floor(Date.now() / 1000),
              retry_after_seconds: null,
            },
            {
              provider: "codex",
              status: "ready",
              windows: [
                {
                  key: "five_hour",
                  used_percent: 0,
                  resets_at: Math.floor(Date.now() / 1000) + 3600,
                  window_minutes: 300,
                },
              ],
              updated_at: Math.floor(Date.now() / 1000),
              retry_after_seconds: null,
            },
          ];
        case "set_automation_installation":
          return;
        case "run_automation":
          return;
        case "save_automation": {
          const draft = args?.draft;
          if (!draft) throw new Error("Missing automation definition");
          const id =
            args?.id ?? "agent_hub:22222222-2222-4222-8222-222222222222";
          const index = automationTasks.findIndex((task) => task.id === id);
          const task: AutomationTask = {
            ...automationTasks[0],
            id,
            name: draft.name,
            definition: draft,
            revision:
              (index >= 0 ? (automationTasks[index].revision ?? 0) : 0) + 1,
            source: draft.provider === "hermes" ? "hermes" : "launchd",
            origin: "agent_hub",
            can_edit: true,
            can_run: true,
            status: draft.enabled ? "active" : "paused",
            command: draft.provider === "system" ? draft.content : null,
            prompt: draft.provider === "hermes" ? draft.content : null,
            project: draft.workdir,
            schedule:
              draft.schedule.kind === "manual" ? "manual" : "0 9 * * 1-5",
          };
          if (index >= 0) automationTasks[index] = task;
          else automationTasks.push(task);
          return id;
        }
        case "remove_automation": {
          const index = automationTasks.findIndex(
            (task) => task.id === args?.id,
          );
          if (index >= 0) automationTasks.splice(index, 1);
          return;
        }
        case "get_automation_templates":
          return {
            shell: "sh",
            templates: [
              ...previewAgentTemplates,
              {
                id: networkManifest.id,
                title: networkManifest.title.zh,
                description: networkManifest.description.zh,
                draft: {
                  package_options: {
                    version: networkManifest.version,
                    dependencies: [],
                    hermes: null,
                  },
                  name: networkManifest.title.zh,
                  provider: "system",
                  content: "sh './run.sh'",
                  workdir: null,
                  schedule: {
                    kind: "daily",
                    hour: 7,
                    minute: 0,
                    weekdays: false,
                  },
                  enabled: false,
                  files: [
                    {
                      path: "scripts/network-reset.py",
                      content: networkLauncher,
                    },
                    { path: "scripts/setup.sh", content: networkSetup },
                    { path: "scripts/reset.sh", content: networkReset },
                    { path: "README.md", content: networkReadme },
                    {
                      path: "scripts/run.sh",
                      content:
                        'python3 "$AGENT_HUB_SCRIPT_DIR/network-reset/network-reset.py"',
                    },
                  ],
                },
              },
              {
                id: "disk-cleanup",
                title: "清理磁盘缓存",
                description: diskCleanupManifest.description.zh,
                draft: {
                  package_options: {
                    version: diskCleanupManifest.version,
                    dependencies: [],
                    hermes: null,
                  },
                  name: "清理磁盘缓存",
                  provider: "system",
                  content: "sh './run.sh'",
                  files: [
                    {
                      path: "scripts/disk-cleanup.py",
                      content: diskCleanupScript,
                    },
                    {
                      path: "scripts/run.sh",
                      content: "python3 './disk-cleanup/disk-cleanup.py'",
                    },
                  ],
                  workdir: null,
                  schedule: {
                    kind: "daily",
                    hour: 3,
                    minute: 0,
                    weekdays: false,
                  },
                  enabled: true,
                },
              },
            ],
          };
        case "get_automation_backups": {
          const { getAutomationTemplates } =
            await import("../../src/lib/tauri");
          const catalog = await getAutomationTemplates("zh");
          return catalog.templates.map((template) => ({
            schema_version: 1,
            id: template.id,
            shell: catalog.shell,
            draft: template.draft,
          }));
        }
        case "get_automation_history":
          return {
            kind: "executions",
            limited: false,
            runs: [
              {
                id: "20261027T010000Z-101",
                started_at: "2026-10-27T01:00:00Z",
                finished_at: "2026-10-27T01:00:02Z",
                status: "completed",
                exit_code: 0,
                has_output: true,
              },
              {
                id: "20261026T010000Z-102",
                started_at: "2026-10-26T01:00:00Z",
                finished_at: "2026-10-26T01:00:03Z",
                status: "error",
                exit_code: 1,
                has_output: true,
              },
              {
                id: "20261025T010000Z-103",
                started_at: "2026-10-25T01:00:00Z",
                finished_at: "2026-10-25T01:00:01Z",
                status: "completed",
                exit_code: 0,
                has_output: true,
              },
            ],
          };
        case "get_automation_output":
          return {
            available: true,
            kind: "system",
            truncated: false,
            content:
              "[09:00:00] 开始检查项目工作目录\n[09:00:01] 已完成文件检查：128 个文件\n[09:00:02] 备份完成，未发现错误\n",
          };
        case "workflow_read":
          return null;
        case "workflow_cli_path":
          return "/demo/bin/agent-hub-cli";
        case "get_automation_overview":
          return {
            tasks: previewParams.has("no-hermes")
              ? automationTasks.filter((task) => task.source !== "hermes")
              : automationTasks,
            issues: [],
            hermes_installed: !previewParams.has("no-hermes"),
          };
        case "agent_launch_settings":
          return {
            document: { schema_version: 1, default_agent: "claude_code" },
            revision: "preview",
            defaults: {},
          };
        case "terminal_toolbar_settings":
          return { document: null, revision: "preview" };
        case "terminal_project_shortcuts":
          return {
            revision: "preview",
            entries: [],
            changes: [],
            unmatched_override_ids: [],
          };
        case "set_settings":
          if (
            args?.key &&
            ["automation_task_groups", "automation_task_order"].includes(
              args.key,
            ) &&
            typeof args.value === "string"
          ) {
            automationPreferences.set(args.key, args.value);
            return null;
          }
          throw new Error("Unsupported preview setting");
        case "get_settings":
          if (args?.key && automationPreferences.has(args.key))
            return automationPreferences.get(args.key);
          return (
            (
              {
                language: previewParams.get("language") ?? "zh",
                theme: previewParams.get("theme") ?? "dark",
                text_size: previewParams.get("text-size") ?? "default",
                agent_control_setup_prompt: "dismissed",
              } as Record<string, string>
            )[args?.key ?? ""] ?? null
          );
        case "fetch_skillssh_leaderboard":
          return [];
        case "get_tool_status":
          return empty ? [] : tools;
        case "get_skill_groups":
          return empty ? [] : groups;
        case "reorder_skill_groups": {
          const order = new Map(args?.ids?.map((id, index) => [id, index]));
          groups = [...groups].sort(
            (a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0),
          );
          return null;
        }
        case "get_managed_skills":
          return empty ? [] : skills;
        case "preview_git_install":
          return {
            temp_dir: "<temp>/skills",
            skills: empty ? [] : publishedSkills,
          };
        case "cancel_git_preview":
          return null;
        case "get_projects":
          return empty ? [] : projects;
        case "get_all_tags":
          return empty
            ? []
            : [...new Set(skills.flatMap((skill) => skill.tags))];
        case "get_active_skill_group":
        case "get_agent_control_status":
          return null;
        case "get_central_repo_path":
          return "~/.agent-hub/skills";
        case "get_global_local_skills":
        case "get_central_repo_warnings":
        case "git_backup_pending_conflicts":
          return [];
        case "get_skill_group_skill_order":
          return skills
            .filter((skill) => skill.skill_group_ids.includes(args?.id ?? ""))
            .map((skill) => skill.id);
        case "check_app_update":
          return { has_update: false };
        case "git_backup_status":
          return { is_repo: false };
        case "check_all_skill_updates":
        case "log_startup_event":
        case "plugin:event|unlisten":
          return null;
        case "plugin:event|listen":
          if (args?.event && args.handler !== undefined)
            previewEventListeners.set(args.event, [
              ...(previewEventListeners.get(args.event) ?? []),
              args.handler,
            ]);
          return args?.handler ?? null;
        default:
          throw new Error(`Documentation preview does not support: ${command}`);
      }
    },
  },
});
mockWindows("main");
const { i18nReady } = await import("../../src/i18n/index");
await i18nReady;
const { AppProvider } = await import("../../src/context/AppContext");
const { ThemeProvider } = await import("../../src/context/ThemeContext");
const { Layout } = await import("../../src/components/Layout");
const { Dashboard } = await import("../../src/views/Dashboard");
const { ProjectSkills } = await import("../../src/views/ProjectSkills");
const { Tasks } = await import("../../src/views/Tasks");
const { ContributionPage } =
  await import("../../src/features/contributions/ContributionPage");
const { Git } = await import("../../src/views/Git");
const { default: WorkflowPage } =
  await import("../../src/features/workflows/Page");
const { Automation } = await import("../../src/views/Automation");
const { default: Discover } = await import("@app/discover");
const { MySkills } = await import("../../src/views/MySkills");
const { WorkspaceView } = await import("../../src/views/WorkspaceView");
const { CODING_WORKSPACE_CONFIG, LOBSTER_WORKSPACE_CONFIG } =
  await import("../../src/views/workspaceConfigs");
const { fleetMonitorRoutes } = await import("@app/fleet-monitor");
const { agentTeamRoutes } = await import("@app/agent-team");
const initialRoute =
  previewParams.get("view") === "messages"
    ? "/messages"
    : previewParams.get("view") === "agents"
      ? "/agents"
      : previewParams.get("view") === "contributions"
        ? "/contributions"
        : previewParams.get("view") === "git"
          ? "/git"
          : previewParams.get("view") === "worktree"
            ? "/project/project-0"
            : new URLSearchParams(location.search).get("view") === "dashboard"
              ? "/"
              : previewParams.get("view") === "discover"
                ? `/discover?type=${previewParams.get("type") ?? "automations"}&source=${previewParams.get("source") ?? "recommended"}`
                : previewParams.get("view") === "tasks"
                  ? "/tasks"
                  : previewParams.get("view") === "terminal"
                    ? "/terminal"
                    : previewParams.get("view") === "automation"
                      ? `/automation${previewParams.has("task") ? `?task=${encodeURIComponent(previewParams.get("task") ?? "")}` : ""}`
                      : previewParams.get("view") === "fleet"
                        ? "/fleet-monitor"
                        : previewParams.get("view") === "workflows"
                          ? "/workflows"
                          : "/my-skills";
createRoot(document.getElementById("root")!).render(
  <MemoryRouter initialEntries={[initialRoute]}>
    <ThemeProvider>
      <AppProvider>
        <PreviewRouteMarker />
        <Routes>
          <Route
            element={
              previewParams.has("dashboard-only") ? (
                <div className="flex h-full flex-col overflow-hidden bg-background text-primary">
                  <div className="min-h-0 flex-1 overflow-y-auto p-3">
                    <div className="flex min-h-full flex-col">
                      <Outlet />
                    </div>
                  </div>
                </div>
              ) : (
                <Layout />
              )
            }
          >
            <Route path="/" element={<Dashboard />} />
            {fleetMonitorRoutes.map(({ path, element }) => (
              <Route key={path} path={path} element={element} />
            ))}
            <Route path="/tasks" element={<Tasks />} />
            <Route path="/contributions" element={<ContributionPage />} />
            <Route path="/git" element={<Git />} />
            <Route path="/terminal" element={null} />
            {agentTeamRoutes.map(({ path, element }) => (
              <Route key={path} path={path} element={element} />
            ))}
            <Route path="/workflows" element={<WorkflowPage />} />
            <Route path="/automation" element={<Automation />} />
            <Route path="/discover" element={<Discover />} />
            <Route path="/my-skills" element={<MySkills />} />
            <Route
              path="/global-workspace"
              element={<WorkspaceView config={CODING_WORKSPACE_CONFIG} />}
            />
            <Route
              path="/global-workspace/:agentKey"
              element={<WorkspaceView config={CODING_WORKSPACE_CONFIG} />}
            />
            <Route
              path="/lobster-workspace"
              element={<WorkspaceView config={LOBSTER_WORKSPACE_CONFIG} />}
            />
            <Route
              path="/lobster-workspace/:agentKey"
              element={<WorkspaceView config={LOBSTER_WORKSPACE_CONFIG} />}
            />
            <Route path="/project/:id" element={null} />
            <Route path="/project/:id/skills" element={<ProjectSkills />} />
          </Route>
        </Routes>
      </AppProvider>
    </ThemeProvider>
  </MemoryRouter>,
);

// Optional deterministic documentation states. Only clicks fixture components;
// the preview IPC above never touches files or launches commands.
const automationState = previewParams.get("automation-state");
if (automationState) {
  const waitFor = async (selector: () => HTMLElement | null) => {
    for (let attempt = 0; attempt < 100; attempt++) {
      const element = selector();
      if (element) return element;
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    throw new Error("Documentation preview state did not become ready");
  };
  void (async () => {
    if (automationState === "remove" || automationState === "remove-checked") {
      const remove = await waitFor(() =>
        document.querySelector<HTMLButtonElement>('[aria-label="删除自动化"]'),
      );
      remove.click();
      const checkbox = await waitFor(() =>
        document.querySelector<HTMLInputElement>(
          '[role="alertdialog"] input[type="checkbox"]',
        ),
      );
      if (automationState === "remove-checked") checkbox.click();
      return;
    }
    if (
      automationState === "execution" ||
      automationState === "execution-output"
    ) {
      const tab = await waitFor(() =>
        document.querySelector("h1")?.textContent === automationTasks[0].name
          ? document.querySelector<HTMLElement>("#automation-detail-tab-runs")
          : null,
      );
      tab.click();
      if (automationState === "execution-output") {
        const record = await waitFor(() =>
          document.querySelector<HTMLElement>(
            'button[data-run-id="20261027T010000Z-101"]',
          ),
        );
        record.click();
      }
      return;
    }
    if (automationState === "hermes") {
      const creator = await waitFor(() =>
        document.querySelector<HTMLSelectElement>(
          'select[aria-label="任务创建者"]',
        ),
      );
      if (creator instanceof HTMLSelectElement) {
        creator.value = "all";
        creator.dispatchEvent(new Event("change", { bubbles: true }));
      }
      const filter = await waitFor(() =>
        document.querySelector<HTMLSelectElement>(
          'select[aria-label="任务来源"]',
        ),
      );
      if (filter instanceof HTMLSelectElement) {
        filter.value = "hermes";
        filter.dispatchEvent(new Event("change", { bubbles: true }));
      }
      return;
    }
    if (automationState === "menu") {
      const trigger = await waitFor(() =>
        document.querySelector<HTMLElement>(
          'button[role="combobox"][aria-label="任务状态"]',
        ),
      );
      trigger.click();
      return;
    }
    const create = await waitFor(
      () =>
        [...document.querySelectorAll("button")].find(
          (node) => node.textContent === "新建自动化",
        ) ?? null,
    );
    if (automationState === "create") {
      create.click();
      return;
    }
    const more = await waitFor(() =>
      document.querySelector<HTMLButtonElement>(
        'button[aria-label="更多操作"]',
      ),
    );
    more.click();
    const restore = await waitFor(() =>
      document.querySelector<HTMLButtonElement>('[role="menuitem"]'),
    );
    restore.click();
    const audit = await waitFor(() =>
      document.querySelector<HTMLElement>(
        automationState === "network-editor"
          ? 'button[aria-label="定时重置网络"]'
          : automationState === "cleanup-editor"
            ? 'button[aria-label="清理磁盘缓存"]'
            : automationState === "herdr-editor"
              ? 'button[aria-label="项目巡检"]'
              : 'button[aria-label="项目巡检"]',
      ),
    );
    if (
      automationState === "network-editor" ||
      automationState === "editor" ||
      automationState === "cleanup-editor" ||
      automationState === "herdr-editor"
    ) {
      audit.click();
      if (automationState === "herdr-editor") {
        const project = await waitFor(() =>
          document.querySelector<HTMLSelectElement>(
            'select[aria-label="项目工作区"]',
          ),
        );
        await waitFor(() => (project.options.length > 1 ? project : null));
        project.value = project.options[1].value;
        project.dispatchEvent(new Event("change", { bubbles: true }));
      }
      if (previewParams.has("script-files")) {
        const summary = await waitFor(
          () =>
            [...document.querySelectorAll("summary")].find((node) =>
              node.textContent?.startsWith("脚本文件"),
            ) ?? null,
        );
        const details = summary.parentElement as HTMLDetailsElement;
        details.open = true;
        summary.scrollIntoView({ block: "center" });
      }
      if (previewParams.has("capture"))
        setTimeout(() => {
          if (document.activeElement instanceof HTMLElement)
            document.activeElement.blur();
        }, 100);
    }
  })();
}

// Discover uses the actual production cards and installer; no real tasks are created.
const discoveryState = previewParams.get("discovery-state");
if (discoveryState) {
  const waitForDiscovery = async (read: () => HTMLElement | null) => {
    for (let count = 0; count < 100; count++) {
      const element = read();
      if (element) return element;
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    throw new Error("Discover preview state did not become ready");
  };
  void (async () => {
    const install = await waitForDiscovery(() =>
      document.querySelector('[aria-label="安装 项目巡检"]'),
    );
    install.click();
    if (discoveryState === "preview") return;
    const next = await waitForDiscovery(
      () =>
        [...document.querySelectorAll<HTMLElement>("dialog button")].find(
          (button) => button.textContent === "下一步：本机配置",
        ) ?? null,
    );
    next.click();
    if (discoveryState === "menu") {
      const menu = await waitForDiscovery(() =>
        document.querySelector(
          'dialog button[role="combobox"][aria-label="日程"]',
        ),
      );
      menu.click();
    }
  })();
}

// Stable documentation composition using only fixture-backed product actions.
if (previewParams.has("capture")) {
  void (async () => {
    const waitFor = async (find: () => HTMLElement | null) => {
      for (let attempt = 0; attempt < 100; attempt++) {
        const node = find();
        if (node) return node;
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
      throw new Error("Documentation capture target did not become ready");
    };
    const view = previewParams.get("view");
    if (view === "skills") {
      const all = await waitFor(
        () =>
          [
            ...document.querySelectorAll<HTMLAnchorElement>(
              'a[href="/my-skills"]',
            ),
          ].find((node) => node.textContent?.trim() === "全部技能") ?? null,
      );
      all.click();
    }
    if (view === "worktree") {
      const files = await waitFor(() =>
        document.querySelector<HTMLElement>('[aria-label="项目工作区"]'),
      );
      files.click();
      const readme = await waitFor(
        () =>
          document.querySelector<HTMLElement>(
            'button[role="treeitem"][aria-label="README.md"]',
          ) ??
          [...document.querySelectorAll<HTMLButtonElement>("button")].find(
            (node) => /^README\.md/.test(node.textContent?.trim() ?? ""),
          ) ??
          null,
      );
      readme.click();
      readme.blur();
    }
    if (view === "git") {
      const graph = await waitFor(() =>
        document.querySelector<HTMLButtonElement>(
          'button[aria-label="打开 Git Graph"]:not(:disabled)',
        ),
      );
      graph.click();
    }
  })();
}
