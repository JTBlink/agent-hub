import { useLayoutEffect, useRef, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { getAppScale } from "../lib/textScale";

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
      className="fixed z-[100] overflow-y-auto overscroll-contain rounded-lg border border-border bg-surface p-1.5 shadow-card-hover"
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
            className="agent-sidebar-skill-option flex w-full items-center gap-2.5 rounded-md border-l-2 border-transparent px-2.5 py-2 text-left text-xs text-primary hover:bg-surface-hover"
            onClick={() => onChoose(name)}
          >
            <span className="min-w-0 flex-1">
              <span
                className="block truncate font-mono font-medium"
                title={name}
              >
                <span className="text-[var(--color-brand-violet)]">$</span>
                {name}
              </span>
              {description && (
                <span
                  className="mt-0.5 block truncate text-muted"
                  title={description}
                >
                  {description}
                </span>
              )}
            </span>
            {index === active && (
              <kbd
                aria-hidden="true"
                className="shrink-0 rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[11px] leading-none text-secondary"
              >
                Tab
              </kbd>
            )}
          </button>
        ))}
      </div>
      {status && (
        <p role="status" className="px-2.5 py-2 text-xs text-secondary">
          {status}
        </p>
      )}
    </div>,
    document.body,
  );
}
