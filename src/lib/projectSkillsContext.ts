import type { TFunction } from "i18next";
import type {
  AgentContextSection,
  AgentSidebarRequest,
} from "./agentSidebarContext";
import type { ProjectSkillEntry } from "./projectSkillEntries";
import type { Project } from "./tauri";

const CONTEXT_ITEM_LIMIT = 20;

export interface ProjectSkillsView {
  project: Pick<Project, "id" | "name" | "path">;
  total: number;
  visible: readonly ProjectSkillEntry[];
  /** Active filters as shown on the page, e.g. the search text and status. */
  filters: readonly string[];
  selected: readonly ProjectSkillEntry[];
  detail: ProjectSkillEntry | null;
}

function skillLine(skill: ProjectSkillEntry, t: TFunction) {
  const agents = [
    ...new Set(
      skill.variants
        .filter((variant) => variant.enabled)
        .map((variant) => variant.agent_display_name),
    ),
  ];
  return [
    skill.name,
    skill.relative_path,
    agents.length
      ? t("agentSidebar.skillEnabledIn", { agents: agents.join(", ") })
      : t("agentSidebar.skillDisabled"),
  ].join(" · ");
}

function skillItems(skills: readonly ProjectSkillEntry[], t: TFunction) {
  const items = skills
    .slice(0, CONTEXT_ITEM_LIMIT)
    .map((skill) => ({ id: skill.id, text: skillLine(skill, t) }));
  if (skills.length > CONTEXT_ITEM_LIMIT)
    items.push({
      id: "more",
      text: t("agentSidebar.moreItems", {
        count: skills.length - CONTEXT_ITEM_LIMIT,
      }),
    });
  return items;
}

/** What the project skills page shows, for the Agent sidebar's context capture. */
export function projectSkillsRequest(
  { project, total, visible, filters, selected, detail }: ProjectSkillsView,
  t: TFunction,
): AgentSidebarRequest {
  const title = t("worktree.projectSkills");
  const sections: AgentContextSection[] = [
    {
      id: "project-skills",
      title,
      fields: [
        { label: t("agentSidebar.project"), value: project.name },
        { label: t("agentSidebar.directory"), value: project.path },
        ...(filters.length
          ? [{ label: t("agentSidebar.filters"), value: filters.join(" · ") }]
          : []),
        {
          label: t("agentSidebar.visibleItems"),
          value: `${visible.length} / ${total}`,
        },
      ],
      items: skillItems(visible, t),
    },
  ];
  if (selected.length)
    sections.push({
      id: "project-skills-selected",
      title: t("agentSidebar.selectedItems", { count: selected.length }),
      items: skillItems(selected, t),
    });
  if (detail)
    sections.push({
      id: "project-skills-detail",
      title: t("agentSidebar.item"),
      fields: [
        {
          label: t("agentSidebar.directory"),
          value: detail.primaryVariant.path,
        },
      ],
      items: [
        { id: detail.id, text: skillLine(detail, t) },
        ...(detail.description
          ? [{ id: "description", text: detail.description }]
          : []),
      ],
    });
  return {
    id: `project-skills:${project.id}`,
    subject: `${project.name} · ${title}`,
    workspace: { projectId: project.id, path: project.path },
    sections,
  };
}
