import type { Terminal } from "@xterm/xterm";

const MOUSE_TRACKING_DISABLED = "none";
const LEGACY_C_KEY_CODE = 67;

/** Consume one native paste before xterm's text-only clipboard listener. */
export function bindTerminalPaste(
  node: HTMLElement,
  terminal: Pick<Terminal, "paste" | "input">,
  nativePaste?: (isCurrent: () => boolean) => Promise<void>,
  onError?: (error: unknown) => void,
) {
  let disposed = false;
  let queue = Promise.resolve();
  const request = (
    isTargetCurrent = () => node.contains(document.activeElement),
  ) => {
    if (!nativePaste) return;
    const current = () => !disposed && isTargetCurrent();
    queue = queue
      .then(() => {
        if (current()) return nativePaste(current);
      })
      .catch((error) => {
        if (current()) onError?.(error);
      });
  };
  const keydown = (event: KeyboardEvent) => {
    if (
      !nativePaste ||
      event.isComposing ||
      event.altKey ||
      event.key.toLowerCase() !== "v" ||
      !(event.metaKey || event.ctrlKey)
    )
      return;
    if (event.ctrlKey && !event.metaKey && !event.shiftKey) {
      // xterm delivers the original Ctrl+V directly to the foreground program.
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) request();
  };
  const paste = (event: ClipboardEvent) => {
    if (nativePaste) {
      event.preventDefault();
      event.stopImmediatePropagation();
      request();
      return;
    }
    const clipboard = event.clipboardData;
    if (!clipboard) return;
    const image =
      Array.from(clipboard.types).some((type) => type.startsWith("image/")) ||
      Array.from(clipboard.items).some((item) =>
        item.type.startsWith("image/"),
      );
    if (!image && !clipboard.types.includes("text/plain")) return;
    event.preventDefault();
    event.stopPropagation();
    if (image) {
      // Let the foreground TUI read the original system clipboard as an image.
      terminal.input("\x16", true);
    } else {
      // xterm applies newline normalization and the application's bracketed mode.
      terminal.paste(clipboard.getData("text/plain"));
    }
  };
  node.addEventListener("paste", paste, true);
  node.addEventListener("keydown", keydown, true);
  const dispose = () => {
    disposed = true;
    node.removeEventListener("paste", paste, true);
    node.removeEventListener("keydown", keydown, true);
  };
  return { request, dispose };
}

/** Allow local Option-drag even when the foreground program reports mouse events. */
export function bindTerminalSelectionMouse(
  node: HTMLElement,
  terminal: Terminal,
) {
  const down = (event: MouseEvent) => {
    if (event.button === 0 && event.altKey) {
      // Keep xterm's column selection available when mouse tracking is off.
      const mouseTracking =
        terminal.modes.mouseTrackingMode !== MOUSE_TRACKING_DISABLED;
      terminal.options.macOptionClickForcesSelection = mouseTracking;
      terminal.options.altClickMovesCursor = !mouseTracking;
    }
  };
  node.addEventListener("mousedown", down, true);
  return () => node.removeEventListener("mousedown", down, true);
}

/** Return false to keep selection shortcuts out of the foreground program. */
export function terminalSelectionKeyHandler(
  terminal: Pick<
    Terminal,
    "hasSelection" | "clearSelection" | "onSelectionChange" | "scrollToBottom"
  >,
  copy: () => Promise<boolean>,
) {
  const handledKeys = new Set<string>();
  const copyAndFollow = async () => {
    let selectionChanged = false;
    const selection = terminal.onSelectionChange(
      () => (selectionChanged = true),
    );
    try {
      if ((await copy()) && !selectionChanged) {
        terminal.clearSelection();
        terminal.scrollToBottom();
      }
    } finally {
      selection.dispose();
    }
  };
  return (event: KeyboardEvent) => {
    const key =
      event.keyCode === LEGACY_C_KEY_CODE ? "c" : event.key.toLowerCase();
    if (event.type === "keyup") handledKeys.delete(key);
    if (event.type !== "keydown") return true;
    if (!event.repeat) handledKeys.delete(key);
    const plain =
      !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
    const follow = plain && key === "enter";
    const clear = plain && key === "escape";
    const copyOnly =
      key === "c" && !event.altKey && (event.ctrlKey || event.metaKey);
    if (!handledKeys.has(key)) {
      if (!(follow || clear || copyOnly) || !terminal.hasSelection())
        return true;
      handledKeys.add(key);
      if (follow) void copyAndFollow();
      if (copyOnly) void copy();
      if (clear) terminal.clearSelection();
    }
    event.preventDefault();
    event.stopPropagation();
    return false;
  };
}

/** Copy completed selections once, without copying every intermediate drag range. */
export function bindTerminalSelectionCopy(
  node: HTMLElement,
  terminal: Terminal,
  copy: () => void,
) {
  let dragging = false;
  let disposed = false;
  let previous = "";
  const flush = () => {
    if (disposed || dragging) return;
    const selection = terminal.getSelection();
    if (selection !== previous && selection.trim()) copy();
    previous = selection;
  };
  const down = (event: MouseEvent) => {
    if (event.button !== 0) return;
    dragging = true;
  };
  const up = (event: MouseEvent) => {
    if (event.button !== 0 || !dragging) return;
    dragging = false;
    // A new drag can select the same text after another app changed the clipboard.
    previous = "";
    queueMicrotask(flush);
  };
  const selection = terminal.onSelectionChange(() => queueMicrotask(flush));
  node.addEventListener("mousedown", down, true);
  document.addEventListener("mouseup", up);
  return () => {
    disposed = true;
    selection.dispose();
    node.removeEventListener("mousedown", down, true);
    document.removeEventListener("mouseup", up);
  };
}
