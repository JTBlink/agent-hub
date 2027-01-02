import { useLayoutEffect, useRef, type ReactNode } from "react";

/** Shared strip geometry and reveal behavior. Each workspace owns its tabs and their lifetimes. */
export function WorkspaceTabStrip({
  label,
  selectionRevision = 0,
  children,
}: {
  label: string;
  selectionRevision?: number;
  children: ReactNode;
}) {
  const stripRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    let previous: HTMLElement | null = null;
    const revealSelection = () => {
      const selected = strip.querySelector<HTMLElement>(
        '[role="tab"][aria-selected="true"]',
      );
      if (selected === previous) return;
      previous = selected;
      const tab = selected?.parentElement;
      if (!tab || strip.clientWidth === 0) return;
      const left = tab.offsetLeft;
      const right = left + tab.offsetWidth;
      if (left < strip.scrollLeft) {
        strip.scrollLeft = left;
      } else if (right > strip.scrollLeft + strip.clientWidth) {
        strip.scrollLeft = Math.min(left, right - strip.clientWidth);
      }
    };

    // Editor tabs can change selection through a portal without rendering this strip.
    const observer = new MutationObserver(revealSelection);
    observer.observe(strip, {
      subtree: true,
      childList: true,
      attributeFilter: ["aria-selected"],
    });
    revealSelection();
    return () => observer.disconnect();
  }, [selectionRevision]);
  return (
    <div
      ref={stripRef}
      role="tablist"
      aria-label={label}
      className="terminal-tab-strip relative flex h-full min-w-0 flex-1 overflow-x-auto overflow-y-hidden"
    >
      {children}
    </div>
  );
}
