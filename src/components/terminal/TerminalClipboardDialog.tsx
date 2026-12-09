import { useEffect, useState } from "react";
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
  if (latest) entries.unshift(latest);
  const image = current?.kind === "image";
  return (
    <AppDialog title={t("terminal.clipboardHistory")} onClose={onClose}>
      {image || entries.length ? (
        <ul className="space-y-1">
          {image && (
            <li>
              <button
                type="button"
                className="app-button-ghost w-full rounded p-2 text-left text-sm"
                onClick={onPasteCurrent}
              >
                {t("terminal.clipboardCurrentImage")}
              </button>
            </li>
          )}
          {entries.map((text) => (
            <li key={text}>
              <button
                type="button"
                className="app-button-ghost w-full rounded p-2 text-left text-sm"
                onClick={() => onPaste(text)}
              >
                {text === latest && (
                  <span className="mb-1 block text-xs text-muted">
                    {t("terminal.clipboardCurrent")}
                  </span>
                )}
                <span className="line-clamp-3 whitespace-pre-wrap break-all font-mono">
                  {text.length > 300 ? `${text.slice(0, 300)}…` : text}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p role="status" className="text-sm text-muted">
          {t(
            current === undefined
              ? "common.loading"
              : "terminal.clipboardHistoryEmpty",
          )}
        </p>
      )}
    </AppDialog>
  );
}
