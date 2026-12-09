import type { Terminal } from "@xterm/xterm";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { readTerminalClipboard } from "../../lib/terminalApi";

const HISTORY_LIMIT = 20;
const HISTORY_TEXT_LIMIT = 64 * 1024;
let history: string[] = [];

export function rememberTerminalClipboardText(text: string) {
  if (text && text.length <= HISTORY_TEXT_LIMIT)
    history = [text, ...history.filter((item) => item !== text)].slice(
      0,
      HISTORY_LIMIT,
    );
}

export function terminalClipboardHistory(): readonly string[] {
  return history;
}

export async function copyTerminalText(text: string) {
  await writeText(text);
  rememberTerminalClipboardText(text);
}

/** Share native file/text/image handling between keyboard and context-menu paste. */
export async function pasteTerminalClipboard(
  terminal: Pick<Terminal, "paste" | "input">,
  isCurrent: () => boolean,
) {
  const content = await readTerminalClipboard();
  if (!isCurrent()) return;
  if (content.kind === "text") {
    terminal.paste(content.text);
    rememberTerminalClipboardText(content.text);
  } else terminal.input("\x16", true);
}
