import type { ManagedSkill, ProjectSkill, RepositoryTask } from "./tauri";

export type IssueLaunchMode = "complete" | "refine";

export interface TaskSkill {
  id: string;
  name: string;
  entryPath: string;
  source: "library" | "project";
  description?: string | null;
}

function entryPath(directory: string): string {
  const path = directory.replace(/[\\/]+$/, "");
  if (/(^|[\\/])SKILL\.md$/.test(path)) return path;
  return `${path}${path.includes("\\") && !path.includes("/") ? "\\" : "/"}SKILL.md`;
}

/** Keep source identity and the exact entry file, including same-name variants. */
export function taskSkillOptions(
  library: ManagedSkill[],
  project: ProjectSkill[],
): TaskSkill[] {
  const options: TaskSkill[] = [
    ...project
      .filter((skill) => skill.enabled && skill.path)
      .map((skill) => ({
        id: `project:${skill.agent}:${skill.relative_path || skill.dir_name}`,
        name: skill.name,
        description: skill.description,
        entryPath: entryPath(skill.path),
        source: "project" as const,
      })),
    ...library
      .filter((skill) => skill.central_path)
      .map((skill) => ({
        id: `library:${skill.id}`,
        name: skill.name,
        description: skill.description,
        entryPath: entryPath(skill.central_path),
        source: "library" as const,
      })),
  ];
  const paths = new Set<string>();
  return options
    .filter((skill) => {
      if (paths.has(skill.entryPath)) return false;
      paths.add(skill.entryPath);
      return true;
    })
    .sort(
      (a, b) =>
        a.source.localeCompare(b.source) || a.name.localeCompare(b.name),
    );
}

export function composeTaskPrompt(
  template: string,
  skills: TaskSkill[],
  context: string,
  labels: { skills: (names: string) => string; task: string },
): string {
  const skillNames = [...new Set(skills.map((skill) => `$${skill.name}`))];
  return [
    template.trim(),
    skillNames.length ? labels.skills(skillNames.join(", ")) : "",
    context.trim() ? `${labels.task}\n${context.trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** An Issue mode can override the checkout's legacy GitHub default. */
export function taskWorkflowSkill(
  instructions: string,
  provider: RepositoryTask["provider"],
  issueMode?: IssueLaunchMode,
): string | undefined {
  const declarations = new Map(
    [
      ...instructions.matchAll(
        /^<!-- agent-hub-task-workflow: (github|(?:github|gitlab)\.issue\.(?:complete|refine))=([a-z0-9]+(?:[-_][a-z0-9]+)*) -->$/gm,
      ),
    ].map(([, scope, skill]) => [scope, skill]),
  );
  return (
    (issueMode && declarations.get(`${provider}.issue.${issueMode}`)) ||
    declarations.get(provider)
  );
}

type TaskLabel = Pick<
  RepositoryTask,
  "kind" | "provider" | "number" | "title" | "repository" | "host"
>;

export function taskLabelPrefix(task: TaskLabel): string {
  const kind =
    task.kind === "issue" ? "issue" : task.provider === "github" ? "pr" : "mr";
  return `${kind}-${task.number}`;
}

/** A repository key within the existing Herdr name, independent of the tab heading. */
export function taskRunPrefix(task: TaskLabel): string {
  let hash = 2166136261;
  for (const character of JSON.stringify([
    task.provider,
    task.host,
    task.repository,
  ])) {
    hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  }
  return `${taskLabelPrefix(task)}-${(hash >>> 0).toString(36)}`;
}

export function taskAgentName(task: TaskLabel): string {
  const prefix = taskRunPrefix(task);
  const suffix = crypto.randomUUID().slice(0, 6);
  const slug = task.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .slice(0, Math.max(0, 32 - prefix.length - suffix.length - 2))
    .replace(/-+$/, "");
  return [prefix, slug, suffix].filter(Boolean).join("-");
}

export function taskTabLabel(task: TaskLabel): string {
  const title = [...task.title]
    .map((character) => {
      const code = character.charCodeAt(0);
      return code < 32 || (code >= 127 && code <= 159) ? " " : character;
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  const prefix = taskLabelPrefix(task);
  const label = [...(title ? `${prefix} · ${title}` : prefix)];
  return label.length <= 80
    ? label.join("")
    : `${label.slice(0, 79).join("").trimEnd()}…`;
}
