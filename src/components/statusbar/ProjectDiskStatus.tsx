import { Folder, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { useWorkspaceFiles } from "../../hooks/useWorkspaceFiles";
import { diskCapacity } from "../../lib/systemLoad";
import { getProjectDiskUsage } from "../../lib/worktreeApi";

// Keep one result per visited project for this window. Only a click invalidates it.
const scans = new Map<string, Promise<number>>();

function capacity(bytes: number) {
  if (bytes >= 1024 ** 3) return diskCapacity(bytes);
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MiB`;
  return `${Math.ceil(bytes / 1024)} KiB`;
}

export function ProjectDiskStatus() {
  const { checkout } = useWorkspaceFiles();
  return checkout ? (
    <ProjectSize key={checkout.projectId} projectId={checkout.projectId} />
  ) : null;
}

function ProjectSize({ projectId }: { projectId: string }) {
  const { t } = useTranslation();
  const [bytes, setBytes] = useState<number>();
  const [state, setState] = useState<"busy" | "ready" | "failed">("busy");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(
      () => {
        const scan = scans.get(projectId) ?? getProjectDiskUsage(projectId);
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
  }, [projectId, revision]);

  const busy = state === "busy";
  const label =
    state === "ready" && /Windows/.test(navigator.userAgent)
      ? t("systemLoad.projectDisk.logical")
      : t(`systemLoad.projectDisk.${state}`);
  return (
    <button
      type="button"
      className="flex h-full items-center gap-1 whitespace-nowrap tabular-nums hover:text-primary"
      title={label}
      aria-label={bytes === undefined ? label : `${label} · ${capacity(bytes)}`}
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
        <Folder aria-hidden className="size-3" />
      )}
      {bytes === undefined ? (busy ? "…" : "—") : capacity(bytes)}
      {state === "failed" && <span className="text-warning">!</span>}
    </button>
  );
}
