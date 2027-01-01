import { useEffect, useRef, useState } from "react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import {
  ArrowUp,
  ArrowDown,
  ChevronDown,
  ChevronRight,
  Copy,
  Folder,
  FolderOpen,
  Pencil,
  FolderMinus,
  ClipboardCopy,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { CardActionMenu } from "../../../components/CardActionMenu";
import { cn } from "../../../utils";
import type { ProjectGroup } from "../lib/herdrProjectGroups";
import { groupTarget, looseTarget } from "./herdrWorkspaceGrouping";

export type CopyFormat = "markdown" | "json" | "paths" | "command";

export function UngroupedHeading({ count }: { count: number }) {
  const { t } = useTranslation();
  const { isOver, setNodeRef } = useDroppable({ id: looseTarget });
  return (
    <h3
      ref={setNodeRef}
      className={cn(
        "rounded px-2 py-2 text-xs font-medium text-secondary",
        isOver && "bg-accent-bg ring-1 ring-inset ring-accent",
      )}
    >
      {t("herdr.groups.other")} · {count}
    </h3>
  );
}

export function HerdrGroupHeading({
  group,
  disabled,
  index,
  total,
  toggle,
  edit,
  remove,
  move,
  copy,
  rename,
  hasPaths,
  hasCommand,
}: {
  group: ProjectGroup;
  disabled: boolean;
  index: number;
  total: number;
  toggle: () => void;
  edit: () => void;
  remove: () => void;
  move: (offset: number) => void;
  copy: (format: CopyFormat) => void;
  rename: (value: string) => Promise<boolean>;
  hasPaths: boolean;
  hasCommand: boolean;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string>();
  const row = useRef<HTMLButtonElement>(null);
  const id = groupTarget(group.id);
  const { setNodeRef, isOver } = useDroppable({ id, disabled });
  const drag = useDraggable({ id, disabled: disabled || total < 2 });
  const FolderIcon = group.folded ? Folder : FolderOpen;
  const Arrow = group.folded ? ChevronRight : ChevronDown;
  const pointerToggle = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  useEffect(() => () => clearTimeout(pointerToggle.current), []);
  const editName = () => {
    clearTimeout(pointerToggle.current);
    setDraft(group.name);
  };
  const finish = () => {
    setDraft(undefined);
    requestAnimationFrame(() => row.current?.focus());
  };
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "flex h-8 items-center gap-1 rounded px-1 text-xs text-secondary",
        isOver && "bg-accent-bg ring-1 ring-inset ring-accent",
        drag.isDragging && "opacity-50",
      )}
    >
      {draft !== undefined ? (
        <form
          className="flex min-w-0 flex-1"
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") finish();
          }}
          onSubmit={async (e) => {
            e.preventDefault();
            if (await rename(draft)) finish();
          }}
        >
          <input
            className="app-input h-7 w-full"
            ref={(node) => {
              if (node && document.activeElement !== node) {
                node.focus();
                node.select();
              }
            }}
            aria-label={t("herdr.groups.name")}
            maxLength={64}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => setDraft(undefined)}
          />
        </form>
      ) : (
        <>
          <button
            type="button"
            ref={(node) => {
              row.current = node;
              drag.setNodeRef(node);
            }}
            title={group.name}
            disabled={disabled}
            className="flex min-w-0 flex-1 items-center gap-1.5 rounded py-1.5 pr-1 hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-accent"
            aria-expanded={!group.folded}
            onClick={(e) => {
              if (e.detail === 0) toggle();
              if (e.detail === 1)
                pointerToggle.current = setTimeout(toggle, 220);
            }}
            onDoubleClick={editName}
            onPointerDown={(event) => drag.listeners?.onPointerDown?.(event)}
            onKeyDown={(e) => {
              if (e.key === "F2") {
                e.preventDefault();
                editName();
              }
            }}
          >
            <Arrow size={13} className="shrink-0" />
            <FolderIcon size={14} className="shrink-0 text-accent" />
            <span className="truncate font-medium">{group.name}</span>
            <span className="ml-auto text-muted">{group.members.length}</span>
          </button>
          <CardActionMenu
            contextTarget={row}
            label={t("herdr.groups.actions", { name: group.name })}
            triggerClassName="h-6 w-6"
            disabled={disabled}
            actions={[
              {
                key: "copy",
                label: t("herdr.groups.copy"),
                icon: <ClipboardCopy size={14} />,
                onSelect: () => copy("markdown"),
              },
              {
                key: "more",
                label: t("herdr.groups.more"),
                icon: <Copy size={14} />,
                submenu: [
                  {
                    key: "command",
                    label: t("herdr.groups.command"),
                    disabled: !hasCommand,
                    onSelect: () => copy("command"),
                  },
                  {
                    key: "paths",
                    label: t("herdr.groups.paths"),
                    disabled: !hasPaths,
                    onSelect: () => copy("paths"),
                  },
                  {
                    key: "json",
                    label: t("herdr.groups.json"),
                    onSelect: () => copy("json"),
                  },
                ],
              },
              {
                key: "edit",
                separatorBefore: true,
                label: t("herdr.groups.manage"),
                icon: <Pencil size={14} />,
                onSelect: edit,
              },
              { key: "rename", label: t("common.rename"), onSelect: editName },
              ...(total > 1
                ? [
                    {
                      key: "up",
                      label: t("herdr.groups.up"),
                      disabled: index === 0,
                      icon: <ArrowUp size={14} />,
                      onSelect: () => move(-1),
                    },
                    {
                      key: "down",
                      label: t("herdr.groups.down"),
                      disabled: index === total - 1,
                      icon: <ArrowDown size={14} />,
                      onSelect: () => move(1),
                    },
                  ]
                : []),
              {
                key: "remove",
                separatorBefore: true,
                danger: true,
                label: t("herdr.groups.remove"),
                icon: <FolderMinus size={14} />,
                onSelect: remove,
              },
            ]}
          />
        </>
      )}
    </div>
  );
}
