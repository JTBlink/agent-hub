import {
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { Plus, SquarePen, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { CardActionMenu } from "../CardActionMenu";

export function TerminalTabButton({
  name,
  selected,
  onSelect,
  onRename,
  onNew,
  onClose,
  icon,
  status,
  reorder,
}: {
  name: string;
  selected: boolean;
  onSelect: () => void;
  onRename?: (name: string) => void;
  onNew?: () => void;
  onClose?: () => void;
  icon: ReactNode;
  status?: ReactNode;
  reorder?: Pick<ComponentProps<"button">, "onDragStart" | "onDragEnd"> & {
    moveBy: (direction: -1 | 1) => void;
  };
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const button = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const cancelled = useRef(false);
  const wasEditing = useRef(false);
  const rename = () => {
    setDraft(name);
    cancelled.current = false;
    setEditing(true);
  };
  useLayoutEffect(() => {
    if (editing) {
      wasEditing.current = true;
      input.current?.focus();
      input.current?.select();
    } else if (wasEditing.current) {
      wasEditing.current = false;
      button.current?.focus();
    }
  }, [editing]);
  const finish = () => {
    if (!cancelled.current) onRename?.(draft.trim());
    setEditing(false);
  };
  return (
    <>
      {editing ? (
        <input
          ref={input}
          value={draft}
          aria-label={t("terminal.renameTab")}
          className="app-input my-1 w-40 min-w-0 text-xs"
          onChange={(event) => setDraft(event.target.value)}
          onBlur={finish}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === "Escape") {
              event.preventDefault();
              cancelled.current = event.key === "Escape";
              finish();
            }
          }}
        />
      ) : (
        <>
          <button
            ref={button}
            type="button"
            role="tab"
            aria-selected={selected}
            className="flex h-full max-w-48 items-center gap-1.5 px-2 text-xs focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
            title={name}
            draggable={!!reorder}
            onDragStart={reorder?.onDragStart}
            onDragEnd={reorder?.onDragEnd}
            aria-keyshortcuts={reorder && "Alt+ArrowLeft Alt+ArrowRight"}
            onClick={onSelect}
            onDoubleClick={onRename ? rename : undefined}
            onKeyDown={(event) => {
              if (
                event.altKey &&
                reorder &&
                (event.key === "ArrowLeft" || event.key === "ArrowRight")
              ) {
                event.preventDefault();
                reorder.moveBy(event.key === "ArrowLeft" ? -1 : 1);
                return;
              }
              if (onRename && event.key === "F2") {
                event.preventDefault();
                rename();
              }
            }}
          >
            {icon}
            <span className="truncate">{name}</span>
            {status}
          </button>
          <CardActionMenu
            contextOnly
            contextTarget={button}
            label={t("terminal.tabActions")}
            actions={[
              ...(onRename
                ? [
                    {
                      key: "rename",
                      label: t("terminal.renameTab"),
                      icon: <SquarePen size={14} />,
                      onSelect: rename,
                    },
                  ]
                : []),
              {
                key: "new",
                label: t("terminal.newMenu"),
                icon: <Plus size={14} />,
                disabled: !onNew,
                onSelect: () => onNew?.(),
              },
              ...(onClose
                ? [
                    {
                      key: "close",
                      label: t("common.close"),
                      icon: <X size={14} />,
                      onSelect: onClose,
                      separatorBefore: true,
                    },
                  ]
                : []),
            ]}
          />
        </>
      )}
    </>
  );
}
