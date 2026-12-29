import { useEffect, useRef, useState } from "react";
import { TerminalClipboardDialog } from "./terminal/TerminalClipboardDialog";
import { readText } from "@tauri-apps/plugin-clipboard-manager";
import { ClipboardList, ClipboardPaste, Copy, History, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

const sideKey = "workbench.clipboard.side";

export function FloatingClipboard({
  onPasteHistory,
}: {
  onPasteHistory: (text?: string) => void;
}) {
  const [history, setHistory] = useState(false);
  const selectHistory = (text?: string) => {
    setHistory(false);
    onPasteHistory(text);
  };
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [left, setLeft] = useState(
    () => localStorage.getItem(sideKey) !== "right",
  );
  const root = useRef<HTMLDivElement>(null);
  const drag = useRef<number | null>(null);
  const target = useRef<Element | null>(null);
  useEffect(() => {
    if (!open) return;
    function outside(e: PointerEvent) {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    }
    function escape(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
    }
    document.addEventListener("pointerdown", outside, true);
    window.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      window.removeEventListener("keydown", escape, true);
    };
  }, [open]);

  async function run(action: "copy" | "paste" | "history") {
    setOpen(false);
    const field = target.current;
    if (action === "history") {
      setHistory(true);
      return;
    }
    try {
      if (!(field instanceof HTMLElement) || !field.isConnected) throw Error();
      field.focus({ preventScroll: true });
      if (
        !field.dispatchEvent(
          new CustomEvent("workbench-clipboard", {
            bubbles: true,
            cancelable: true,
            detail: action,
          }),
        )
      )
        return;
      if (action === "copy") {
        if (!document.execCommand("copy")) throw Error();
      } else {
        const text = await readText();
        if (
          document.activeElement !== field ||
          !text ||
          !document.execCommand("insertText", false, text)
        )
          throw Error();
      }
    } catch {
      toast.error(t("terminal.clipboardFailed"));
    }
  }

  const actions = [
    { action: "copy", label: t("common.copy"), Icon: Copy },
    { action: "paste", label: t("terminal.paste"), Icon: ClipboardPaste },
    { action: "history", label: t("terminal.clipboardHistory"), Icon: History },
  ] as const;
  const button =
    "app-button-ghost flex size-7 items-center justify-center rounded-lg p-0";
  const Toggle = open ? X : ClipboardList;
  if (history)
    return (
      <TerminalClipboardDialog
        onClose={() => setHistory(false)}
        onPaste={selectHistory}
        onPasteCurrent={() => selectHistory()}
      />
    );
  return (
    <div
      ref={root}
      className={`absolute top-0 z-30 flex flex-row items-center gap-0.5 rounded-xl p-0.5 ${left ? "left-0" : "right-0"} ${open ? "bg-bg-secondary/90 shadow-md backdrop-blur" : "opacity-80 hover:opacity-100 focus-within:opacity-100"}`}
      onMouseDown={(e) => e.preventDefault()}
      onFocusCapture={(e) => {
        if (!root.current?.contains(e.relatedTarget as Node | null))
          target.current = e.relatedTarget as Element | null;
      }}
    >
      {open &&
        actions.map(({ action, label, Icon }) => (
          <button
            type="button"
            className={button}
            key={action}
            title={label}
            aria-label={label}
            onClick={() => void run(action)}
          >
            <Icon size={15} />
          </button>
        ))}
      <button
        type="button"
        className={`${button} touch-none cursor-grab active:cursor-grabbing ${left ? "order-first" : ""}`}
        aria-expanded={open}
        title={t("terminal.clipboardTools")}
        aria-label={t("terminal.clipboardTools")}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          if (!root.current?.contains(document.activeElement))
            target.current = document.activeElement;
          drag.current = e.clientX;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
        onPointerUp={(e) => {
          if (drag.current === null || Math.abs(e.clientX - drag.current) < 8)
            return;
          drag.current = null;
          const pane = root.current?.parentElement?.getBoundingClientRect();
          if (!pane) return;
          const next = e.clientX < pane.left + pane.width / 2;
          setLeft(next);
          localStorage.setItem(sideKey, next ? "left" : "right");
        }}
        onClick={(e) => {
          if (e.detail && drag.current === null) return;
          drag.current = null;
          setOpen(!open);
        }}
      >
        <Toggle size={16} />
      </button>
    </div>
  );
}
