import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { ProviderUsage, ResetResult } from "./agentUsage";
import type { SystemLoadSnapshot } from "./systemLoad";

export const listChatModels = (tool: import("./chatModels").ModelTool) =>
  invoke<import("./chatModels").ChatModel[]>("agent_team_models", { tool });

export const getSystemLoad = () =>
  invoke<SystemLoadSnapshot>("get_system_load");

export const openAutomationWorkspace = () =>
  invoke<string>("open_automation_workspace");
export const getAutomationWorkspacePath = () =>
  invoke<string>("get_automation_workspace_path");

export const openWorkspaceWindow = (path: string) =>
  invoke<string>("open_workspace_window", { path });
export const closeWorkspaceWindow = () =>
  invoke<void>("close_workspace_window");
export const workspaceWindowCount = () =>
  invoke<number>("workspace_window_count");
export const workspaceQuitReply = (token: string, ready: boolean) =>
  invoke<void>("workspace_quit_reply", { token, ready });

export const getAgentUsage = (refresh = false) =>
  invoke<ProviderUsage[]>("get_agent_usage", { refresh });

/** Consume one earned reset only after an explicit user confirmation. */
export const consumeCodexResetCredit = (
  idempotencyKey: string,
  creditId?: string,
) =>
  invoke<ResetResult>("consume_codex_reset_credit", {
    idempotencyKey,
    creditId,
  });

/** Open the current window's local developer tools, or toggle them where supported. */
export function toggleDeveloperTools(): Promise<void> {
  return invoke("toggle_developer_tools");
}

export { prepareFilePreview } from "./filePreviewApi";

export type AutomationSource =
  "launchd" | "cron" | "systemd" | "windows" | "hermes";
export type AutomationTaskStatus =
  | "active"
  | "running"
  | "paused"
  | "completed"
  | "error"
  | "unknown"
  | "read_only";
export type AutomationTaskOrigin = "agent_hub" | "external" | "unknown";
export type AutomationSchedule =
  | { kind: "manual" }
  | { kind: "interval"; minutes: number }
  | { kind: "hourly"; minute: number }
  | { kind: "daily"; hour: number; minute: number; weekdays: boolean }
  | {
      kind: "daily_times";
      times: { hour: number; minute: number }[];
      weekdays: boolean;
    }
  | { kind: "custom"; expression: string };
export interface AutomationScriptFile {
  path: string;
  content: string;
}
export type AutomationSyncScope = "backup" | "local" | "shared";
export interface AutomationExecutionDevice {
  id: string;
  name: string;
  generation: number;
}
export interface AutomationDraft {
  execution_device?: AutomationExecutionDevice;
  sync_scope?: AutomationSyncScope;
  package_options?: {
    version?: string | null;
    dependencies: AutomationPackage["dependencies"];
    hermes?: AutomationPackage["hermes"];
  } | null;
  script_dir?: string | null;
  files?: AutomationScriptFile[];
  name: string;
  description?: string | null;
  provider: "system" | "hermes";
  content: string;
  workdir: string | null;
  schedule: AutomationSchedule;
  enabled: boolean;
}
export interface AutomationTask {
  /** Agent identifier retained in the frontend's read-only list snapshot. */
  agent_kind?: string;
  id: string;
  name: string;
  identifier: string | null;
  bundle_id: string | null;
  icon: string | null;
  source: AutomationSource;
  origin: AutomationTaskOrigin;
  can_edit: boolean;
  needs_assignment?: boolean;
  can_run: boolean;
  requires_admin?: boolean;
  definition: AutomationDraft | null;
  revision: number | null;
  is_package?: boolean;
  pending_project?: string;
  is_builtin: boolean;
  schedule: string;
  project: string | null;
  next_run: string | null;
  last_run: string | null;
  status: AutomationTaskStatus;
  last_result: string | null;
  command: string | null;
  prompt: string | null;
  location: string;
}
export interface AutomationOverview {
  local_device_name?: string;
  execution_devices?: AutomationExecutionDevice[];
  tasks: AutomationTask[];
  issues: {
    source: AutomationSource | "agent_hub";
    message: string;
  }[];
  hermes_installed: boolean;
}
export const getAutomationOverview = (locale?: string) =>
  invoke<AutomationOverview>("get_automation_overview", { locale });
export interface AutomationRunOutput {
  content: string;
  truncated: boolean;
  available: boolean;
  kind: "system" | "hermes" | "unsupported";
}
export const getAutomationOutput = (id: string, runId?: string) =>
  invoke<AutomationRunOutput>("get_automation_output", {
    id,
    runId: runId ?? null,
  });
export interface AutomationRun {
  id: string;
  started_at: string | null;
  finished_at: string | null;
  status: "running" | "completed" | "error" | "unknown";
  exit_code: number | null;
  has_output: boolean;
  agent_activity?: "triggered" | "check_only" | "not_triggered" | "unconfirmed";
}
export interface AutomationHistory {
  runs: AutomationRun[];
  kind: "executions" | "hermes_outputs" | "unsupported";
  limited: boolean;
}
export const getAutomationHistory = (id: string) =>
  invoke<AutomationHistory>("get_automation_history", { id });

export const onAutomationChanged = (listener: () => void) =>
  listen("automations-changed", listener);

export interface AutomationTemplate {
  id: string;
  title: string;
  description: string;
  draft: AutomationDraft;
}
export interface AutomationCatalog {
  agent_starter?: AutomationDraft;
  shell: "sh" | "powershell";
  templates: AutomationTemplate[];
}
export interface AutomationBackup {
  schema_version: number;
  id: string;
  shell: "sh" | "powershell";
  draft: AutomationDraft;
}
export const getAutomationTemplates = (locale: string) =>
  invoke<AutomationCatalog>("get_automation_templates", { locale });
export const getAutomationBackups = () =>
  invoke<AutomationBackup[]>("get_automation_backups");
export const getAutomationCopyDraft = (id: string, revision: number | null) =>
  invoke<AutomationDraft>("get_automation_copy_draft", { id, revision });
export const saveAutomation = (
  id: string | null,
  revision: number | null,
  draft: AutomationDraft,
) => invoke<string>("save_automation", { id, revision, draft });
export const runAutomation = (id: string) =>
  invoke<void>("run_automation", { id });
export const removeAutomation = (id: string, deleteLocalData = false) =>
  invoke<void>("remove_automation", { id, deleteLocalData });

export interface AutomationPackage {
  /** Task release version; independent of the manifest format and local edit revision. */
  version?: string | null;
  schema_version: number;
  shell: "sh" | "powershell";
  draft: AutomationDraft;
  dependencies: (
    | { kind: "command"; name: string }
    | { kind: "python"; packages: string[] }
    | { kind: "library"; name: string }
  )[];
  hermes?: {
    script: string | null;
    monitor_script: string | null;
    no_agent: boolean;
  } | null;
}
export interface GitAutomationCatalog {
  revision: string;
  packages: { path: string; package: AutomationPackage }[];
  issues: { path: string; message: string }[];
}
export const previewGitAutomationPackages = (
  url: string,
  reference: string | null,
) =>
  invoke<GitAutomationCatalog>("preview_git_automation_packages", {
    url,
    reference,
  });

export const previewAutomationPackage = (path: string) =>
  invoke<AutomationPackage>("preview_automation_package", { path });
export const importAutomationPackage = (
  taskPackage: AutomationPackage,
  workdir: string | null,
) =>
  invoke<string>("import_automation_package", {
    package: taskPackage,
    workdir,
  });
export const exportAutomationPackage = (id: string, path: string) =>
  invoke<void>("export_automation_package", { id, path });
export const migrateAutomationPackage = (id: string) =>
  invoke<string>("migrate_automation_package", { id });

// ── Types ──

export type ToolCategory = "coding" | "lobster";

export interface ToolInfo {
  key: string;
  display_name: string;
  installed: boolean;
  skills_dir: string;
  enabled: boolean;
  is_custom: boolean;
  has_path_override: boolean;
  project_relative_skills_dir: string | null;
  has_project_path_override: boolean;
  category: ToolCategory;
}

export interface ManagedSkill {
  id: string;
  name: string;
  description: string | null;
  version: string | null;
  source_type: string;
  source_ref: string | null;
  source_ref_resolved: string | null;
  source_subpath: string | null;
  source_branch: string | null;
  source_revision: string | null;
  source_agent: string | null;
  remote_revision: string | null;
  update_status: string;
  last_checked_at: number | null;
  last_check_error: string | null;
  central_path: string;
  enabled: boolean;
  created_at: number;
  updated_at: number;
  status: string;
  targets: SkillTarget[];
  skill_group_ids: string[];
  tags: string[];
}

export interface SkillTarget {
  id: string;
  skill_id: string;
  tool: string;
  target_path: string;
  mode: string;
  status: string;
  synced_at: number | null;
}

export interface AgentControlLocation {
  path: string;
  present: boolean;
  occupied: boolean;
  version: string | null;
  outdated: boolean;
}

export interface AgentControlAgentLocation extends AgentControlLocation {
  key: string;
  display_name: string;
  installed: boolean;
  enabled: boolean;
  managed: boolean;
}

export interface AgentControlStatus {
  skill_name: string;
  bundled_version: string;
  library_skill_id: string | null;
  library_update_available: boolean;
  library_bundled: boolean;
  library: AgentControlLocation;
  agents: AgentControlAgentLocation[];
}

export interface SkillToolToggle {
  tool: string;
  display_name: string;
  installed: boolean;
  globally_enabled: boolean;
  enabled: boolean;
}

export interface SkillDocument {
  skill_id: string;
  filename: string;
  content: string;
  central_path: string;
}

export interface SourceSkillDocument {
  skill_id: string;
  filename: string;
  content: string;
  source_label: string;
  revision: string;
}

export interface SkillFileEntry {
  relative_path: string;
  size: number;
  is_text: boolean;
}

export interface SkillFileContent {
  skill_id: string;
  relative_path: string;
  content_kind: "text" | "binary" | "too_large";
  content: string | null;
}

export type SkillSourceDiffStatus = "added" | "removed" | "modified";
export type SkillSourceDiffContentKind =
  "text" | "binary" | "too_large" | "permission_only";

export interface SkillSourceDiffEntry {
  relative_path: string;
  status: SkillSourceDiffStatus;
  content_kind: SkillSourceDiffContentKind;
  original_text: string | null;
  updated_text: string | null;
  executable_before: boolean;
  executable_after: boolean;
}

export interface SkillSourceDiff {
  skill_id: string;
  source_label: string;
  revision: string;
  entries: SkillSourceDiffEntry[];
  central_path: string;
  source_path: string;
  central_version: string | null;
  source_version: string | null;
  version_comparison:
    "central_newer" | "source_newer" | "same_version" | "unknown";
}

export interface SkillGroup {
  id: string;
  name: string;
  description: string | null;
  icon: string | null;
  sort_order: number;
  skill_count: number;
  created_at: number;
  updated_at: number;
}

export interface DiscoveredGroup {
  name: string;
  fingerprint: string | null;
  locations: {
    id: string;
    tool: string;
    found_path: string;
    is_symlink: boolean;
    resolved_path?: string | null;
  }[];
  imported: boolean;
  found_at: number;
}

export interface ScanResult {
  tools_scanned: number;
  skills_found: number;
  groups: DiscoveredGroup[];
}

export interface SkillsShSkill {
  id: string;
  skill_id: string;
  name: string;
  source: string;
  installs: number;
}

export interface SyncHealth {
  in_sync: number;
  project_newer: number;
  center_newer: number;
  diverged: number;
  project_only: number;
}

export interface Project {
  id: string;
  name: string;
  path: string;
  workspace_type: "project" | "linked";
  linked_agent_name: string | null;
  supports_skill_toggle: boolean;
  sort_order: number;
  skill_count: number;
  skills_deferred?: boolean;
  sync_health: SyncHealth;
  created_at: number;
  updated_at: number;
  visited_at: number | null;
}

export interface ProjectAgentTarget {
  key: string;
  display_name: string;
  enabled: boolean;
  installed: boolean;
  is_custom: boolean;
}

export interface ProjectSkill {
  name: string;
  dir_name: string;
  relative_path: string;
  description: string | null;
  path: string;
  files: string[];
  enabled: boolean;
  agent: string;
  agent_display_name: string;
  tags: string[];
  in_center: boolean;
  sync_status:
    "project_only" | "in_sync" | "project_newer" | "center_newer" | "diverged";
  center_skill_id: string | null;
  /** Equal values mean equal bytes, e.g. agents symlinked to one directory. */
  content_hash?: string | null;
  /** Latest content mtime in milliseconds. */
  last_modified_at?: number | null;
  /** Canonical directory; agents sharing one directory report the same. */
  real_path?: string | null;
  /** This copy is a symlink to another directory. */
  is_symlink?: boolean;
}

/** An enabled skill as the `$` picker offers it, read from frontmatter only. */
export interface SkillMention {
  name: string;
  dir_name: string;
  description: string | null;
}

export interface ProjectSkillDocument {
  skill_name: string;
  filename: string;
  content: string;
}

export interface ProjectSkillFile {
  filename: string;
  content: string;
}

// ── Tools ──

export const getToolStatus = () => invoke<ToolInfo[]>("get_tool_status");

export const setToolEnabled = (key: string, enabled: boolean) =>
  invoke<void>("set_tool_enabled", { key, enabled });

export const setAllToolsEnabled = (enabled: boolean) =>
  invoke<void>("set_all_tools_enabled", { enabled });

export const setToolOrder = (order: string[]) =>
  invoke<void>("set_tool_order_cmd", { order });

export const setCustomToolPath = (key: string, path: string) =>
  invoke<void>("set_custom_tool_path", { key, path });

export const resetCustomToolPath = (key: string) =>
  invoke<void>("reset_custom_tool_path", { key });

export const setCustomToolProjectPath = (
  key: string,
  projectRelativeSkillsDir: string | null,
) =>
  invoke<void>("set_custom_tool_project_path", {
    key,
    projectRelativeSkillsDir,
  });

export const resetCustomToolProjectPath = (key: string) =>
  invoke<void>("reset_custom_tool_project_path", { key });

export const addCustomTool = (
  key: string,
  displayName: string,
  skillsDir: string,
  projectRelativeSkillsDir?: string,
) =>
  invoke<void>("add_custom_tool", {
    key,
    displayName,
    skillsDir,
    projectRelativeSkillsDir: projectRelativeSkillsDir ?? null,
  });

export const removeCustomTool = (key: string) =>
  invoke<void>("remove_custom_tool", { key });

// ── Skills ──

export const getManagedSkills = () =>
  invoke<ManagedSkill[]>("get_managed_skills");

export const getAgentControlStatus = () =>
  invoke<AgentControlStatus>("get_agent_control_status");

/** Install this build's copy of the management Skill, or bring the library copy to it. */
export const installBundledAgentControl = () =>
  invoke<ReimportSkillResult>("install_bundled_agent_control");

export const getSkillsForSkillGroup = (skillGroupId: string) =>
  invoke<ManagedSkill[]>("get_skills_for_skill_group", {
    skillGroupId,
  });

export const getSkillDocument = (skillId: string) =>
  invoke<SkillDocument>("get_skill_document", { skillId });

export const getSourceSkillDocument = (skillId: string) =>
  invoke<SourceSkillDocument>("get_source_skill_document", { skillId });

export const getSkillSourceDiff = (skillId: string) =>
  invoke<SkillSourceDiff>("get_skill_source_diff", { skillId });

export const getSkillFiles = (skillId: string) =>
  invoke<SkillFileEntry[]>("get_skill_files", { skillId });

export const readSkillFile = (skillId: string, relativePath: string) =>
  invoke<SkillFileContent>("read_skill_file", { skillId, relativePath });

export const deleteManagedSkill = (skillId: string) =>
  invoke<void>("delete_managed_skill", { skillId });

export interface BatchDeleteSkillsResult {
  deleted: number;
  failed: string[];
}

export const deleteManagedSkills = (skillIds: string[]) =>
  invoke<BatchDeleteSkillsResult>("delete_managed_skills", { skillIds });

export const installLocal = (
  sourcePath: string,
  name?: string,
  overwrite?: boolean,
) =>
  invoke<void>("install_local", {
    sourcePath,
    name: name || null,
    overwrite: overwrite ?? null,
  });

export const checkInstallLocalConflict = (sourcePath: string, name?: string) =>
  invoke<string | null>("check_install_local_conflict", {
    sourcePath,
    name: name || null,
  });

export const installGit = (repoUrl: string, name?: string) =>
  invoke<void>("install_git", { repoUrl, name: name || null });

export interface GitSkillPreview {
  /** Path relative to the resolved scan root, using `/` separators. Stable key. */
  rel_path: string;
  /** Path relative to the repository root, independent of the scan root. */
  repo_path: string;
  name: string;
  description: string | null;
  /** Absent in catalogs saved by older app versions; refresh to read it. */
  version?: string | null;
}

export interface GitPreviewResult {
  temp_dir: string;
  skills: GitSkillPreview[];
}

export interface SkillInstallItem {
  rel_path: string;
  name: string;
  overwrite_skill_id?: string;
}

export const previewGitInstall = (repoUrl: string) =>
  invoke<GitPreviewResult>("preview_git_install", { repoUrl });

export const previewLocalGitRepository = (path: string) =>
  invoke<{ path: string; skills: GitSkillPreview[] }>(
    "preview_local_git_repository",
    { path },
  );

export interface LocalSkillSyncApproval {
  library_hash: string;
  repository_hash: string;
  removed_paths: string[];
}

export interface LocalSkillSyncPlan {
  library_version: string | null;
  repository_version: string | null;
  /** Null when the live versions do not allow syncing the library copy. */
  approval: LocalSkillSyncApproval | null;
  applied: boolean;
}

export const syncLocalGitSkill = (
  path: string,
  repoPath: string,
  skillId: string,
  approval?: LocalSkillSyncApproval,
) =>
  invoke<LocalSkillSyncPlan>("sync_local_git_skill", {
    path,
    repoPath,
    skillId,
    approval,
  });

export const installLocalGitSkill = (
  path: string,
  repoPath: string,
  name: string,
  overwriteSkillId?: string,
) =>
  invoke<void>("install_local_git_skill", {
    path,
    repoPath,
    name,
    overwriteSkillId: overwriteSkillId ?? null,
  });

export const clearGitRepositoryCache = (repoUrl: string) =>
  invoke<void>("clear_git_repository_cache", { repoUrl });

export const confirmGitInstall = (
  repoUrl: string,
  tempDir: string,
  items: SkillInstallItem[],
) => invoke<void>("confirm_git_install", { repoUrl, tempDir, items });

export const cancelGitPreview = (tempDir: string) =>
  invoke<void>("cancel_git_preview", { tempDir });

export const checkSkillsshConflict = (skillId: string) =>
  invoke<string | null>("check_skillssh_conflict", { skillId });

export const installFromSkillssh = (
  source: string,
  skillId: string,
  overwrite?: boolean,
  sourceSubpath?: string,
) =>
  invoke<void>("install_from_skillssh", {
    source,
    skillId,
    overwrite: overwrite ?? null,
    sourceSubpath: sourceSubpath ?? null,
  });

export const cancelInstall = (key: string) =>
  invoke<boolean>("cancel_install", { key });

export const checkSkillUpdate = (skillId: string, force?: boolean) =>
  invoke<ManagedSkill>("check_skill_update", {
    skillId,
    force: force ?? false,
  });

export const checkAllSkillUpdates = (force?: boolean) =>
  invoke<void>("check_all_skill_updates", {
    force: force ?? false,
  });

export interface UpdateSkillResult {
  skill: ManagedSkill;
  /** False when a monorepo commit didn't touch this skill's subdirectory. */
  content_changed: boolean;
  /**
   * What the update would remove. Non-empty means **nothing was changed** —
   * show these and call again with `removal_approval` if the user accepts.
   */
  pending_removals: PendingRemoval[];
  /**
   * Identifies exactly what `pending_removals` describes. Passing it back
   * approves that list at that revision and nothing else.
   */
  removal_approval: string | null;
}

export interface PendingRemoval {
  /** `"library"`, or the agent key whose deployed copy holds it. */
  location: string;
  path: string;
}

/** `approvedRemovals` carries back `removal_approval` from a declined call. */
export const updateSkill = (
  skillId: string,
  approvedRemovals?: string | null,
) =>
  invoke<UpdateSkillResult>("update_skill", {
    skillId,
    approvedRemovals: approvedRemovals ?? null,
  });

export interface BatchUpdateSkillsResult {
  refreshed: number;
  unchanged: number;
  /** Skills left alone because updating would have removed files. */
  held_back: string[];
  failed: string[];
}

export const batchUpdateSkills = (skillIds: string[]) =>
  invoke<BatchUpdateSkillsResult>("batch_update_skills", { skillIds });

export interface ReimportSkillResult {
  skill: ManagedSkill;
  /** Non-empty means nothing was changed — see UpdateSkillResult. */
  pending_removals: PendingRemoval[];
  /** Approves exactly `pending_removals` — see UpdateSkillResult. */
  removal_approval: string | null;
}

export const reimportLocalSkill = (
  skillId: string,
  approvedRemovals?: string | null,
) =>
  invoke<ReimportSkillResult>("reimport_local_skill", {
    skillId,
    approvedRemovals: approvedRemovals ?? null,
  });

export const relinkLocalSkillSource = (
  skillId: string,
  sourcePath: string,
  approvedRemovals?: string | null,
) =>
  invoke<ReimportSkillResult>("relink_local_skill_source", {
    skillId,
    sourcePath,
    approvedRemovals: approvedRemovals ?? null,
  });

export const detachLocalSkillSource = (skillId: string) =>
  invoke<ManagedSkill>("detach_local_skill_source", { skillId });

export interface BatchImportResult {
  imported: number;
  skipped: number;
  errors: string[];
}

export const batchImportFolder = (folderPath: string, overwrite?: boolean) =>
  invoke<BatchImportResult>("batch_import_folder", {
    folderPath,
    overwrite: overwrite ?? null,
  });

export const checkBatchImportConflicts = (folderPath: string) =>
  invoke<string[]>("check_batch_import_conflicts", { folderPath });

export const getAllTags = () => invoke<string[]>("get_all_tags");

export const setSkillTags = (skillId: string, tags: string[]) =>
  invoke<void>("set_skill_tags", { skillId, tags });

export const renameTag = (oldName: string, newName: string) =>
  invoke<void>("rename_tag", { oldName, newName });

export const deleteTag = (name: string) => invoke<void>("delete_tag", { name });

export const renameSkill = (id: string, newName: string) =>
  invoke<void>("rename_skill", { id, newName });

// ── Sync ──

export const syncSkillToTool = (skillId: string, tool: string, force = false) =>
  invoke<void>("sync_skill_to_tool", { skillId, tool, force });

export const unsyncSkillFromTool = (skillId: string, tool: string) =>
  invoke<void>("unsync_skill_from_tool", { skillId, tool });

export const getSkillToolToggles = (skillId: string, skillGroupId: string) =>
  invoke<SkillToolToggle[]>("get_skill_tool_toggles", {
    skillId,
    skillGroupId,
  });

export const setSkillToolToggle = (
  skillId: string,
  skillGroupId: string,
  tool: string,
  enabled: boolean,
) =>
  invoke<void>("set_skill_tool_toggle", {
    skillId,
    skillGroupId,
    tool,
    enabled,
  });

// ── Scan ──

export const scanLocalSkills = () => invoke<ScanResult>("scan_local_skills");

export const getDiscoveredSkillDocument = (locationId: string) =>
  invoke<string>("get_discovered_skill_document", { locationId });

export const deleteDiscoveredSkill = (locationId: string) =>
  invoke<void>("delete_discovered_skill", { locationId });

export const importExistingSkill = (
  sourcePath: string,
  name?: string,
  overwrite?: boolean,
) =>
  invoke<void>("import_existing_skill", {
    sourcePath,
    name: name || null,
    overwrite: overwrite ?? null,
  });

export const importAllDiscovered = (overwrite?: boolean) =>
  invoke<void>("import_all_discovered", { overwrite: overwrite ?? null });

export const checkImportConflict = (name: string) =>
  invoke<string | null>("check_import_conflict", { name });

export const checkImportAllConflicts = () =>
  invoke<string[]>("check_import_all_conflicts");

export interface LocalCleanupLocation {
  id: string;
  tool: string;
  path: string;
  empty_root: boolean;
}
export interface LocalCleanupResult {
  removed: number;
  failures: { path: string; reason: string }[];
}
export const getLocalCleanupPlan = (includeInstalled = true) =>
  invoke<LocalCleanupLocation[]>("get_local_cleanup_plan", {
    includeInstalled,
  });
export const cleanupUninstalledAgentSkills = (
  locationIds: string[],
  includeInstalled = true,
) =>
  invoke<LocalCleanupResult>("cleanup_uninstalled_agent_skills", {
    locationIds,
    includeInstalled,
  });

// ── Browse ──

export const fetchLeaderboard = (board: string) =>
  invoke<SkillsShSkill[]>("fetch_leaderboard", { board });

export const searchSkillssh = (query: string, limit?: number) =>
  invoke<SkillsShSkill[]>("search_skillssh", {
    query,
    limit: limit ?? null,
  });

// ── Settings ──

export { getSettings, setSettings } from "./settingsApi";

export const getCentralRepoPath = () => invoke<string>("get_central_repo_path");

export const getCentralRepoPathOverride = () =>
  invoke<string | null>("get_central_repo_path_override");

export const getCentralRepoPendingPath = () =>
  invoke<string | null>("get_central_repo_pending_path");

export const getCentralRepoWarnings = () =>
  invoke<string[]>("get_central_repo_warnings");

export const setCentralRepoPath = (path?: string | null) =>
  invoke<string>("set_central_repo_path", { path: path ?? null });

export const appExit = () => invoke<void>("app_exit");

export const hideToTray = () => invoke<void>("hide_to_tray");

export const openCentralRepoFolder = () =>
  invoke<void>("open_central_repo_folder");

export interface AppUpdateInfo {
  has_update: boolean;
  current_version: string;
  latest_version: string;
  release_url: string;
}

export const checkAppUpdate = () => invoke<AppUpdateInfo>("check_app_update");

/** Non-null when the app runs from somewhere an in-app update cannot be applied. */
export const updateInstallBlocker = () =>
  invoke<string | null>("update_install_blocker");

export const restartApp = () => invoke<void>("restart_app");

export interface DiagnosticInfo {
  app_version: string;
  os: string;
  os_version: string;
  arch: string;
  central_repo_path: string;
  central_repo_path_overridden: boolean;
}

export const getDiagnosticInfo = () =>
  invoke<DiagnosticInfo>("get_diagnostic_info");

export interface LogExcerpt {
  log_path: string;
  excerpt: string;
  line_count: number;
  has_warnings: boolean;
}

export const getRecentLogExcerpt = () =>
  invoke<LogExcerpt>("get_recent_log_excerpt");

export interface LogExportResult {
  zip_path: string;
  file_count: number;
}

export const exportLogsZip = () => invoke<LogExportResult>("export_logs_zip");

export interface PanicInfo {
  timestamp: string;
  message: string;
}

export const isDebugBuild = () => invoke<boolean>("is_debug_build");

export const checkLastPanic = () =>
  invoke<PanicInfo | null>("check_last_panic");

export const clearLastPanic = () => invoke<void>("clear_last_panic");

/**
 * Diagnostic-only: write a named startup event with elapsed ms (from
 * performance.timeOrigin) into the backend log file. Used to correlate
 * WebView2 boot and frontend boot timing with Rust-side startup logs
 * when debugging slow launches (see issue #153).
 */
export const logStartupEvent = (label: string, elapsedMs: number) =>
  invoke<void>("log_startup_event", {
    label,
    elapsedMs: Math.round(elapsedMs),
  });

// ── Git Backup ──

export type GitUpstreamHealth =
  "healthy" | "no_remote" | "no_upstream" | "unrelated_histories" | "detached";

export interface GitBackupChange {
  path: string;
  previous_path: string | null;
  kind: "added" | "modified" | "deleted" | "renamed" | "conflicted";
}

export interface GitBackupStatus {
  is_repo: boolean;
  remote_url: string | null;
  branch: string | null;
  has_changes: boolean;
  changed_skill_count: number;
  changes: GitBackupChange[];
  ahead: number;
  behind: number;
  last_commit: string | null;
  last_commit_time: string | null;
  current_snapshot_tag: string | null;
  restored_from_tag: string | null;
  upstream_health: GitUpstreamHealth;
}

export interface GitBackupFileDiff {
  path: string;
  status: "added" | "modified" | "deleted" | "renamed" | "conflicted";
  content_kind: "text" | "binary" | "too_large";
  original_text: string | null;
  updated_text: string | null;
}

export interface GitBackupVersion {
  /** Restore reference: a snapshot tag or a full Git commit ID. */
  tag: string;
  commit: string;
  message: string;
  committed_at: string;
  /** Device name of the machine that made this backup (empty for old commits). */
  author: string;
}

export interface GitBackupSizeReport {
  total_bytes: number;
  /** `excluded`: oversized and kept out of the backup (§3.6); false = already tracked, warning only. */
  oversized: { name: string; bytes: number; excluded: boolean }[];
  skill_limit_bytes: number;
  repo_warn_bytes: number;
}

export const gitBackupStatus = () =>
  invoke<GitBackupStatus>("git_backup_status");

export const gitBackupFileDiff = (path: string) =>
  invoke<GitBackupFileDiff>("git_backup_file_diff", { path });

export const gitBackupFetch = () => invoke<void>("git_backup_fetch");

export const gitBackupInit = () => invoke<void>("git_backup_init");

/** Returns the sanitized URL actually configured (credentials moved to the OS keychain). */
export const gitBackupSetRemote = (url: string) =>
  invoke<string>("git_backup_set_remote", { url });

/** Strip embedded credentials into the OS keychain; returns the URL safe to persist. */
export const gitBackupSanitizeRemoteUrl = (url: string) =>
  invoke<string>("git_backup_sanitize_remote_url", { url });

export interface GithubBackupConnectResult {
  url: string;
  login: string;
  repo_created: boolean;
  /** False when a pre-existing PUBLIC repository was connected. */
  repo_private: boolean;
  remote_has_content: boolean;
}

/** GitHub guided connect (PAT): validates the token, finds or creates the
 * private backup repo, stores the token in the OS keychain, saves the URL. */
export const githubBackupConnect = (token: string, repoName: string) =>
  invoke<GithubBackupConnectResult>("github_backup_connect", {
    token,
    repoName,
  });

export interface GithubDeviceFlowStart {
  device_code: string;
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
}

export interface GithubDevicePollResult {
  status: "pending" | "slow_down" | "connected";
  result: GithubBackupConnectResult | null;
}

export const githubDeviceFlowStart = () =>
  invoke<GithubDeviceFlowStart>("github_device_flow_start");

/** One poll; on authorization the backend completes the whole connect and the
 * OAuth token never reaches the webview. */
export const githubDeviceFlowPoll = (deviceCode: string, repoName: string) =>
  invoke<GithubDevicePollResult>("github_device_flow_poll", {
    deviceCode,
    repoName,
  });

/** Migrate token-in-URL remotes to the OS keychain. Returns the sanitized URL if migrated. */
export const gitBackupMigrateCredentials = () =>
  invoke<string | null>("git_backup_migrate_credentials");

export const gitBackupSizeReport = () =>
  invoke<GitBackupSizeReport>("git_backup_size_report");

/** This machine's device name (§4.3): saved setting or persisted hostname default. */
export const backupDeviceName = () => invoke<string>("backup_device_name");

/** Rename this device; only affects future backups. Returns the sanitized name. */
export const backupSetDeviceName = (name: string) =>
  invoke<string>("backup_set_device_name", { name });

export const gitBackupRemoveRemote = () =>
  invoke<void>("git_backup_remove_remote");

export const gitBackupCommit = (message: string) =>
  invoke<void>("git_backup_commit", { message });

export const gitBackupPush = () => invoke<void>("git_backup_push");

export interface MergeUpdatedSkill {
  skill_id: string;
  path: string;
  /** Device (commit author) that last touched this skill on the remote. */
  from_device: string;
}

/** Outcome of a sync merge (merge-engine design §8). With the default
 * system engine only `engine` is meaningful. */
export interface MergeSummary {
  engine: "object" | "system";
  up_to_date: boolean;
  fast_forward: boolean;
  updated: MergeUpdatedSkill[];
  kept_local: string[];
  new_conflicts: string[];
  pending_total: number;
  old_client_warning: string | null;
  legacy_fallback: boolean;
}

export const gitBackupPull = () => invoke<MergeSummary>("git_backup_pull");

/** Outcome of the one-transaction sync (commit → merge → snapshot → push,
 * with automatic retry when another device pushes concurrently). */
export interface SyncOutcome {
  committed: boolean;
  merge: MergeSummary | null;
  pushed: boolean;
  snapshot_tag: string | null;
}

export const gitBackupSync = (message: string) =>
  invoke<SyncOutcome>("git_backup_sync", { message });

/** One "needs attention" sync conflict (merge-engine design §4). */
export interface PendingConflict {
  skill_id: string;
  theirs_commit: string;
  theirs_path: string | null;
  detected_at: number;
}

export const gitBackupPendingConflicts = () =>
  invoke<PendingConflict[]>("git_backup_pending_conflicts");

export type ResolveConflictAction = "keep_local" | "use_remote" | "keep_both";

/** Resolve a pending conflict; returns the safety snapshot tag. */
export const gitBackupResolveConflict = (
  skillId: string,
  action: ResolveConflictAction,
) => invoke<string>("git_backup_resolve_conflict", { skillId, action });

export const gitBackupClone = (url: string) =>
  invoke<void>("git_backup_clone", { url });

export const gitBackupReclone = (url: string) =>
  invoke<void>("git_backup_reclone", { url });

export const gitBackupCreateSnapshot = () =>
  invoke<string>("git_backup_create_snapshot");

export const gitBackupListVersions = (limit?: number) =>
  invoke<GitBackupVersion[]>("git_backup_list_versions", {
    limit: typeof limit === "number" ? limit : null,
  });

/** Returns the safety-point tag that captured the pre-restore state. */
export const gitBackupRestoreVersion = (tag: string) =>
  invoke<string>("git_backup_restore_version", { tag });

// ── SkillGroups ──

export const getSkillGroups = () => invoke<SkillGroup[]>("get_skill_groups");

export const getActiveSkillGroup = () =>
  invoke<SkillGroup | null>("get_active_skill_group");

export const createSkillGroup = (
  name: string,
  description?: string,
  icon?: string,
) =>
  invoke<SkillGroup>("create_skill_group", {
    name,
    description: description || null,
    icon: icon || null,
  });

export const updateSkillGroup = (
  id: string,
  name: string,
  description?: string,
  icon?: string,
) =>
  invoke<void>("update_skill_group", {
    id,
    name,
    description: description || null,
    icon: icon || null,
  });

export const deleteSkillGroup = (id: string) =>
  invoke<void>("delete_skill_group", { id });

export const applySkillGroupToDefault = (id: string, force?: boolean) =>
  invoke<void>("apply_skill_group_to_default", { id, force });

export const addSkillToSkillGroup = (skillId: string, skillGroupId: string) =>
  invoke<void>("add_skill_to_skill_group", { skillId, skillGroupId });

export const removeSkillFromSkillGroup = (
  skillId: string,
  skillGroupId: string,
) => invoke<void>("remove_skill_from_skill_group", { skillId, skillGroupId });

export const setSkillGroupMembership = (
  skillIds: string[],
  skillGroupId: string,
  add: boolean,
) =>
  invoke<string[]>("set_skill_group_membership", {
    skillIds,
    skillGroupId,
    add,
  });

export const reorderSkillGroups = (ids: string[]) =>
  invoke<void>("reorder_skill_groups", { ids });

export const reorderProjects = (ids: string[]) =>
  invoke<void>("reorder_projects", { ids });

export const touchProjectVisited = (id: string) =>
  invoke<void>("touch_project_visited", { id });

export const getSkillGroupSkillOrder = (skillGroupId: string) =>
  invoke<string[]>("get_skill_group_skill_order", { skillGroupId });

export const reorderSkillGroupSkills = (
  skillGroupId: string,
  skillIds: string[],
) => invoke<void>("reorder_skill_group_skills", { skillGroupId, skillIds });

// ── Projects ──

export const getProjects = () => invoke<Project[]>("get_projects");
export const getProjectMetadata = () =>
  invoke<Project[]>("get_projects", { metadataOnly: true });
export interface OpenedWorkspaceProject {
  project: Project;
  directory: string;
  visits: Array<[string, number | null]>;
}

export const resolveWorkspaceProject = (path: string) =>
  invoke<OpenedWorkspaceProject>("resolve_workspace_project", { path });

/** Claim the project a CLI `open <directory>` request left for the main window. */
export const takePendingProjectOpen = () =>
  invoke<OpenedWorkspaceProject | null>("take_pending_project_open");

export const addProject = (path: string) =>
  invoke<Project>("add_project", { path });

export const addLinkedWorkspace = (
  name: string,
  path: string,
  disabledPath?: string,
) =>
  invoke<Project>("add_linked_workspace", {
    name,
    path,
    disabledPath: disabledPath ?? null,
  });

export const removeProject = (id: string) =>
  invoke<void>("remove_project", { id });

export const scanProjects = (root: string) =>
  invoke<string[]>("scan_projects", { root });

export const getProjectAgentTargets = (projectId: string) =>
  invoke<ProjectAgentTarget[]>("get_project_agent_targets", { projectId });

export const getProjectSkills = (projectId: string, worktreePath?: string) =>
  invoke<ProjectSkill[]>("get_project_skills", {
    projectId,
    ...(worktreePath && { worktreePath }),
  });

export const getProjectSkillDocument = (
  projectId: string,
  skillRelativePath: string,
  agent: string,
) =>
  invoke<ProjectSkillDocument>("get_project_skill_document", {
    projectId,
    skillRelativePath,
    agent,
  });

export const getProjectSkillDiff = (
  projectId: string,
  skillRelativePath: string,
  agent: string,
) =>
  invoke<SkillSourceDiff>("get_project_skill_diff", {
    projectId,
    skillRelativePath,
    agent,
  });

export const getProjectSkillFiles = (
  projectId: string,
  skillRelativePath: string,
  agent: string,
) =>
  invoke<ProjectSkillFile[]>("get_project_skill_files", {
    projectId,
    skillRelativePath,
    agent,
  });

export const importProjectSkillToCenter = (
  projectId: string,
  skillRelativePath: string,
  agent: string,
) =>
  invoke<string>("import_project_skill_to_center", {
    projectId,
    skillRelativePath,
    agent,
  });

export const exportSkillToProject = (
  skillId: string,
  projectId: string,
  agents?: string[],
  copy?: boolean,
) =>
  invoke<void>("export_skill_to_project", {
    skillId,
    projectId,
    agents: agents ?? null,
    copy: copy ?? null,
  });

export const updateProjectSkillToCenter = (
  projectId: string,
  skillRelativePath: string,
  agent: string,
) =>
  invoke<string>("update_project_skill_to_center", {
    projectId,
    skillRelativePath,
    agent,
  });

export const updateProjectSkillFromCenter = (
  projectId: string,
  skillRelativePath: string,
  agent: string,
  force = false,
) =>
  invoke<void>("update_project_skill_from_center", {
    projectId,
    skillRelativePath,
    agent,
    force,
  });

export const toggleProjectSkill = (
  projectId: string,
  skillRelativePath: string,
  agent: string,
  enabled: boolean,
) =>
  invoke<void>("toggle_project_skill", {
    projectId,
    skillRelativePath,
    agent,
    enabled,
  });

export const deleteProjectSkill = (
  projectId: string,
  skillRelativePath: string,
  agent: string,
) =>
  invoke<void>("delete_project_skill", { projectId, skillRelativePath, agent });

export const slugifySkillNames = (names: string[]) =>
  invoke<string[]>("slugify_skill_names", { names });

// ── Agent Local Workspace ──

export const getGlobalLocalSkills = (agent: string) =>
  invoke<ProjectSkill[]>("get_global_local_skills", { agent });

export const getGlobalSkillMentions = (agent: string) =>
  invoke<SkillMention[]>("get_global_skill_mentions", { agent });

export const getProjectSkillMentions = (
  projectId: string,
  agent: string,
  worktreePath?: string,
) =>
  invoke<SkillMention[]>("get_project_skill_mentions", {
    projectId,
    agent,
    ...(worktreePath && { worktreePath }),
  });

export const getGlobalLocalSkillDocument = (
  agent: string,
  skillRelativePath: string,
) =>
  invoke<ProjectSkillDocument>("get_global_local_skill_document", {
    agent,
    skillRelativePath,
  });

export const importGlobalLocalSkillToCenter = (
  agent: string,
  skillRelativePath: string,
) =>
  invoke<void>("import_global_local_skill_to_center", {
    agent,
    skillRelativePath,
  });

export const updateGlobalLocalSkillFromCenter = (
  agent: string,
  skillRelativePath: string,
) =>
  invoke<void>("update_global_local_skill_from_center", {
    agent,
    skillRelativePath,
  });

export const deleteGlobalLocalSkill = (
  agent: string,
  skillRelativePath: string,
) => invoke<void>("delete_global_local_skill", { agent, skillRelativePath });

/** Actual Skills root, separate from application data. */
export const getSkillsDirectory = () => invoke<string>("get_skills_directory");
export const getBackupDirectory = () => invoke<string>("get_backup_directory");

// ── Dialog ──

export const pickDirectory = (defaultPath?: string) =>
  invoke<string | null>("pick_directory", { defaultPath: defaultPath ?? null });

export interface ProjectLibraryStatus {
  skills: {
    name: string;
    directory: string;
    modified: boolean;
    disabled: boolean;
    targets: string[];
    stale_targets: string[];
    target_issues?: {
      agent: string;
      agent_name?: string;
      path: string;
      reason: "link_replaced" | "link_mismatch" | "content_mismatch";
    }[];
  }[];
  files_to_commit: string[];
  management_files: string[];
  ignored_paths: string[];
}

export const getProjectLibraryStatus = (projectId: string) =>
  invoke<ProjectLibraryStatus>("get_project_library_status", { projectId });
export const repairProjectLibrarySkill = (
  projectId: string,
  directory: string,
) =>
  invoke<ProjectLibraryStatus>("repair_project_library_skill", {
    projectId,
    directory,
  });
export const deployProjectLibrarySkill = (
  projectId: string,
  directory: string,
  agents: string[],
) =>
  invoke<ProjectLibraryStatus>("deploy_project_library_skill", {
    projectId,
    directory,
    agents,
  });

export const removeProjectLibrarySkill = (
  projectId: string,
  directory: string,
) =>
  invoke<ProjectLibraryStatus>("remove_project_library_skill", {
    projectId,
    directory,
  });

export const setProjectLibrarySkillEnabled = (
  projectId: string,
  directory: string,
  enabled: boolean,
) =>
  invoke<ProjectLibraryStatus>("set_project_library_skill_enabled", {
    projectId,
    directory,
    enabled,
  });

export * from "./terminalApi";

export * from "./taskBrowserApi";
export * from "@app/herdr";

// Independent portable Agent launch preferences.
export const getAgentLaunchSettings = () =>
  invoke<import("./agentLaunchConfig").AgentLaunchSnapshot>(
    "agent_launch_settings",
  );
export const getAgentLaunchConfigPath = () =>
  invoke<string>("agent_launch_config_path");
export const saveAgentLaunchSettings = (
  document: import("./agentLaunchConfig").AgentLaunchDocument,
  revision: string,
) =>
  invoke<import("./agentLaunchConfig").AgentLaunchSnapshot>(
    "save_agent_launch_settings",
    { document, revision },
  );

/** Read-only argv resolution shared with native and Herdr startup. */
export const getAgentLaunchPlan = (agent: string, schemeId?: string) =>
  invoke<{
    key: string;
    kind: string | null;
    program: string;
    arguments: string[];
  }>("agent_launch_plan", { agent, ...(schemeId ? { schemeId } : {}) });

export * from "./platformAccountsApi";

export interface AutomationActionPreview {
  summary: string;
  items: { label: string; current: string; after: string }[];
  preserved: string[];
  token: string;
}
export interface AutomationActionResult {
  run_id: string;
  success: boolean;
  message: string;
  preview: AutomationActionPreview | null;
}
export const runAutomationAction = (
  id: string,
  actionId: string,
  revision: number,
  preview = false,
  token?: string,
) =>
  invoke<AutomationActionResult>("run_automation_action", {
    id,
    actionId,
    revision,
    preview,
    token,
  });
export * from "./repositoryScheduleApi";

export * from "./quickShotApi";

export { workflowApi, remoteAutomation } from "./workflowApi";
