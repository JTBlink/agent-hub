import { useEffect, useState } from "react";
import { Clipboard, History, Image as ImageIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  readTerminalClipboard,
  type TerminalClipboard,
} from "../../lib/terminalApi";
import { AppDialog } from "../AppDialog";
import {
  rememberTerminalClipboardText,
  terminalClipboardHistory,
} from "./terminalNativeClipboard";

export function TerminalClipboardDialog({
  onClose,
  onPaste,
  onPasteCurrent,
}: {
  onClose: () => void;
  onPaste: (text: string) => void;
  onPasteCurrent: () => void;
}) {
  const { t } = useTranslation();
  const [current, setCurrent] = useState<TerminalClipboard | null>();
  useEffect(() => {
    let active = true;
    void readTerminalClipboard().then(
      (content) => {
        if (!active) return;
        if (content.kind === "text")
          rememberTerminalClipboardText(content.text);
        setCurrent(content);
      },
      () => {
        if (active) setCurrent(null);
      },
    );
    return () => {
      active = false;
    };
  }, []);

  const latest = current?.kind === "text" ? current.text : "";
  const entries = terminalClipboardHistory().filter((text) => text !== latest);
  const image = current?.kind === "image";
  const row = (text: string, isCurrent: boolean) => {
    const isImage = isCurrent && image;
    const Icon = isImage ? ImageIcon : isCurrent ? Clipboard : History;
    return (
      <li key={isCurrent ? "current" : `history-${text}`}>
        <button
          type="button"
          className={`flex w-full items-start gap-3 rounded-lg px-3 py-2.5 text-left text-sm transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent ${isCurrent ? "bg-accent/10" : "text-secondary"}`}
          onClick={isImage ? onPasteCurrent : () => onPaste(text)}
        >
          <Icon
            aria-hidden
            size={15}
            className={`mt-0.5 shrink-0 ${isCurrent ? "text-accent-light" : "text-muted"}`}
          />
          <span className="line-clamp-3 min-w-0 flex-1 whitespace-pre-wrap break-words leading-5">
            {text.length > 300 ? `${text.slice(0, 300)}…` : text}
          </span>
          {isCurrent && !isImage && (
            <span className="shrink-0 rounded-md bg-accent/10 px-1.5 py-0.5 text-xs font-medium text-accent-light">
              {t("terminal.clipboardCurrent")}
            </span>
          )}
        </button>
      </li>
    );
  };
  return (
    <AppDialog title={t("terminal.clipboardHistory")} onClose={onClose}>
      <div
        data-initial-focus
        tabIndex={-1}
        className="max-h-[55vh] overflow-y-auto outline-none"
      >
        {image || latest || entries.length ? (
          <ul className="space-y-1">
            {image
              ? row(t("terminal.clipboardCurrentImage"), true)
              : latest && row(latest, true)}
            {entries.map((text) => row(text, false))}
          </ul>
        ) : (
          <p role="status" className="py-6 text-center text-sm text-muted">
            {t(
              current === undefined
                ? "common.loading"
                : "terminal.clipboardHistoryEmpty",
            )}
          </p>
        )}
      </div>
    </AppDialog>
  );
}
