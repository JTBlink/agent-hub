import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type ButtonHTMLAttributes,
} from "react";
import { createPortal } from "react-dom";
import { CircleHelp } from "lucide-react";
import { getAppScale } from "../lib/textScale";
import { cn } from "../utils";

/** Short, non-interactive help anchored to an accessible icon button. */
export function HelpTooltip({
  label,
  children,
  triggerContent,
  triggerClassName,
  triggerProps,
  placement = "bottom",
  onActivate,
}: {
  label: string;
  children: ReactNode;
  triggerContent?: ReactNode;
  triggerClassName?: string;
  placement?: "bottom" | "right" | "top";
  triggerProps?: Pick<
    ButtonHTMLAttributes<HTMLButtonElement>,
    "aria-description" | "aria-busy" | "aria-disabled" | "onPointerDown"
  >;
  onActivate?: () => void;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const cancelClose = () => clearTimeout(closeTimer.current);
  const show = () => {
    cancelClose();
    setOpen(true);
  };
  const hideSoon = () => {
    cancelClose();
    closeTimer.current = setTimeout(() => setOpen(false), 150);
  };
  useEffect(() => () => clearTimeout(closeTimer.current), []);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      if (!trigger.current || !panel.current) return;
      const scale = getAppScale();
      const rect = trigger.current.getBoundingClientRect();
      const height = panel.current.getBoundingClientRect().height / scale;
      const width = panel.current.getBoundingClientRect().width / scale;
      const right = rect.right / scale + 6;
      if (
        placement === "right" &&
        right + width + 8 <= window.innerWidth / scale
      ) {
        setPosition({
          left: right,
          top: Math.max(
            8,
            Math.min(
              (rect.top + rect.height / 2) / scale - height / 2,
              window.innerHeight / scale - height - 8,
            ),
          ),
        });
        return;
      }
      const bottom = rect.bottom / scale + 6;
      const top = rect.top / scale - height - 6;
      const above =
        (placement === "top" && top >= 8) ||
        bottom + height > window.innerHeight / scale - 8;
      setPosition({
        left: Math.max(
          8,
          Math.min(rect.left / scale, window.innerWidth / scale - width - 8),
        ),
        top: Math.max(8, above ? top : bottom),
      });
    };
    place();
    const observer = new ResizeObserver(place);
    if (panel.current) observer.observe(panel.current);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    const dismiss = (event: MouseEvent) => {
      if (
        !trigger.current?.contains(event.target as Node) &&
        !panel.current?.contains(event.target as Node)
      )
        setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (trigger.current === document.activeElement) event.stopPropagation();
        cancelClose();
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", dismiss);
    document.addEventListener("keydown", escape, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      document.removeEventListener("mousedown", dismiss);
      document.removeEventListener("keydown", escape, true);
    };
  }, [open, placement]);
  return (
    <>
      <button
        {...triggerProps}
        ref={trigger}
        type="button"
        aria-label={label}
        aria-describedby={open ? id : undefined}
        className={cn(
          "inline-flex items-center rounded hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
          triggerContent ? "max-w-full gap-2 text-left" : "shrink-0 text-muted",
          triggerClassName,
        )}
        onMouseEnter={show}
        onMouseLeave={hideSoon}
        onFocus={show}
        onBlur={() => setOpen(false)}
        onClick={(event) => {
          event.preventDefault();
          event.stopPropagation();
          if (onActivate) {
            cancelClose();
            setOpen(false);
            onActivate();
          } else show();
        }}
      >
        {triggerContent ?? <CircleHelp size={14} aria-hidden="true" />}
      </button>
      {open &&
        createPortal(
          <div
            ref={panel}
            id={id}
            role="tooltip"
            className={cn(
              "fixed z-[200] max-w-[calc(100vw/var(--app-scale)-1rem)] whitespace-normal rounded-md border border-border bg-surface text-xs font-normal leading-5 text-secondary shadow-card",
              placement !== "bottom"
                ? "w-max break-words px-2 py-1"
                : "w-72 px-3 py-2",
            )}
            style={position}
            onMouseEnter={cancelClose}
            onMouseLeave={hideSoon}
          >
            {children}
          </div>,
          document.body,
        )}
    </>
  );
}
