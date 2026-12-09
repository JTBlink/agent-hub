import { useEffect, useRef, type ReactNode } from "react";

const HOLD_MS = 500;
const MOVE_DISTANCE = 8;

export function TerminalPasteButton({
  label,
  title,
  unavailable,
  onPaste,
  onHistory,
  children,
}: {
  label: string;
  title: string;
  unavailable: boolean;
  onPaste: () => void;
  onHistory: () => void;
  children: ReactNode;
}) {
  const hold = useRef<{ timer: number; x: number; y: number } | null>(null);
  const opened = useRef(false);
  const cancelHold = () => {
    if (hold.current) window.clearTimeout(hold.current.timer);
    hold.current = null;
  };
  useEffect(() => cancelHold, [unavailable]);

  const openHistory = () => {
    cancelHold();
    if (!unavailable) {
      opened.current = true;
      onHistory();
    }
  };

  return (
    <button
      type="button"
      className="app-button-ghost flex size-8 shrink-0 items-center justify-center p-0 aria-disabled:opacity-50"
      aria-label={label}
      aria-disabled={unavailable}
      aria-haspopup="dialog"
      aria-keyshortcuts="Shift+F10"
      title={title}
      onPointerDown={(event) => {
        opened.current = false;
        cancelHold();
        if (event.button !== 0 || unavailable) return;
        hold.current = {
          x: event.clientX,
          y: event.clientY,
          timer: window.setTimeout(openHistory, HOLD_MS),
        };
      }}
      onPointerMove={(event) => {
        const origin = hold.current;
        if (
          origin &&
          Math.hypot(event.clientX - origin.x, event.clientY - origin.y) >
            MOVE_DISTANCE
        )
          cancelHold();
      }}
      onPointerUp={cancelHold}
      onPointerCancel={cancelHold}
      onPointerLeave={cancelHold}
      onContextMenu={(event) => {
        event.preventDefault();
        openHistory();
      }}
      onKeyDown={(event) => {
        if (
          event.key === "ContextMenu" ||
          (event.shiftKey && event.key === "F10")
        ) {
          event.preventDefault();
          openHistory();
        }
      }}
      onClick={(event) => {
        if (unavailable || (opened.current && event.detail > 0)) return;
        onPaste();
      }}
    >
      {children}
    </button>
  );
}
