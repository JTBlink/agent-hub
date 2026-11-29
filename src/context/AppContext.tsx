import { githubEnabled } from "@app/platforms";
/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  type ReactNode,
} from "react";
import { listen } from "@tauri-apps/api/event";
import type {
  AppUpdateInfo,
  ManagedSkill,
  Project,
  SkillGroup,
  ToolInfo,
} from "../lib/tauri";
import * as api from "../lib/tauri";
import i18n from "../i18n";
import { isAppError } from "../lib/error";
import type { TargetConflictDetail } from "../lib/error";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { withSkillGroupMembership } from "../lib/skillGroupMembership";
import { applyTextSize } from "../lib/textScale";
import { toast } from "sonner";
import { workspaceSkillsCache } from "../lib/workspaceSkillsCache";

interface AppState {
  skillGroups: SkillGroup[];
  /** Backend-tracked "last applied to default targets". Drives the "Applied to..." status, not the sidebar selection. */
  activeSkillGroup: SkillGroup | null;
  /** Frontend-only "currently being viewed/edited" skillGroup. Persisted to localStorage. UI selection. */
  viewedSkillGroup: SkillGroup | null;
  viewingUngrouped: boolean;
  tools: ToolInfo[];
  managedSkills: ManagedSkill[];
  projects: Project[];
  loading: boolean;
  appError: string | null;

  detailSkillId: string | null;
  /** Result of the last app-version check. Notification only: installing an
   *  update is always started by the user from Settings. */
  appUpdate: AppUpdateInfo | null;
  refreshAppUpdate: () => Promise<AppUpdateInfo>;
  refreshAppData: (fast?: boolean) => Promise<void>;
  refreshSkillGroups: () => Promise<void>;
  refreshTools: () => Promise<void>;
  refreshManagedSkills: () => Promise<void>;
  refreshSkillGroupMembership: (groupId: string) => Promise<void>;
  refreshProjects: (opened?: Project) => Promise<Project[]>;
  unregisterProject: (id: string) => Promise<void>;
  /** An empty ID selects the full library; group IDs select a group. */
  setViewedSkillGroupId: (id: string) => void;
  setViewingUngrouped: (v: boolean) => void;
  applySkillGroupToDefault: (id: string) => Promise<void>;
  clearAppError: () => void;

  openSkillDetailById: (skillId: string) => void;
  closeSkillDetail: () => void;
}

const VIEWED_SKILL_GROUP_LS_KEY = "agent-hub.viewedSkillGroupId";
const LEGACY_VIEWED_SKILL_GROUP_LS_KEY = "agent-hub.viewedScenarioId";

const AppContext = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const SKILL_UPDATE_TOAST_ID = "skill-update-available";
  const APP_UPDATE_TOAST_ID = "app-update-available";
  const [skillGroups, setSkillGroups] = useState<SkillGroup[]>([]);
  const [activeSkillGroup, setActiveSkillGroup] = useState<SkillGroup | null>(
    null,
  );
  const [viewedSkillGroupId, setViewedSkillGroupIdState] = useState<
    string | null
  >(() => {
    try {
      return (
        localStorage.getItem(VIEWED_SKILL_GROUP_LS_KEY) ??
        localStorage.getItem(LEGACY_VIEWED_SKILL_GROUP_LS_KEY)
      );
    } catch {
      return null;
    }
  });
  const [tools, setTools] = useState<ToolInfo[]>([]);
  const [managedSkills, setManagedSkills] = useState<ManagedSkill[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const removedProjectIds = useRef(new Set<string>());
  const [viewingUngrouped, setViewingUngroupedState] = useState(false);
  const [loading, setLoading] = useState(true);
  const [appError, setAppError] = useState<string | null>(null);

  const [detailSkillId, setDetailSkillId] = useState<string | null>(null);
  const [appUpdate, setAppUpdate] = useState<AppUpdateInfo | null>(null);
  const startupDataStartedRef = useRef(false);
  const startupSkillCheckStartedRef = useRef(false);
  const appUpdateCheckedRef = useRef(false);
  const lastUpdateNotificationRef = useRef<string | null>(null);
  const lastActiveSkillGroupIdRef = useRef<string | null>(null);
  const [conflictState, setConflictState] = useState<{
    groupId: string;
    conflicts: TargetConflictDetail[];
  } | null>(null);

  const setTranslatedError = useCallback((key: string) => {
    setAppError(i18n.t("common.loadFailed", { item: i18n.t(key) }));
  }, []);

  const refreshSkillGroups = useCallback(async () => {
    try {
      const [s, active] = await Promise.all([
        api.getSkillGroups(),
        api.getActiveSkillGroup(),
      ]);
      setSkillGroups(s);
      setActiveSkillGroup(active);
      const previousActiveId = lastActiveSkillGroupIdRef.current;
      const nextActiveId = active?.id ?? null;
      if (previousActiveId !== nextActiveId) {
        lastActiveSkillGroupIdRef.current = nextActiveId;
        // Carry the sidebar along only when the user was viewing the old
        // active skillGroup — that way an external switch (e.g. CLI) follows,
        // but a user who's browsing some other skillGroup isn't yanked away.
        // Skip the initial load (previousActiveId === null) entirely so a
        // persisted viewedSkillGroup from localStorage isn't clobbered.
        if (nextActiveId && previousActiveId !== null) {
          setViewedSkillGroupIdState((current) => {
            if (current !== previousActiveId) return current;
            try {
              localStorage.setItem(VIEWED_SKILL_GROUP_LS_KEY, nextActiveId);
            } catch {
              // localStorage may be unavailable; selection is still tracked in memory.
            }
            return nextActiveId;
          });
        }
      }
      setAppError(null);
    } catch (e) {
      console.error("Failed to load skillGroups:", e);
      setTranslatedError("common.skillGroups");
    }
  }, [setTranslatedError]);

  const refreshTools = useCallback(async () => {
    try {
      const t = await api.getToolStatus();
      setTools(t);
      setAppError(null);
    } catch (e) {
      console.error("Failed to load tools:", e);
      setTranslatedError("common.agents");
    }
  }, [setTranslatedError]);

  const unregisterProject = useCallback(async (id: string) => {
    await api.removeProject(id);
    removedProjectIds.current.add(id);
    setProjects((current) => current.filter((project) => project.id !== id));
  }, []);

  const refreshProjects = useCallback(
    async (opened?: Project, metadataOnly = false): Promise<Project[]> => {
      if (opened) {
        if (removedProjectIds.current.has(opened.id)) return [];
        setProjects((current) =>
          current.some((project) => project.id === opened.id)
            ? current.map((project) =>
                project.id === opened.id
                  ? { ...project, visited_at: opened.visited_at }
                  : project,
              )
            : [...current, opened],
        );
        return [opened];
      }
      try {
        const p = metadataOnly
          ? await api.getProjectMetadata()
          : await api.getProjects();
        const registered = p.filter(
          (project) => !removedProjectIds.current.has(project.id),
        );
        setProjects(registered);
        return registered;
      } catch (e) {
        console.error("Failed to load projects:", e);
        return [];
      }
    },
    [],
  );

  const projectsRef = useRef(projects);
  useEffect(() => {
    projectsRef.current = projects;
  }, [projects]);
  useEffect(() => {
    const unlisten = listen<Array<[string, number | null]>>(
      "project-visits-changed",
      ({ payload }) => {
        const visits = new Map(payload);
        if (
          payload.some(
            ([id]) =>
              !removedProjectIds.current.has(id) &&
              !projectsRef.current.some((project) => project.id === id),
          )
        ) {
          void api
            .getProjectMetadata()
            .then((metadata) => {
              setProjects((current) =>
                metadata
                  .filter(
                    (project) => !removedProjectIds.current.has(project.id),
                  )
                  .map((project) => {
                    const existing = current.find(
                      (item) => item.id === project.id,
                    );
                    return existing
                      ? { ...existing, visited_at: project.visited_at }
                      : project;
                  }),
              );
            })
            .catch(console.error);
          return;
        }
        setProjects((current) =>
          current.map((project) =>
            visits.has(project.id)
              ? { ...project, visited_at: visits.get(project.id) ?? null }
              : project,
          ),
        );
      },
    );
    return () => {
      void unlisten.then((dispose) => dispose()).catch(console.error);
    };
  }, [refreshProjects]);

  const loadManagedSkills = useCallback(async () => {
    try {
      const skills = await api.getManagedSkills();
      setManagedSkills(skills);
      void workspaceSkillsCache.refreshLoaded();
      setAppError(null);
    } catch (e) {
      console.error("Failed to load managed skills:", e);
      setTranslatedError("common.skills");
    }
  }, [setTranslatedError]);

  const refreshManagedSkills = useCallback(async () => {
    await loadManagedSkills();
    // Standalone skill refreshes also update project sync health badges.
    // Full app refreshes already load projects alongside the other resources.
    await refreshProjects();
  }, [loadManagedSkills, refreshProjects]);

  const membershipRequests = useRef(new Map<string, number>());
  const refreshSkillGroupMembership = useCallback(async (groupId: string) => {
    const request = (membershipRequests.current.get(groupId) ?? 0) + 1;
    membershipRequests.current.set(groupId, request);
    const ids = await api.getSkillGroupSkillOrder(groupId);
    if (membershipRequests.current.get(groupId) !== request) return;
    setManagedSkills((current) =>
      withSkillGroupMembership(current, groupId, ids),
    );
    setSkillGroups((current) =>
      current.map((group) =>
        group.id === groupId ? { ...group, skill_count: ids.length } : group,
      ),
    );
    setActiveSkillGroup((current) =>
      current?.id === groupId
        ? { ...current, skill_count: ids.length }
        : current,
    );
  }, []);

  const refreshAppData = useCallback(
    async (fast = false) => {
      setLoading(true);
      const [, , , initialProjects] = await Promise.all([
        refreshSkillGroups(),
        refreshTools(),
        loadManagedSkills(),
        refreshProjects(undefined, fast),
      ]);
      setLoading(false);
      if (fast) {
        // Empty metadata is a valid state, but it cannot distinguish a new
        // library from a test or older backend that lacks the lightweight API.
        // Confirm it with the full query before exposing the empty workspace.
        if (initialProjects.length === 0) await refreshProjects();
        else void refreshProjects();
      }
    },
    [loadManagedSkills, refreshProjects, refreshSkillGroups, refreshTools],
  );

  const setViewedSkillGroupId = useCallback((id: string) => {
    setViewedSkillGroupIdState(id);
    setViewingUngroupedState(false);
    try {
      localStorage.setItem(VIEWED_SKILL_GROUP_LS_KEY, id);
    } catch {
      // localStorage may be unavailable; selection is still tracked in memory.
    }
  }, []);

  const setViewingUngrouped = useCallback((v: boolean) => {
    setViewingUngroupedState(v);
    if (v) setViewedSkillGroupIdState(null);
  }, []);

  const handleApplySkillGroupToDefault = useCallback(
    async (id: string) => {
      try {
        await api.applySkillGroupToDefault(id);
      } catch (err) {
        if (
          isAppError(err) &&
          err.kind === "target_conflict" &&
          err.details?.conflicts?.length
        ) {
          setConflictState({ groupId: id, conflicts: err.details.conflicts });
          return;
        }
        throw err;
      }
      await Promise.all([refreshSkillGroups(), refreshManagedSkills()]);
    },
    [refreshManagedSkills, refreshSkillGroups],
  );

  // An explicitly selected full library must survive refresh and startup.
  // Otherwise resolve persisted id > activeSkillGroup > first skillGroup.
  // Persist whichever resolves so the next launch matches what the user saw.
  const viewedSkillGroup = (() => {
    if (viewingUngrouped || viewedSkillGroupId === "") return null;
    if (viewedSkillGroupId) {
      const found = skillGroups.find((s) => s.id === viewedSkillGroupId);
      if (found) return found;
    }
    return activeSkillGroup ?? skillGroups[0] ?? null;
  })();

  useEffect(() => {
    if (!viewedSkillGroup) return;
    if (viewedSkillGroup.id !== viewedSkillGroupId) {
      // Persist the resolved fallback so subsequent reads are stable.
      setViewedSkillGroupIdState(viewedSkillGroup.id);
      try {
        localStorage.setItem(VIEWED_SKILL_GROUP_LS_KEY, viewedSkillGroup.id);
      } catch {
        // ignore
      }
    }
  }, [viewedSkillGroup, viewedSkillGroupId]);

  useEffect(() => {
    // Strict Mode replays effects; keep the initial filesystem scan single.
    if (startupDataStartedRef.current) return;
    startupDataStartedRef.current = true;
    async function init() {
      // Both events log performance.now() (ms since timeOrigin) so the
      // reader can compute duration as done - start. Keeping the unit
      // identical to the other frontend startup marks avoids ambiguity in
      // the log file (see codex review note on #153).
      api
        .logStartupEvent("refresh_app_data_start", performance.now())
        .catch(() => {});
      await refreshAppData(true);
      api
        .logStartupEvent("refresh_app_data_done", performance.now())
        .catch(() => {});
      // Apply saved text size on startup
      const savedSize = await api.getSettings("text_size").catch(() => null);
      if (savedSize) {
        applyTextSize(savedSize);
      }
    }
    init();
  }, [refreshAppData]);

  useEffect(() => {
    const unlistenPromise = listen("tray-open-updates", () => {
      setDetailSkillId(null);
      if (!window.location.pathname.endsWith("/my-skills")) {
        window.history.pushState(null, "", "/my-skills");
        window.dispatchEvent(new PopStateEvent("popstate"));
      }
    });

    return () => {
      unlistenPromise
        .then((unlisten) => unlisten())
        .catch((error) => {
          console.error("Failed to unlisten tray-open-updates:", error);
        });
    };
  }, []);

  useEffect(() => {
    let refreshTimer: ReturnType<typeof setTimeout> | null = null;

    const unlistenPromise = listen("app-files-changed", () => {
      if (refreshTimer) {
        clearTimeout(refreshTimer);
      }
      refreshTimer = setTimeout(() => {
        refreshAppData().catch((error) => {
          console.error("Failed to refresh after filesystem change:", error);
        });
      }, 500);
    });

    return () => {
      if (refreshTimer) {
        clearTimeout(refreshTimer);
      }
      unlistenPromise
        .then((unlisten) => unlisten())
        .catch((error) => {
          console.error("Failed to unlisten app-files-changed:", error);
        });
    };
  }, [refreshAppData]);

  const notifyUpdatableSkills = useCallback((skills: ManagedSkill[]) => {
    const updatable = skills
      .filter((s) => s.update_status === "update_available")
      .sort((a, b) => a.id.localeCompare(b.id));

    if (updatable.length === 0) {
      lastUpdateNotificationRef.current = null;
      toast.dismiss(SKILL_UPDATE_TOAST_ID);
      return;
    }

    const notificationSignature = updatable.map((skill) => skill.id).join("|");
    if (lastUpdateNotificationRef.current === notificationSignature) {
      return;
    }

    lastUpdateNotificationRef.current = notificationSignature;
    toast.info(
      i18n.t("mySkills.updateNotification", { count: updatable.length }),
      {
        id: SKILL_UPDATE_TOAST_ID,
        duration: 8000,
        action: {
          label: i18n.t("mySkills.viewUpdates"),
          onClick: () => {
            setDetailSkillId(null);
            if (!window.location.pathname.endsWith("/my-skills")) {
              window.history.pushState(null, "", "/my-skills");
              window.dispatchEvent(new PopStateEvent("popstate"));
            }
          },
        },
      },
    );
  }, []);

  const refreshAppUpdate = useCallback(async () => {
    const info = await api.checkAppUpdate();
    setAppUpdate(info);
    return info;
  }, []);

  // Check this application's public stable release feed without blocking startup.
  useEffect(() => {
    if (!githubEnabled || loading || appUpdateCheckedRef.current) return;
    const timer = setTimeout(() => {
      appUpdateCheckedRef.current = true;
      refreshAppUpdate()
        .then((info) => {
          if (!info.has_update) return;
          toast.info(
            i18n.t("settings.updateAvailable", {
              version: info.latest_version,
            }),
            {
              id: APP_UPDATE_TOAST_ID,
              duration: 8000,
              action: {
                label: i18n.t("settings.viewUpdate"),
                onClick: () => {
                  window.history.pushState(null, "", "/settings#about");
                  window.dispatchEvent(new PopStateEvent("popstate"));
                },
              },
            },
          );
        })
        .catch((err) => {
          console.error("Startup app update check failed:", err);
        });
    }, 3000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  // Check skill updates on startup (non-blocking, silent). When the user has
  // opted in via the Settings toggle, also apply any available updates.
  useEffect(() => {
    if (loading || managedSkills.length === 0) return;
    const hasGitSkills = managedSkills.some(
      (s) => s.source_type === "git" || s.source_type === "skillssh",
    );
    if (!hasGitSkills || startupSkillCheckStartedRef.current) return;

    // Delay to avoid slowing down initial render
    const timer = setTimeout(() => {
      // App-data refreshes also toggle loading. Only start this round once;
      // subsequent checks belong to the backend scheduler or manual actions.
      startupSkillCheckStartedRef.current = true;
      (async () => {
        try {
          await api.checkAllSkillUpdates(false);
          let skills = await api.getManagedSkills();

          const autoUpdate = await api
            .getSettings("auto_update_apply")
            .catch(() => null);
          if (autoUpdate === "on") {
            const ids = skills
              .filter(
                (s) =>
                  s.update_status === "update_available" &&
                  (s.source_type === "git" || s.source_type === "skillssh"),
              )
              .map((s) => s.id);
            if (ids.length > 0) {
              const result = await api.batchUpdateSkills(ids);
              skills = await api.getManagedSkills();
              if (result.refreshed > 0) {
                toast.success(
                  i18n.t("mySkills.autoUpdated", { count: result.refreshed }),
                );
              }
              // Automatic skips remain visible as available updates below.
              // Reserve removal warnings for an explicit user update action.
              if (result.failed.length > 0) {
                console.warn("Auto-update failures:", result.failed);
                toast.error(
                  i18n.t("mySkills.autoUpdateFailed", {
                    count: result.failed.length,
                  }),
                );
              }
            }
          }

          setManagedSkills(skills);
          notifyUpdatableSkills(skills);
          api
            .setSettings("auto_update_last_run_at", new Date().toISOString())
            .catch(() => {});
        } catch (err) {
          // Startup round is non-blocking and does not toast on failure, but
          // log so a broken check/update is still diagnosable.
          console.error("Startup skill update round failed:", err);
        }
      })();
    }, 3000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading]);

  // Refresh after a background auto-update round (Rust scheduler) or the
  // tray "check for updates" action finishes.
  useEffect(() => {
    const unlistenPromise = listen("skills-auto-updated", async () => {
      try {
        const skills = await api.getManagedSkills();
        setManagedSkills(skills);
        notifyUpdatableSkills(skills);
      } catch (error) {
        console.error("Failed to refresh after skills-auto-updated:", error);
      }
    });
    return () => {
      unlistenPromise
        .then((unlisten) => unlisten())
        .catch((error) => {
          console.error("Failed to unlisten skills-auto-updated:", error);
        });
    };
  }, [notifyUpdatableSkills]);

  return (
    <AppContext.Provider
      value={{
        skillGroups,
        activeSkillGroup,
        viewedSkillGroup,
        tools,
        managedSkills,
        projects,
        loading,
        appError,
        detailSkillId,
        appUpdate,
        refreshAppUpdate,
        refreshAppData,
        refreshSkillGroups,
        refreshTools,
        refreshManagedSkills,
        refreshSkillGroupMembership,
        refreshProjects,
        unregisterProject,
        setViewedSkillGroupId,
        viewingUngrouped,
        setViewingUngrouped,
        applySkillGroupToDefault: handleApplySkillGroupToDefault,
        clearAppError: () => setAppError(null),
        openSkillDetailById: (skillId: string) => setDetailSkillId(skillId),
        closeSkillDetail: () => setDetailSkillId(null),
      }}
    >
      <ConfirmDialog
        open={!!conflictState}
        title={i18n.t("targetConflict.title")}
        message={i18n.t("targetConflict.message")}
        confirmLabel={i18n.t("targetConflict.confirmAction")}
        tone="warning"
        onClose={() => setConflictState(null)}
        onConfirm={async () => {
          if (!conflictState) return;
          await api.applySkillGroupToDefault(conflictState.groupId, true);
          await Promise.all([refreshSkillGroups(), refreshManagedSkills()]);
          setConflictState(null);
        }}
      >
        {conflictState && (
          <div className="flex flex-wrap gap-2">
            {conflictState.conflicts.map((c) => (
              <span
                key={c.path}
                className="inline-flex items-center gap-1.5 rounded-full border border-border-subtle bg-bg-secondary px-2.5 py-1 text-sm text-secondary"
              >
                {c.path}
                {c.is_skill && (
                  <span className="rounded-full bg-accent-dark/20 px-1.5 py-0.5 text-xs font-medium text-accent">
                    Skill
                  </span>
                )}
              </span>
            ))}
          </div>
        )}
      </ConfirmDialog>
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within AppProvider");
  return ctx;
}
