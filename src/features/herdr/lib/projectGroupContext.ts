import type { TFunction } from "i18next";
import type { Catalog, ProjectGroup } from "./herdrProjectGroups";

/** Only copy project metadata and the descriptions the user authored. */
export function groupContext(
  group: ProjectGroup,
  catalog: Catalog,
  session: string,
) {
  return {
    session,
    group: {
      id: group.id,
      name: group.name,
      description: group.description,
      projects: group.members.map((m) => {
        const item = catalog.resolve(m);
        return {
          name: item?.name || m.name,
          role: m.primary ? "primary" : "related",
          description: m.description,
          path: item?.binding.path ?? m.binding?.path ?? null,
          workspaces: (item?.spaces ?? []).map((s) => ({
            id: s.workspace_id,
            name: s.label,
            path: s.worktree?.checkout_path || s.directory,
            branch: s.branch,
            head: s.head ?? null,
          })),
        };
      }),
    },
  };
}

export function groupMarkdown(
  { session, group }: ReturnType<typeof groupContext>,
  t: TFunction,
  cli?: string,
) {
  const lines = [
    `# ${t("herdr.groups.group")} · ${group.name}`,
    `- ${t("herdr.groups.localSession")} · ${session}`,
    `- ID · ${group.id}`,
  ];
  const command = groupCommand(cli, session, group.id);
  if (command) lines.push(`- ${t("herdr.groups.command")} · \`${command}\``);
  if (group.description) lines.push("", group.description);
  for (const p of group.projects) {
    const role = t(
      p.role === "primary" ? "herdr.groups.primary" : "herdr.groups.related",
    );
    lines.push("", `## ${p.name || t("herdr.groups.unresolved")} · ${role}`);
    if (p.description) lines.push(p.description);
    lines.push(`- ${p.path ?? t("herdr.groups.unresolved")}`);
    for (const s of p.workspaces) {
      lines.push(
        "- " +
          [
            s.name,
            s.branch || s.head?.slice(0, 8),
            s.path !== p.path ? s.path : null,
            s.id,
          ]
            .filter(Boolean)
            .join(" · "),
      );
    }
  }
  return lines.join("\n");
}

/** Never put free-form project names, paths or notes in a shell command. */
export function groupCommand(
  cli: string | undefined,
  session: string,
  id: string,
) {
  if (
    !cli ||
    !/^[a-z][a-z0-9-]*-cli$/.test(cli) ||
    !/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(id) ||
    !/^(default|hc:[a-zA-Z0-9_][a-zA-Z0-9_.-]*)$/.test(session)
  )
    return;
  return [
    cli,
    "--json",
    "project-groups",
    ...(session === "default" ? [] : ["--session", session]),
    "context",
    id,
  ].join(" ");
}
