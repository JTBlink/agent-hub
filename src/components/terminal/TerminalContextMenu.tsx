import { useEffect, useState, type RefObject } from "react";
import {
  ClipboardPaste,
  Copy,
  MousePointer2,
  SquareDashed,
  Trash2,
} from "lucide-react";
import type { Terminal } from "@xterm/xterm";
import { useTranslation } from "react-i18next";
import { CardActionMenu, type CardMenuAction } from "../CardActionMenu";

function usesHostMenu(
  terminal: Terminal | null,
  event: MouseEvent | KeyboardEvent,
  attachedTui: boolean,
  sendToProgram: boolean,
) {
  return (
    !!terminal &&
    (event.shiftKey ||
      event instanceof KeyboardEvent ||
      (!attachedTui &&
        (!sendToProgram || terminal.modes.mouseTrackingMode === "none")))
  );
}

export function TerminalContextMenu({
  target,
  terminal,
  attachedTui,
  paneActions = [],
  onCopy,
  onPaste,
}: {
  target: RefObject<HTMLDivElement | null>;
  terminal: RefObject<Terminal | null>;
  attachedTui: boolean;
  paneActions?: CardMenuAction[];
  onCopy: () => void;
  onPaste: () => void;
}) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState(false);
  const [sendToProgram, setSendToProgram] = useState(false);
  useEffect(() => {
    const node = target.current;
    if (!node) return;
    const routeMouse = (event: MouseEvent) => {
      // Prevent xterm from also reporting a click that opens the host menu.
      if (
        event.button === 2 &&
        usesHostMenu(terminal.current, event, attachedTui, sendToProgram)
      )
        event.stopPropagation();
    };
    node.addEventListener("mousedown", routeMouse, true);
    node.addEventListener("mouseup", routeMouse, true);
    return () => {
      node.removeEventListener("mousedown", routeMouse, true);
      node.removeEventListener("mouseup", routeMouse, true);
    };
  }, [attachedTui, sendToProgram, target, terminal]);
  return (
    <CardActionMenu
      contextOnly
      contextTarget={target}
      label={t("terminal.contextMenu")}
      shouldOpenContextMenu={(event) =>
        usesHostMenu(terminal.current, event, attachedTui, sendToProgram)
      }
      onOpenChange={(open) => {
        if (open) setSelected(terminal.current?.hasSelection() ?? false);
      }}
      actions={[
        {
          key: "copy",
          label: t("terminal.copySelection"),
          icon: <Copy size={14} />,
          disabled: !selected,
          onSelect: onCopy,
        },
        {
          key: "paste",
          label: t("terminal.paste"),
          icon: <ClipboardPaste size={14} />,
          onSelect: onPaste,
        },
        {
          key: "select-all",
          label: t("terminal.selectAll"),
          icon: <SquareDashed size={14} />,
          onSelect: () => terminal.current?.selectAll(),
        },
        {
          key: "clear",
          label: t("herdr.clear"),
          icon: <Trash2 size={14} />,
          onSelect: () => terminal.current?.clear(),
        },
        ...(!attachedTui
          ? [
              {
                key: "right-click",
                label: t(
                  sendToProgram
                    ? "terminal.useAppRightClick"
                    : "terminal.sendRightClick",
                ),
                icon: <MousePointer2 size={14} />,
                separatorBefore: true,
                onSelect: () => setSendToProgram(!sendToProgram),
              },
            ]
          : []),
        ...paneActions,
      ]}
    />
  );
}
