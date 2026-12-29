import {
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
} from "react";
import { LoaderCircle, TerminalSquare } from "lucide-react";
import { TabCloseButton } from "../TabCloseButton";
import { AgentIcon } from "../AgentIcon";
import { useTranslation } from "react-i18next";
import type { Project } from "../../lib/tauri";
import type { TerminalTab } from "../../lib/terminalLayout";
import { cn } from "../../utils";
import { herdrAgents } from "@app/herdr";
import { terminalTabLabel } from "../../lib/terminalTabName";
import { TerminalTabButton } from "./TerminalTabButton";
import { TerminalProgramIcon } from "./TerminalProgramIcon";

// Match the shared status precedence used by the Herdr App tab strip.
const agentStates = ["blocked", "done", "working", "idle"] as const;

function tabAgentStatus(tab: TerminalTab) {
  const statuses = tab.panes.flatMap((pane) => {
    const status = tab.corePaneAppearance?.[pane]?.status;
    return status ? [status] : [];
  });
  return agentStates.find((state) => statuses.includes(state));
}

function TabAgentStatus({
  state,
}: {
  state: ReturnType<typeof tabAgentStatus>;
}) {
  const { t } = useTranslation();
  if (!state || state === "idle") return null;
  const label = t(`herdr.states.${state}`);
  return (
    <span
      className="inline-flex shrink-0 items-center"
      role="img"
      title={label}
      aria-label={label}
    >
      {state === "working" ? (
        <LoaderCircle
          size={12}
          className="text-accent-light motion-safe:animate-spin"
          aria-hidden
        />
      ) : (
        <span
          className={cn(
            "size-1.5 rounded-full",
            state === "blocked" ? "bg-warning" : "bg-success",
          )}
        />
      )}
    </span>
  );
}

function activePaneIcon(tab: TerminalTab) {
  const active = tab.corePaneAppearance?.[tab.activePane];
  const agent = active ? active.agent : tab.agent;
  const terminal = (
    <TerminalSquare size={13} className="shrink-0" aria-hidden />
  );
  if (agent) {
    const known = herdrAgents.find((value) => value.id === agent);
    return (
      <AgentIcon
        agentKey={agent}
        displayName={known?.label ?? agent}
        className="size-4 rounded-none border-0 bg-transparent"
        fallback={terminal}
      />
    );
  }
  return active?.program ? (
    <TerminalProgramIcon program={active.program} />
  ) : (
    terminal
  );
}

export function TerminalTabs({
  tabs,
  projects,
  activeId,
  selectionRevision = 0,
  scoped,
  onSelect,
  onClose,
  canClose,
  onNew,
  onRename,
  onMove,
  canMove,
  children,
}: {
  children?: ReactNode;
  tabs: TerminalTab[];
  projects: Project[];
  activeId: string;
  selectionRevision?: number;
  scoped: boolean;
  onSelect: (tab: TerminalTab) => void;
  onClose?: (tab: TerminalTab) => void;
  canClose?: (tab: TerminalTab) => boolean;
  onNew?: (tab: TerminalTab) => void;
  onRename?: (tab: TerminalTab, name: string) => void;
  onMove?: (source: TerminalTab, anchor: TerminalTab, before: boolean) => void;
  canMove?: (source: TerminalTab, anchor: TerminalTab) => boolean;
}) {
  const { t } = useTranslation();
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
  const [dragging, setDragging] = useState<string>();
  const [dropTarget, setDropTarget] = useState<string>();
  const sourceIndex = tabs.findIndex((tab) => tab.id === dragging);
  const source = tabs[sourceIndex];
  const resetDrag = () => {
    setDragging(undefined);
    setDropTarget(undefined);
  };
  const movable = (source: TerminalTab, anchor: TerminalTab) =>
    !!onMove && source.id !== anchor.id && (canMove?.(source, anchor) ?? true);
  return (
    <div
      ref={stripRef}
      role="tablist"
      aria-label={t("terminal.sessions")}
      className="terminal-tab-strip relative flex h-full min-w-0 flex-1 overflow-x-auto"
    >
      {tabs.map((tab, index) => {
        const dropAllowed = !!source && movable(source, tab);
        const before = index < sourceIndex;
        const allowDrop = (event: DragEvent) => {
          if (!dropAllowed) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          setDropTarget(tab.id);
        };
        const status = tabAgentStatus(tab);
        const close =
          onClose && (canClose?.(tab) ?? true) ? () => onClose(tab) : undefined;
        const project = projects.find(
          (project) => project.id === tab.projectId,
        );
        return (
          <div
            key={tab.id}
            className={cn(
              "relative flex h-full shrink-0 items-center border-b-2",
              tab.id === activeId
                ? "border-accent bg-accent-bg text-primary"
                : "border-transparent text-muted hover:bg-surface-hover hover:text-primary",
              dropAllowed &&
                dropTarget === tab.id &&
                cn(
                  "before:pointer-events-none before:absolute before:inset-y-1 before:w-0.5 before:bg-accent",
                  before ? "before:left-0" : "before:right-0",
                ),
            )}
            onDragEnter={allowDrop}
            onDragOver={allowDrop}
            onDragLeave={(event) => {
              if (
                event.relatedTarget instanceof Node &&
                event.currentTarget.contains(event.relatedTarget)
              )
                return;
              setDropTarget((current) =>
                current === tab.id ? undefined : current,
              );
            }}
            onDrop={(event) => {
              if (!dropAllowed || !source) return;
              event.preventDefault();
              resetDrag();
              onMove?.(source, tab, before);
            }}
          >
            <TerminalTabButton
              name={terminalTabLabel(
                tab,
                index,
                (scoped ? undefined : project?.name) || t("terminal.title"),
              )}
              selected={tab.id === activeId}
              icon={activePaneIcon(tab)}
              status={<TabAgentStatus state={status} />}
              onSelect={() => onSelect(tab)}
              onRename={onRename ? (name) => onRename(tab, name) : undefined}
              onNew={onNew ? () => onNew(tab) : undefined}
              onClose={close}
              reorder={
                tabs.some((anchor) => movable(tab, anchor))
                  ? {
                      onDragStart: (event) => {
                        event.dataTransfer.effectAllowed = "move";
                        event.dataTransfer.setData(
                          "application/x-agenthub-tab",
                          tab.id,
                        );
                        setDragging(tab.id);
                      },
                      onDragEnd: resetDrag,
                      moveBy: (direction) => {
                        const anchor = tabs[index + direction];
                        if (anchor && movable(tab, anchor))
                          onMove?.(tab, anchor, direction < 0);
                      },
                    }
                  : undefined
              }
            />
            {close && (
              <TabCloseButton
                aria-label={
                  tab.development
                    ? t("fileTree.hideDevelopmentTerminal")
                    : t("terminal.closeTab", { number: index + 1 })
                }
                title={
                  tab.development
                    ? t("fileTree.hideDevelopmentTerminal")
                    : t("terminal.closeTab", { number: index + 1 })
                }
                onClick={close}
              />
            )}
          </div>
        );
      })}
      {children}
    </div>
  );
}
