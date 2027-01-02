import type { TFunction } from "i18next";
import { herdrDirectoryKey } from "../integrations/herdr/contracts";
import type { Project } from "./tauri";

export interface AgentContextSection {
  id: string;
  title: string;
  fields?: readonly { label: string; value: string }[];
  items?: readonly { id: string; text: string }[];
}

export interface AgentSidebarEvidence {
  sections: readonly AgentContextSection[];
  attachment?: {
    label: string;
    title: string;
    read: () => Promise<string>;
  };
}

export interface AgentSidebarRequest {
  id: string;
  subject?: string;
  instruction?: string;
  /** A short, non-sensitive CLI guide for the interactive Agent tab. */
  terminalGuide?: { label: string; prompt: string };
  openTerminal?: boolean;
  workspace?: { projectId?: string; path: string };
  sections?: readonly AgentContextSection[];
  loadContext?: () => Promise<AgentSidebarEvidence>;
}

export interface AgentPageContext {
  id: string;
  title: string;
  fields?: readonly {
    label: string;
    value: string | number | null | undefined;
  }[];
  workspace?: AgentSidebarRequest["workspace"];
}

export function agentPageRequest({
  id,
  title,
  fields = [],
  workspace,
}: AgentPageContext): AgentSidebarRequest {
  return {
    id,
    subject: title,
    workspace,
    sections: [
      {
        id,
        title,
        fields: fields.flatMap(({ label, value }) =>
          value == null || value === ""
            ? []
            : [{ label, value: String(value) }],
        ),
      },
    ],
  };
}

export interface AgentSidebarTarget {
  projectId: string;
  worktreePath: string;
}

type ProjectCheckouts = (
  projectId: string,
) => readonly { path: string; available: boolean }[];

/**
 * Picks the default delivery checkout. A request bound to a registered project
 * runs in that repository, whichever project is open. The open worktree is kept
 * only when the request names the same project's root; unbound requests fall
 * back to the open workspace.
 */
export function agentSidebarTarget(
  requested: AgentSidebarRequest["workspace"],
  projects: readonly Project[],
  active: { project?: Project; path?: string },
  checkouts: ProjectCheckouts = () => [],
): AgentSidebarTarget | undefined {
  const bound = requested && boundCheckout(requested, projects, checkouts);
  if (bound) {
    const { project, path } = bound;
    return {
      projectId: project.id,
      worktreePath:
        path ??
        (active.project?.id === project.id && active.path
          ? active.path
          : project.path),
    };
  }
  return active.project
    ? {
        projectId: active.project.id,
        worktreePath: active.path ?? active.project.path,
      }
    : undefined;
}

/** `path` is set only when the request names a checkout other than the root. */
function boundCheckout(
  { projectId, path }: NonNullable<AgentSidebarRequest["workspace"]>,
  projects: readonly Project[],
  checkouts: ProjectCheckouts,
): { project: Project; path?: string } | undefined {
  const key = herdrDirectoryKey(path) ?? "";
  if (projectId) {
    const project = projects.find(({ id }) => id === projectId);
    return (
      project && {
        project,
        path: key === herdrDirectoryKey(project.path) ? undefined : path,
      }
    );
  }
  // Task directories may be a linked worktree or a folder inside a checkout.
  let best: { project: Project; dir: string; root: boolean } | undefined;
  for (const project of projects) {
    const root = herdrDirectoryKey(project.path) ?? "";
    const dirs = [
      root,
      ...checkouts(project.id).flatMap(({ path, available }) =>
        available ? [herdrDirectoryKey(path) ?? ""] : [],
      ),
    ];
    for (const dir of dirs) {
      if (
        dir &&
        (key === dir || key.startsWith(`${dir}/`)) &&
        dir.length > (best?.dir.length ?? 0)
      )
        best = { project, dir, root: dir === root };
    }
  }
  return (
    best && { project: best.project, path: best.root ? undefined : best.dir }
  );
}

export function agentContextText(sections: readonly AgentContextSection[]) {
  return sections
    .map(({ title, fields = [], items = [] }) =>
      [
        `## ${title}`,
        ...fields.map(({ label, value }) => `- ${label}: ${value}`),
        ...items.map(({ text }) => `- ${text}`),
      ].join("\n"),
    )
    .join("\n\n");
}

export function workbenchAgentRequest(
  project: Project | undefined,
  path: string | undefined,
  t: TFunction,
  panel: string,
  pageTitle?: string,
): AgentSidebarRequest {
  const sections: AgentContextSection[] = [];
  if (pageTitle) {
    sections.push({
      id: "page",
      title: t("agentSidebar.currentPage"),
      items: [{ id: "title", text: pageTitle }],
    });
  }
  if (project && path) {
    sections.push({
      id: "workspace",
      title: t("agentSidebar.workspace"),
      fields: [
        { label: t("agentSidebar.project"), value: project.name },
        { label: t("agentSidebar.directory"), value: path },
      ],
    });
  }
  return {
    id: `workbench-agent:${panel}`,
    workspace: project && path ? { projectId: project.id, path } : undefined,
    sections,
  };
}
