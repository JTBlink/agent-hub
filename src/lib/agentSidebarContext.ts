import type { TFunction } from "i18next";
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
