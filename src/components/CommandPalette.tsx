import { useRecentRemoteProjects } from "../lib/recentRemoteProjects";
import { showProjectPathMenu } from "../lib/projectPathMenu";
import {
  useContext,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  matchesWorkbenchShortcut,
  useWorkbench,
  workbenchShortcutLabel,
} from "../app/product/workbench";
import { quickShot } from "../lib/tauri";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  Search,
  Layers,
  Download,
  Settings as SettingsIcon,
  FolderOpen,
  Folder,
  Home,
  ArrowRight,
  CalendarClock,
  History,
  FileText,
  SlidersHorizontal,
  ScanLine,
  Keyboard,
} from "lucide-react";
import { WorkspaceFilesContext } from "../hooks/useWorkspaceFiles";
import { paletteFilePath, usePaletteFile } from "../hooks/usePaletteFile";
import { useApp } from "../context/AppContext";
import { getSkillGroupIconOption } from "../lib/skillGroupIcons";
import {
  getSkillGroupDisplayName,
  getSkillGroupDisplayDescription,
} from "../lib/skillGroupDisplay";
import {
  featureSettingsAddress,
  featureSettingsPath,
  internalAddressPrefix,
} from "../lib/featureSettingsNavigation";
import {
  readCommandHistory,
  rememberCommand,
} from "../lib/commandPaletteHistory";
import { cn } from "../utils";
import {
  CommandPaletteHints,
  CommandPaletteTabs,
  type PaletteView,
} from "./CommandPaletteTabs";

import { applicationExecutionsPath } from "../features/applications/ApplicationRoutes";

const privateSettingsId = "action:feature-settings";

type ItemKind = "skill" | "skillGroup" | "project" | "action" | "file";

interface PaletteItem {
  id: string;
  kind: ItemKind;
  label: string;
  sublabel?: string;
  icon: React.ReactNode;
  shortcut?: string;
  run: () => void;
}

interface PaletteGroup {
  kind: ItemKind | "history";
  label: string;
  items: PaletteItem[];
}

export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const remoteProjects = useRecentRemoteProjects();
  const navigate = useNavigate();
  const {
    managedSkills,
    skillGroups,
    projects,
    viewedSkillGroup,
    setViewedSkillGroupId,
    openSkillDetailById,
  } = useApp();

  const [query, setQuery] = useState("");
  const [view, setView] = useState<PaletteView>("search");
  const [history, setHistory] = useState(readCommandHistory);
  const historyActive = view === "history";
  const { shortcuts } = useWorkbench();
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);

  const close = useCallback(() => {
    onOpenChange(false);
    setQuery("");
    setView("search");
    setActiveIndex(0);
  }, [onOpenChange]);

  const checkout = useContext(WorkspaceFilesContext)?.checkout;
  const remember = (id: string) => setHistory(rememberCommand(id, history));
  const file = usePaletteFile(
    query,
    open,
    (path) => {
      const explicit = paletteFilePath(path);
      if (explicit) remember(`file:${explicit}`);
      close();
    },
    checkout,
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if (matchesWorkbenchShortcut(e, shortcuts.commands)) {
        if (typing && !open) return;
        e.preventDefault();
        onOpenChange(!open);
      } else if (e.key === "Escape" && open) {
        e.preventDefault();
        close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close, onOpenChange, shortcuts.commands]);

  useEffect(() => {
    if (open) {
      const previousFocus = document.activeElement;
      setActiveIndex(0);
      const frame = requestAnimationFrame(() => inputRef.current?.focus());
      return () => {
        cancelAnimationFrame(frame);
        if (previousFocus instanceof HTMLElement && previousFocus.isConnected)
          previousFocus.focus();
      };
    }
  }, [open]);

  const groups = useMemo<PaletteGroup[]>(() => {
    const q = query.trim().toLowerCase();

    const recentIds = new Set(historyActive ? history : []);
    const featureSettingsItem: PaletteItem = {
      id: privateSettingsId,
      kind: "action",
      label: t("featureSettings.title"),
      sublabel: featureSettingsAddress,
      icon: <SlidersHorizontal className="h-3.5 w-3.5" />,
      run: () => navigate(featureSettingsPath),
    };
    if (q.startsWith(internalAddressPrefix)) {
      const showSettings =
        featureSettingsAddress.startsWith(q) &&
        (!historyActive || recentIds.has(featureSettingsItem.id));
      return [
        {
          kind: "action",
          label: t("commandPalette.actions"),
          items: showSettings ? [featureSettingsItem] : [],
        },
      ];
    }

    const matches = (id: string, ...labels: string[]) =>
      (!historyActive || recentIds.has(id)) &&
      (!q || labels.some((label) => label.toLowerCase().includes(q)));
    const skillItems: PaletteItem[] = managedSkills
      .filter((s) => matches(`skill:${s.id}`, s.name, s.description ?? ""))
      .slice(0, historyActive ? undefined : 8)
      .map((s) => ({
        id: `skill:${s.id}`,
        kind: "skill",
        label: s.name,
        sublabel: s.description || undefined,
        icon: <Layers className="h-3.5 w-3.5" />,
        run: () => {
          navigate("/my-skills");
          openSkillDetailById(s.id);
        },
      }));

    const skillGroupItems: PaletteItem[] = skillGroups
      .filter((s) =>
        matches(
          `skillGroup:${s.id}`,
          s.name,
          getSkillGroupDisplayName(s.name, t),
        ),
      )
      .slice(0, historyActive ? undefined : 6)
      .map((s) => {
        const option = getSkillGroupIconOption(s);
        const Icon = option.icon;
        return {
          id: `skillGroup:${s.id}`,
          kind: "skillGroup",
          label: getSkillGroupDisplayName(s.name, t),
          sublabel:
            getSkillGroupDisplayDescription(s, t) || `${s.skill_count} skills`,
          icon: <Icon className="h-3.5 w-3.5" />,
          run: () => {
            if (viewedSkillGroup?.id !== s.id) {
              setViewedSkillGroupId(s.id);
            }
            if (!window.location.pathname.endsWith("/my-skills")) {
              navigate("/my-skills");
            }
          },
        };
      });

    const projectItems: PaletteItem[] = projects
      .filter((p) => matches(`proj:${p.id}`, p.name, p.path))
      .slice(0, historyActive ? undefined : 5)
      .map((p) => ({
        id: `proj:${p.id}`,
        kind: "project",
        label: p.name,
        sublabel: p.path,
        icon: <Folder className="h-3.5 w-3.5" />,
        run: () => navigate(`/project/${p.id}`),
      }));

    const remoteItems: PaletteItem[] = remoteProjects
      .filter((p) => matches(p.url, p.name, p.path))
      .slice(0, historyActive ? undefined : 5)
      .map((p) => ({
        id: p.url,
        kind: "project",
        label: p.name,
        sublabel: p.path,
        icon: <Folder className="h-3.5 w-3.5" />,
        run: () => navigate(p.url, { state: { preserveSidebar: true } }),
      }));
    const actionDefs: PaletteItem[] = [
      {
        id: "action:dashboard",
        kind: "action",
        label: t("sidebar.dashboard"),
        icon: <Home className="h-3.5 w-3.5" />,
        run: () => navigate("/"),
      },
      {
        id: "action:automation",
        kind: "action",
        label: t("automation.title"),
        icon: <CalendarClock className="h-3.5 w-3.5" />,
        run: () => navigate("/automation"),
      },
      {
        id: "action:application-executions",
        kind: "action",
        label: t("applications.openExecutions"),
        icon: <History className="h-3.5 w-3.5" />,
        run: () => navigate(applicationExecutionsPath),
      },
      {
        id: "action:my-skills",
        kind: "action",
        label: t("sidebar.mySkills"),
        icon: <Layers className="h-3.5 w-3.5" />,
        run: () => navigate("/my-skills"),
      },
      {
        id: "action:install",
        kind: "action",
        label: t("sidebar.installSkills"),
        icon: <Download className="h-3.5 w-3.5" />,
        run: () => navigate("/install"),
      },
      {
        id: "action:install-local",
        kind: "action",
        label: t("commandPalette.scanImport"),
        icon: <FolderOpen className="h-3.5 w-3.5" />,
        run: () => navigate("/install?tab=local"),
      },
      {
        id: "action:quick-shot",
        kind: "action",
        label: t("quickShot.title"),
        icon: <ScanLine className="h-3.5 w-3.5" />,
        run: () => void quickShot.start(),
      },
      {
        id: "action:shortcut-settings",
        kind: "action",
        label: t("settings.tabs.shortcuts"),
        icon: <Keyboard className="h-3.5 w-3.5" />,
        run: () => navigate("/settings#shortcuts"),
      },
      {
        id: "action:settings",
        kind: "action",
        label: t("sidebar.settings"),
        icon: <SettingsIcon className="h-3.5 w-3.5" />,
        shortcut: workbenchShortcutLabel(shortcuts.settings),
        run: () => navigate("/settings"),
      },
    ];
    if (historyActive) actionDefs.push(featureSettingsItem);
    const actions = actionDefs.filter((item) =>
      matches(item.id, item.label, item.sublabel ?? ""),
    );

    // One order drives both visible groups and keyboard selection. Projects
    // retain the same registered order used by the sidebar.
    return [
      {
        kind: "project",
        label: t("commandPalette.projects"),
        items: [...projectItems, ...remoteItems],
      },
      {
        kind: "skillGroup",
        label: t("commandPalette.skillGroups"),
        items: skillGroupItems,
      },
      { kind: "skill", label: t("commandPalette.skills"), items: skillItems },
      { kind: "action", label: t("commandPalette.actions"), items: actions },
    ];
  }, [
    query,
    history,
    historyActive,
    remoteProjects,
    managedSkills,
    skillGroups,
    projects,
    viewedSkillGroup?.id,
    setViewedSkillGroupId,
    openSkillDetailById,
    navigate,
    shortcuts.settings,
    t,
  ]);
  const recentItems = () => {
    const lookup = new Map(
      groups.flatMap(({ items }) => items.map((item) => [item.id, item])),
    );
    const term = query.trim().toLowerCase();
    return history.flatMap((id): PaletteItem[] => {
      const existing = lookup.get(id);
      if (existing) return [existing];
      const path = id.startsWith("file:") ? paletteFilePath(id.slice(5)) : null;
      return path && path.toLowerCase().includes(term)
        ? [fileItem(id, path)]
        : [];
    });
  };

  function fileItem(id: string, path: string): PaletteItem {
    return {
      id,
      kind: "file",
      label: t("commandPalette.openFile"),
      sublabel: path,
      icon: <FileText className="h-3.5 w-3.5" />,
      run: () => void file.openFile(path),
    };
  }

  const visibleGroups: PaletteGroup[] = historyActive
    ? [
        {
          kind: "history",
          label: t("commandPalette.history"),
          items: recentItems(),
        },
      ]
    : file.path
      ? [
          {
            kind: "file",
            label: t("commandPalette.files"),
            items: [fileItem("file:path", file.path)],
          },
          ...groups,
        ]
      : groups;
  const items = visibleGroups.flatMap((group) => group.items);

  const runItem = (item: PaletteItem) => {
    if (file.busy) return;
    item.run();
    if (item.kind !== "file") {
      remember(item.id);
      close();
    }
  };

  useEffect(() => {
    if (activeIndex >= items.length) setActiveIndex(0);
  }, [items.length, activeIndex]);

  // Scroll active item into view
  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLDivElement>(
      `[data-palette-index="${activeIndex}"]`,
    );
    el?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, open, query, view]);

  if (!open) return null;

  const selectView = (next: PaletteView) => {
    if (view === next) return;
    setView(next);
    setQuery("");
    setActiveIndex(0);
  };
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Tab") {
      e.preventDefault();
      if (e.target === inputRef.current)
        tabsRef.current
          ?.querySelector<HTMLButtonElement>('[aria-selected="true"]')
          ?.focus();
      else inputRef.current?.focus();
    } else if (e.target !== inputRef.current) {
      return;
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, Math.max(items.length - 1, 0)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const item = items[activeIndex];
      if (item) runItem(item);
    }
  };

  // Build render order by group, with flat index for keyboard nav
  let flatIndex = 0;
  const rendered = visibleGroups
    .map((g) => {
      const groupItems = g.items;
      if (groupItems.length === 0) return null;
      return (
        <div key={g.kind}>
          {g.kind !== "history" && (
            <div className="px-4 pt-3 pb-1 font-mono text-xs uppercase tracking-[0.12em] text-faint">
              {g.label} · {groupItems.length}
            </div>
          )}
          {groupItems.map((item) => {
            const idx = flatIndex++;
            const active = idx === activeIndex;
            return (
              <div
                key={item.id}
                id={`command-option-${idx}`}
                data-palette-index={idx}
                role="option"
                aria-selected={active}
                onMouseEnter={() => setActiveIndex(idx)}
                aria-disabled={file.busy}
                onContextMenu={(event) => {
                  if (item.kind === "project" && item.sublabel)
                    void showProjectPathMenu(event, item.sublabel, t);
                }}
                onClick={() => runItem(item)}
                className={cn(
                  "flex cursor-pointer items-center gap-3 px-4 py-2 text-sm",
                  active ? "bg-surface-hover" : "hover:bg-surface-hover/60",
                )}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border-subtle bg-surface text-muted">
                  {item.icon}
                </span>
                <div className="min-w-0 flex-1">
                  <div
                    className={cn(
                      "truncate",
                      item.kind === "skill" ? "font-mono" : "",
                      active ? "text-primary" : "text-secondary",
                    )}
                  >
                    {item.label}
                  </div>
                  {item.sublabel && (
                    <div
                      className="truncate text-xs text-muted"
                      title={item.sublabel}
                    >
                      {item.sublabel}
                    </div>
                  )}
                </div>
                {item.shortcut && (
                  <span className="rounded border border-border-subtle bg-surface-hover px-1.5 py-0.5 font-mono text-xs text-faint">
                    {item.shortcut}
                  </span>
                )}
                {active && (
                  <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted" />
                )}
              </div>
            );
          })}
        </div>
      );
    })
    .filter(Boolean);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-start justify-center bg-black/30 px-3 pt-[calc(8vh/var(--app-scale))] backdrop-blur-[2px] sm:px-6"
      onClick={close}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("titleBar.searchCommands")}
        className="flex max-h-[calc(87vh/var(--app-scale))] w-full max-w-[880px] flex-col overflow-hidden rounded-xl border border-border-subtle bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex shrink-0 items-center gap-3 border-b border-border-subtle px-4 py-3">
          <Search className="h-4 w-4 text-muted" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActiveIndex(0);
            }}
            role="combobox"
            aria-label={t("titleBar.searchCommands")}
            aria-expanded="true"
            aria-controls="command-palette-results"
            aria-activedescendant={
              items[activeIndex] ? `command-option-${activeIndex}` : undefined
            }
            placeholder={t(
              historyActive
                ? "commandPalette.historyPlaceholder"
                : "commandPalette.placeholder",
            )}
            className="min-w-0 flex-1 bg-transparent text-base text-primary outline-none placeholder:text-faint"
          />
          <span className="rounded border border-border-subtle bg-surface-hover px-1.5 py-0.5 font-mono text-xs text-faint">
            ESC
          </span>
        </div>

        <CommandPaletteTabs
          active={view}
          tabsRef={tabsRef}
          onSelect={selectView}
        />
        <div
          id="command-palette-panel"
          role="tabpanel"
          aria-labelledby={`command-palette-tab-${view}`}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div
            id="command-palette-results"
            ref={listRef}
            className="min-h-0 flex-1 overflow-y-auto pb-2"
            role="listbox"
          >
            {items.length === 0 ? (
              <div className="px-4 py-10 text-center text-sm text-muted">
                {t(
                  historyActive && !query.trim()
                    ? "commandPalette.historyEmpty"
                    : "commandPalette.empty",
                )}
              </div>
            ) : (
              rendered
            )}
          </div>
        </div>

        {file.busy && (
          <p role="status" className="px-4 py-2 text-sm text-muted">
            {t("common.loading")}
          </p>
        )}
        {file.error && (
          <p role="alert" className="break-words px-4 py-2 text-sm text-danger">
            {t("commandPalette.openFileFailed", { error: file.error })}
          </p>
        )}

        <CommandPaletteHints
          shortcut={workbenchShortcutLabel(shortcuts.commands)}
        />
      </div>
    </div>
  );
}
