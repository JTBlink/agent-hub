import type { Terminal } from "@xterm/xterm";
import { readTerminalClipboard } from "../../lib/terminalApi";

/** Share native file/text/image handling between keyboard and context-menu paste. */
export async function pasteTerminalClipboard(
  terminal: Pick<Terminal, "paste" | "input">,
  isCurrent: () => boolean,
  onImage?: (preview: string) => void,
  mode: "paste" | "preview" = "paste",
) {
  const content = await readTerminalClipboard();
  if (!isCurrent()) return;
  if (content.kind === "text" && mode === "paste") terminal.paste(content.text);
  else if (content.kind === "image") {
    if (mode === "paste") terminal.input("\x16", true);
    if (content.preview) onImage?.(content.preview);
  }
}
