import { useRef, type ReactNode } from "react";
import { Palette, Pencil, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  CardActionMenu,
  type CardSubmenuAction,
} from "../../../components/CardActionMenu";

/** Actions for one workspace on another machine. */
export function RemoteSpaceMenu({
  name,
  colorAction,
  onRename,
  onClose,
  children,
}: {
  name: string;
  colorAction: Omit<CardSubmenuAction, "icon">;
  onRename?: () => void;
  onClose?: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const row = useRef<HTMLDivElement>(null);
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
