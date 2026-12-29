import { HardDrive, LoaderCircle, RefreshCw, X } from "lucide-react";
import { useCallback, useEffect, useState, useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { cachedProjectWorktrees } from "../../hooks/useProjectWorktrees";
import { useWorkspaceFiles } from "../../hooks/useWorkspaceFiles";
import { diskCapacity } from "../../lib/systemLoad";
import { createPortal } from "react-dom";
import {
  getProjectDiskUsage,
  type ProjectDiskUsage,
} from "../../lib/worktreeApi";

// Share pending work when switching back before a scan completes.
const pending = new Map<string, Promise<ProjectDiskUsage>>();

function capacityOrPlaceholder(bytes: number | undefined, busy: boolean) {
  if (bytes === undefined) return busy ? "…" : "—";
  if (bytes >= 1024 ** 3) return diskCapacity(bytes);
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  return `${Math.ceil(bytes / 1024)} KiB`;
}

export function ProjectDiskStatus() {
  const { checkout } = useWorkspaceFiles();
  const [visit, setVisit] = useState({
    projectId: checkout?.projectId,
    switched: false,
  });
  if (!checkout) return null;
  const { projectId, worktreePath } = checkout;
  if (visit.projectId !== projectId) {
    setVisit({ projectId, switched: visit.projectId !== undefined });
    return null;
  }
  return (
    <ProjectSize
      key={projectId}
      projectId={projectId}
      switched={visit.switched}
      worktreePath={worktreePath}
    />
  );
}

function useProjectSize({
  projectId,
  switched,
  worktreePath,
}: {
  projectId: string;
  switched: boolean;
  worktreePath: string;
}) {
  // Startup may restore a mounted volume without an explicit project switch.
  const [manual] = useState(
    () => !switched && worktreePath.startsWith("/Volumes/"),
  );

  const [usage, setUsage] = useState<ProjectDiskUsage>();
  const [state, setState] = useState<"idle" | "busy" | "ready" | "failed">(
    () => (manual ? "idle" : "busy"),
  );
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (manual && !revision) return;
    let active = true;
    const timer = window.setTimeout(
      () => {
        let scan = pending.get(projectId);
        // The workspace may have discovered linked checkouts during the delay.
        if (
          !scan &&
          !switched &&
          !revision &&
          cachedProjectWorktrees(projectId).some((tree) =>
            tree.path.startsWith("/Volumes/"),
          )
        ) {
          setState("idle");
          return;
        }
        if (!scan) {
          scan = getProjectDiskUsage(projectId).finally(() => {
            pending.delete(projectId);
          });
          pending.set(projectId, scan);
        }
        void scan.then(
          (value) => {
            if (!active) return;
            setUsage(value);
            setState("ready");
          },
          () => {
            if (active) setState("failed");
          },
        );
      },
      revision ? 0 : 1200,
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [projectId, manual, switched, revision]);

  const refresh = () => {
    setState("busy");
    setRevision((value) => value + 1);
  };
  return { usage, state, refresh };
}

function ProjectSize(props: Parameters<typeof useProjectSize>[0]) {
  const { t } = useTranslation();
  const scan = useProjectSize(props);
  const { usage, state, refresh } = scan;
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);

  const id = useId();
  const busy = state === "busy";
  const label =
    state === "ready" && /Windows/.test(navigator.userAgent)
      ? t("systemLoad.projectDisk.logical")
      : t(`systemLoad.projectDisk.${state}`);
  const value =
    state === "idle"
      ? t("systemLoad.projectDisk.measure")
      : capacityOrPlaceholder(usage?.total, busy);
  const dismiss = useCallback(() => setOpen(false), []);
  const close = () => {
    setOpen(false);
    trigger.current?.focus();
  };
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="flex h-full items-center gap-1 whitespace-nowrap tabular-nums hover:text-primary"
        title={label}
        aria-label={`${value} · ${label}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? id : undefined}
        onClick={() => {
          if (!open && (state === "idle" || state === "failed")) refresh();
          setOpen(!open);
        }}
      >
        {busy ? (
          <LoaderCircle
            aria-hidden
            className="size-3 motion-safe:animate-spin"
          />
        ) : (
          <HardDrive aria-hidden className="size-3" />
        )}
        {value}
        {state === "failed" && <span className="text-warning">!</span>}
      </button>
      {open && (
        <DiskPanel
          id={id}
          trigger={trigger}
          dismiss={dismiss}
          close={close}
          value={value}
          label={label}
          scan={scan}
        />
      )}
    </>
  );
}

function useDiskPanelFocus(
  trigger: React.RefObject<HTMLButtonElement | null>,
  dismiss: () => void,
) {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    panel.current?.focus();
    const outside = (event: Event) => {
      if (
        event.target instanceof Node &&
        !panel.current?.contains(event.target) &&
        !trigger.current?.contains(event.target)
      )
        dismiss();
    };
    document.addEventListener("mousedown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("mousedown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [trigger, dismiss]);
  return panel;
}

function DiskPanel({
  id,
  trigger,
  dismiss,
  close,
  value,
  label,
  scan,
}: {
  id: string;
  trigger: React.RefObject<HTMLButtonElement | null>;
  dismiss: () => void;
  close: () => void;
  value: string | null;
  label: string;
  scan: ReturnType<typeof useProjectSize>;
}) {
  const { t } = useTranslation();
  const { state, usage, refresh } = scan;
  const busy = state === "busy";
  const panel = useDiskPanelFocus(trigger, dismiss);
  return createPortal(
    <div
      ref={panel}
      id={id}
      role="dialog"
      aria-labelledby={id + "-title"}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          close();
        }
      }}
      className="fixed right-2 z-[100] w-96 max-w-[calc(100vw/var(--app-scale)-1rem)] overflow-y-auto rounded-lg border border-border bg-surface p-4 text-xs text-primary shadow-2xl outline-none"
      style={{
        bottom: "calc(var(--app-statusbar-height) + 8px / var(--app-scale))",
        maxHeight:
          "calc((100vh - 24px) / var(--app-scale) - var(--app-statusbar-height))",
      }}
    >
      <header className="flex items-center gap-2">
        <h2 id={id + "-title"} className="mr-auto text-sm font-semibold">
          {t("systemLoad.projectDisk.title")}
        </h2>
        <span className="tabular-nums">{value}</span>
        <button
          type="button"
          className="app-button-ghost rounded p-1"
          disabled={busy}
          onClick={() => {
            panel.current?.focus();
            refresh();
          }}
          aria-label={t("systemLoad.projectDisk.refresh")}
        >
          <RefreshCw className="size-3.5" />
        </button>
        <button
          type="button"
          className="app-button-ghost rounded p-1"
          onClick={close}
          aria-label={t("common.close")}
        >
          <X className="size-3.5" />
        </button>
      </header>
      {state !== "ready" && (
        <p role="status" className="mt-2 text-secondary">
          {label}
        </p>
      )}
      {usage && <DiskRanking usage={usage} />}
    </div>,
    document.body,
  );
}

function DiskRanking({ usage }: { usage: ProjectDiskUsage }) {
  const { t } = useTranslation();
  return (
    <>
      <p className="mt-2 text-muted">
        {t(
          usage.largest.length
            ? "systemLoad.projectDisk.top"
            : "systemLoad.projectDisk.empty",
        )}
      </p>
      <ol className="space-y-3 tabular-nums">
        {usage.largest.map(({ path, bytes }) => {
          const percent = usage.total ? (bytes / usage.total) * 100 : 0;
          return (
            <li key={path} className="mt-3">
              <div className="flex items-center gap-2">
                <bdi className="min-w-0 flex-1 truncate" title={path}>
                  {path.split(/[\\/]/).slice(-2).join("/")}
                </bdi>
                <span className="text-secondary">
                  {capacityOrPlaceholder(bytes, false)}
                </span>
                <span className="w-14 text-right">
                  {percent < 0.1 ? "<0.1" : percent.toFixed(1)}%
                </span>
              </div>
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-bg-secondary">
                <div
                  className="h-full rounded-full bg-accent"
                  style={{ width: `${percent}%` }}
                />
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}
