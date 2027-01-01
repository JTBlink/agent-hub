import {
  Fragment,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { getAppScale } from "../lib/textScale";
import { ActivityBarIcon } from "./ActivityBarIcon";

type Item = { id: string; active: boolean; node: ReactNode };

export function ActivityOverflow({
  label,
  items,
  triggerClass,
}: {
  label: string;
  items: Item[];
  triggerClass: string;
}) {
  const area = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const [slots, setSlots] = useState(Infinity);
  useLayoutEffect(() => {
    const element = area.current!;
    if (typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const height = element.getBoundingClientRect().height;
      const row = element
        .querySelector(".activity-bar-item")
        ?.getBoundingClientRect().height;
      if (row) setSlots(Math.floor((height + 0.01) / row));
      popup.current?.hidePopover?.();
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, [items.length]);
  const visible = items.slice(
    0,
    items.length > slots ? Math.max(0, slots - 1) : items.length,
  );
  const active = items.find((item) => item.active);
  if (active && visible.length && !visible.includes(active))
    visible[visible.length - 1] = active;
  const hidden = items.filter((item) => !visible.includes(item));
  const render = ({ id, node }: Item) => <Fragment key={id}>{node}</Fragment>;

  return (
    <div ref={area} className="min-h-0 flex-1">
      {visible.map(render)}
      {hidden.length > 0 && (
        <>
          <button
            type="button"
            ref={trigger}
            popoverTarget={id}
            title={label}
            aria-label={label}
            className={triggerClass}
          >
            <ActivityBarIcon name="ellipsis" />
          </button>
          <div
            id={id}
            popover="auto"
            ref={popup}
            aria-label={label}
            role="group"
            className="activity-overflow fixed m-0 overflow-y-auto rounded-md border border-border bg-surface p-1 text-primary shadow-lg"
            onBeforeToggle={(event) => {
              if (event.newState !== "open") return;
              const rect = trigger.current!.getBoundingClientRect();
              const scale = getAppScale();
              const style = event.currentTarget.style;
              style.left = (rect.right + 4) / scale + "px";
              style.bottom = (window.innerHeight - rect.bottom) / scale + "px";
              style.maxHeight = (rect.bottom - 6) / scale + "px";
            }}
            onToggle={(event) => {
              if (event.newState === "open")
                event.currentTarget
                  .querySelector<HTMLElement>("a,button")
                  ?.focus();
            }}
            onClick={(event) => {
              if ((event.target as Element).closest("a,button"))
                event.currentTarget.hidePopover();
            }}
            onBlur={(event) => {
              if (
                event.relatedTarget &&
                event.relatedTarget !== trigger.current &&
                !event.currentTarget.contains(event.relatedTarget)
              )
                event.currentTarget.hidePopover();
            }}
            onKeyDown={(event) => {
              const entries = Array.from(
                event.currentTarget.querySelectorAll<HTMLElement>("a,button"),
              );
              const index = entries.indexOf(
                document.activeElement as HTMLElement,
              );
              const count = entries.length;
              if (!count) return;
              const next: Record<string, number> = {
                ArrowDown: (index + 1) % count,
                ArrowUp: (index + count - 1) % count,
                Home: 0,
                End: count - 1,
              };
              if (Object.hasOwn(next, event.key)) {
                event.preventDefault();
                entries[next[event.key]].focus();
              }
            }}
          >
            {hidden.map(render)}
          </div>
        </>
      )}
    </div>
  );
}
