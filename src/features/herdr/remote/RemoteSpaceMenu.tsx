import { useRef, type ReactNode } from "react";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { toast } from "sonner";
import { getErrorMessage } from "../../../lib/error";
import type { HerdrWorkspace } from "../lib/herdrControlApi";
import { Copy, Palette, Pencil, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  CardActionMenu,
  type CardSubmenuAction,
} from "../../../components/CardActionMenu";

/** Actions for one workspace on another machine. */
export function RemoteSpaceMenu({
  workspace,
  machineName,
  colorAction,
  onRename,
  onClose,
  children,
}: {
  workspace: Pick<HerdrWorkspace, "label" | "directory" | "branch">;
  machineName: string;
  colorAction: Omit<CardSubmenuAction, "icon">;
  onRename?: () => void;
  onClose?: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const row = useRef<HTMLDivElement>(null);
  const { label: name, directory, branch } = workspace;
  const copy = async (text: string) => {
    try {
      await writeText(text);
      toast.success(t("herdr.copied"));
    } catch (cause) {
      toast.error(getErrorMessage(cause, t("common.error")));
    }
  };
  return (
    <div ref={row} className="group/space-row relative min-w-0">
      {children}
      <CardActionMenu
        contextTarget={row}
        className="absolute right-1 top-1.5"
        triggerClassName="pointer-events-none bg-surface opacity-0 group-hover/space-row:pointer-events-auto group-hover/space-row:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100 aria-expanded:pointer-events-auto aria-expanded:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100"
        label={t("herdr.spaceActions", { name })}
        actions={[
          ...(onRename
            ? [
                {
                  key: "rename_space",
                  label: t("herdr.renameSpace"),
                  icon: <Pencil size={14} />,
                  onSelect: onRename,
                },
              ]
            : []),
          { ...colorAction, icon: <Palette size={14} /> },
          {
            key: "copy_info",
            separatorBefore: true,
            label: t("herdr.copySpaceInfo"),
            icon: <Copy size={14} />,
            onSelect: () =>
              void copy(
                [`${machineName} / ${name}`, directory, branch]
                  .filter(Boolean)
                  .join("\n"),
              ),
          },
          {
            key: "copy_path",
            label: t("common.copyPath"),
            icon: <Copy size={14} />,
            disabled: !directory,
            onSelect: () => {
              if (directory) void copy(directory);
            },
          },
          ...(onClose
            ? [
                {
                  key: "close_space",
                  label: t("herdr.closeSpace"),
                  icon: <X size={14} />,
                  danger: true,
                  separatorBefore: true,
                  onSelect: onClose,
                },
              ]
            : []),
        ]}
      />
    </div>
  );
}
