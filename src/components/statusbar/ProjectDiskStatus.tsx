import { HardDrive, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { cachedProjectWorktrees } from "../../hooks/useProjectWorktrees";
import { useWorkspaceFiles } from "../../hooks/useWorkspaceFiles";
import { diskCapacity } from "../../lib/systemLoad";
import { getProjectDiskUsage } from "../../lib/worktreeApi";

// Keep one result per visited project for this window. Only a click invalidates it.
const scans = new Map<string, Promise<number>>();

function capacityOrPlaceholder(bytes: number | undefined, busy: boolean) {
  if (bytes === undefined) return busy ? "…" : "—";
  if (bytes >= 1024 ** 3) return diskCapacity(bytes);
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  return `${Math.ceil(bytes / 1024)} KiB`;
}

export function ProjectDiskStatus() {
  const { checkout } = useWorkspaceFiles();
  if (!checkout) return null;
  // Decide from the path alone: probing a mounted volume may prompt for access.
  const manual = checkout.worktreePath.startsWith("/Volumes/");
  return (
    <ProjectSize
      key={JSON.stringify([checkout.projectId, manual])}
      projectId={checkout.projectId}
      manual={manual}
    />
  );
}

function ProjectSize({
  projectId,
  manual,
}: {
  projectId: string;
  manual: boolean;
}) {
  const { t } = useTranslation();
  const [bytes, setBytes] = useState<number>();
  const [state, setState] = useState<"idle" | "busy" | "ready" | "failed">(
    () => (manual && !scans.has(projectId) ? "idle" : "busy"),
  );
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (manual && !revision && !scans.has(projectId)) return;
    let active = true;
    const timer = window.setTimeout(
      () => {
        const cached = scans.get(projectId);
        // The workspace may have discovered linked checkouts during the delay.
        if (
          !cached &&
          !revision &&
          cachedProjectWorktrees(projectId).some((tree) =>
            tree.path.startsWith("/Volumes/"),
          )
        ) {
          setState("idle");
          return;
        }
        const scan = cached ?? getProjectDiskUsage(projectId);
        scans.set(projectId, scan);
        void scan.then(
          (value) => {
            if (!active) return;
            setBytes(value);
            setState("ready");
          },
          () => {
            if (active) setState("failed");
          },
        );
      },
      revision || scans.has(projectId) ? 0 : 1200,
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [projectId, manual, revision]);

  const busy = state === "busy";
  const label =
    state === "ready" && /Windows/.test(navigator.userAgent)
      ? t("systemLoad.projectDisk.logical")
      : t(`systemLoad.projectDisk.${state}`);
  const value =
    state === "idle"
      ? t("systemLoad.projectDisk.measure")
      : capacityOrPlaceholder(bytes, busy);
  return (
    <button
      type="button"
      className="flex h-full items-center gap-1 whitespace-nowrap tabular-nums hover:text-primary"
      title={label}
      aria-label={`${value} · ${label}`}
      disabled={busy}
      onClick={() => {
        scans.delete(projectId);
        setState("busy");
        setRevision((value) => value + 1);
      }}
    >
      {busy ? (
        <LoaderCircle aria-hidden className="size-3 motion-safe:animate-spin" />
      ) : (
        <HardDrive aria-hidden className="size-3" />
      )}
      {value}
      {state === "failed" && <span className="text-warning">!</span>}
    </button>
  );
}
