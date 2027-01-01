import { useState, useRef, useLayoutEffect } from "react";
import { positionFor } from "../../lib/themedSelect";
import { getAppScale } from "../../lib/textScale";
export function useModelPopup() {
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [open, toggle] = useState(false);
  function close() {
    toggle(false);
    trigger.current?.focus({ preventScroll: true });
  }
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const anchor = trigger.current;
      const panel = popup.current;
      const rect = positionFor(anchor, 8, {
        fitContent: true,
        minWidth: 416,
        maxHeight: 294,
      });
      if (!anchor || !panel || !rect) return;
      const right = anchor.getBoundingClientRect().right / getAppScale();
      Object.assign(panel.style, {
        width: rect.width + "px",
        height: rect.height + "px",
        top: rect.top + "px",
        left: Math.max(8, Math.min(rect.left, right - rect.width)) + "px",
      });
    };
    const outside = (e: Event) => {
      if (
        e.target instanceof Node &&
        !popup.current?.contains(e.target) &&
        !trigger.current?.contains(e.target)
      )
        toggle(false);
    };
    place();
    popup.current?.querySelector("input")?.focus({ preventScroll: true });
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open]);
  return { trigger, popup, open, toggle, close };
}
