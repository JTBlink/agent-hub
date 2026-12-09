import type { IssueLaunchMode, TaskSkill } from "./taskPrompt";

export interface TaskStartPreferences {
  session: string;
  sourcePath: string;
  createNew: boolean;
  agentKind: string;
  skills: TaskSkill[];
  promptTemplate: string | null;
  refinementPromptTemplate: string | null;
}

export const defaultTaskStartPreferences: TaskStartPreferences = {
  session: "",
  sourcePath: "",
  createNew: false,
  agentKind: "",
  skills: [],
  promptTemplate: null,
  refinementPromptTemplate: null,
};
const key = (projectId: string) =>
  `agent-hub.taskStart:${encodeURIComponent(projectId)}`;
const issueTemplateKey = (mode: IssueLaunchMode) =>
  `agent-hub.issuePromptTemplate:${mode}`;
const issueTemplatesChanged = "agent-hub:issue-prompt-templates-changed";

/** An unset template may use a legacy project template. Null selects the built-in default. */
export function readIssuePromptTemplate(
  mode: IssueLaunchMode,
): string | null | undefined {
  try {
    const stored = localStorage.getItem(issueTemplateKey(mode));
    if (stored === null) return undefined;
    const value: unknown = JSON.parse(stored);
    return typeof value === "string" || value === null ? value : undefined;
  } catch {
    return undefined;
  }
}

export function saveIssuePromptTemplate(
  mode: IssueLaunchMode,
  template: string | null,
): boolean {
  try {
    localStorage.setItem(issueTemplateKey(mode), JSON.stringify(template));
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(issueTemplatesChanged));
  return true;
}

export function subscribeIssuePromptTemplates(listener: () => void) {
  window.addEventListener(issueTemplatesChanged, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(issueTemplatesChanged, listener);
    window.removeEventListener("storage", listener);
  };
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function skill(value: unknown): value is TaskSkill {
  return (
    record(value) &&
    typeof value.id === "string" &&
    typeof value.name === "string" &&
    typeof value.entryPath === "string" &&
    (value.source === "project" || value.source === "library")
  );
}

/** Per-project reusable options only; issue content, branch names and Agent identities remain transient. */
export function readTaskStartPreferences(
  projectId: string,
): TaskStartPreferences {
  try {
    const value: unknown = JSON.parse(
      localStorage.getItem(key(projectId)) ?? "null",
    );
    if (!record(value) || value.version !== 1)
      return { ...defaultTaskStartPreferences };
    return {
      session: typeof value.session === "string" ? value.session : "",
      sourcePath: typeof value.sourcePath === "string" ? value.sourcePath : "",
      createNew: value.createNew === true,
      agentKind: typeof value.agentKind === "string" ? value.agentKind : "",
      promptTemplate:
        typeof value.promptTemplate === "string" ? value.promptTemplate : null,
      refinementPromptTemplate:
        typeof value.refinementPromptTemplate === "string"
          ? value.refinementPromptTemplate
          : null,
      skills: Array.isArray(value.skills)
        ? value.skills.filter(skill).slice(0, 100)
        : [],
    };
  } catch {
    return { ...defaultTaskStartPreferences };
  }
}

export function saveTaskStartPreferences(
  projectId: string,
  preferences: TaskStartPreferences,
): boolean {
  try {
    const {
      session,
      sourcePath,
      createNew,
      agentKind,
      promptTemplate,
      refinementPromptTemplate,
      skills,
    } = preferences;
    localStorage.setItem(
      key(projectId),
      JSON.stringify({
        version: 1,
        session,
        sourcePath,
        createNew,
        agentKind,
        promptTemplate,
        refinementPromptTemplate,
        skills: skills.map(({ id, name, entryPath, source }) => ({
          id,
          name,
          entryPath,
          source,
        })),
      }),
    );
    return true;
  } catch {
    return false;
  }
}
