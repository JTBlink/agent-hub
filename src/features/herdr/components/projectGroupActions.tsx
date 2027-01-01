import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { Copy, FolderInput, FolderPlus } from "lucide-react";
import { toast } from "sonner";
import type { TFunction } from "i18next";
import type { CardMenuAction } from "../../../components/CardActionMenu";
import {
  moveMember,
  type Catalog,
  type ProjectChoice,
  type ProjectGroup as Group,
} from "../lib/herdrProjectGroups";
import {
  groupContext,
  groupMarkdown,
  groupCommand,
} from "../lib/projectGroupContext";
import type { CopyFormat } from "./HerdrGroupHeading";

export function projectGroupActions({
  groups,
  catalog,
  owners,
  session,
  cli,
  busy,
  t,
  save,
  start,
}: {
  groups: Group[];
  catalog: Catalog;
  owners: Map<ProjectChoice, Group>;
  session: string;
  cli?: string;
  busy: boolean;
  t: TFunction;
  save: (groups: Group[]) => Promise<boolean>;
  start: (group?: Group, preselect?: ProjectChoice) => void;
}) {
  const copy = async (g: Group, format: CopyFormat) => {
    const info = groupContext(g, catalog, session);
    const text =
      format === "command"
        ? groupCommand(cli, session, g.id)
        : format === "markdown"
          ? groupMarkdown(info, t, cli)
          : format === "json"
            ? JSON.stringify(info, null, 2)
            : info.group.projects
                .map((p) => p.path)
                .filter(Boolean)
                .join("\n");
    if (!text) return;
    try {
      await writeText(text);
      toast.success(t("herdr.copied"));
    } catch {
      toast.error(t("terminal.clipboardFailed"));
    }
  };
  const move = (item: ProjectChoice, target?: Group) => {
    if (busy || target === owners.get(item)) return;
    void save(moveMember(groups, catalog, item, target?.id));
  };
  const menu = (id: string): CardMenuAction[] => {
    const item = catalog.rows.get(id);
    if (!item) return [];
    const owner = owners.get(item);
    return [
      ...(owner
        ? [
            {
              key: "context",
              label: t("herdr.groups.copy"),
              icon: <Copy size={14} />,
              onSelect: () => void copy(owner, "markdown"),
            },
          ]
        : []),
      {
        key: "move_group",
        label: t("herdr.groups.move"),
        icon: <FolderInput size={14} />,
        disabled: busy,
        submenu: [
          ...groups.map((g) => ({
            key: g.id,
            label: g.name,
            checked: g === owner,
            onSelect: () => move(item, g),
          })),
          ...(owner
            ? [
                {
                  key: "ungroup",
                  label: t("herdr.groups.ungroup"),
                  onSelect: () => move(item),
                },
              ]
            : []),
          {
            key: "create",
            separatorBefore: !!groups.length,
            icon: <FolderPlus size={14} />,
            label: t("herdr.groups.create"),
            onSelect: () => start(undefined, item),
          },
        ],
      },
    ];
  };
  return { copy, move, menu };
}
