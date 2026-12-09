import { useLayoutEffect, useRef, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { getAppScale } from "../lib/textScale";
import { cn } from "../utils";

export interface SkillSuggestion {
  name: string;
  description: string | null;
}

export function AgentSidebarSkillSuggestions({
  id,
  anchor,
  options,
  active,
  status,
  onChoose,
}: {
  id: string;
  anchor: RefObject<HTMLTextAreaElement | null>;
  options: SkillSuggestion[];
  active: number;
  status: string;
  onChoose: (name: string) => void;
}) {
  const { t } = useTranslation();
  const popup = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = popup.current;
    const textarea = anchor.current;
    if (!panel || !textarea) return;
    const place = () => {
      const scale = getAppScale();
      const bounds = textarea.getBoundingClientRect();
      const width = window.innerWidth / scale;
      const height = window.innerHeight / scale;
      const margin = 8;
      const gap = 4;
      const panelWidth = Math.min(bounds.width / scale, width - margin * 2);
      const above = bounds.top / scale - gap;
      const below = bounds.bottom / scale + gap;
      const availableAbove = above - margin;
      const availableBelow = height - below - margin;
      const upwards = availableAbove >= Math.min(200, availableBelow);
      Object.assign(panel.style, {
        left: `${Math.max(margin, Math.min(bounds.left / scale, width - panelWidth - margin))}px`,
        width: `${panelWidth}px`,
        top: upwards ? "auto" : `${below}px`,
        bottom: upwards ? `${height - above}px` : "auto",
        maxHeight: `${Math.max(0, Math.min(200, upwards ? availableAbove : availableBelow))}px`,
      });
    };
    place();
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    observer?.observe(textarea);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [anchor]);
  useLayoutEffect(() => {
    document
      .getElementById(`${id}-${active}`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [id, active, options]);

  return createPortal(
    <div
      ref={popup}
      className="fixed z-[100] overflow-y-auto rounded-md border border-border bg-surface p-1 shadow-xl"
      onMouseDown={(event) => event.preventDefault()}
    >
      <div
        id={id}
        role="listbox"
        aria-label={t("agentSidebar.skillSuggestions")}
      >
        {options.map(({ name, description }, index) => (
          <button
            id={`${id}-${index}`}
            key={name}
            type="button"
            tabIndex={-1}
            role="option"
            aria-selected={index === active}
            className={cn(
              "block w-full rounded px-2 py-1.5 text-left text-xs text-primary hover:bg-surface-hover",
              index === active && "bg-surface-active",
            )}
            onClick={() => onChoose(name)}
          >
            <span className="block truncate" title={name}>
              ${name}
            </span>
            {description && (
              <span className="block truncate text-muted" title={description}>
                {description}
              </span>
            )}
          </button>
        ))}
      </div>
      {status && (
        <p role="status" className="px-2 py-1.5 text-xs text-muted">
          {status}
        </p>
      )}
    </div>,
    document.body,
  );
}
