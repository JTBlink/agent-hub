import { useEffect, useReducer, useRef, useState } from "react";
import {
  ArrowUp,
  File,
  Folder,
  FolderPlus,
  RefreshCw,
  Upload,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { getErrorMessage } from "../../../lib/error";
import {
  encodeFileBytes,
  fileLimit,
  remoteFile,
  type ResourceTarget,
} from "./resourcesApi";
import { RemoteFileEditor } from "./RemoteFileEditor";

const join = (parent: string, child: string) =>
  parent ? `${parent}/${child}` : child;

export function RemoteFilesPanel({
  target,
  folder,
  onOpenFolder,
}: {
  target: ResourceTarget;
  folder: string;
  onOpenFolder: (directory: string) => void;
}) {
  const { t } = useTranslation();
  const [directory, setDirectory] = useState("");
  const [revision, refresh] = useReducer((value: number) => value + 1, 0);
  const [data, setData] = useState<{
    directory: string;
    entries: { name: string; directory: boolean }[];
    truncated: boolean;
    root: string;
  }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<{
    path: string;
    content: string | null;
    revision: string;
  }>();
  const [folderName, setFolderName] = useState<string>();
  const upload = useRef<HTMLInputElement>(null);
  const {
    session,
    space,
    machine: { id, name, session: remoteSession },
  } = target;
  useEffect(() => {
    let stale = false;
    void remoteFile(
      { session, space, machine: { id, name, session: remoteSession } },
      { action: "list", path: directory },
    ).then(
      (next) => {
        if (!stale) {
          setData({ directory, ...next });
          setError("");
        }
      },
      (reason) => {
        if (!stale) {
          setData(undefined);
          setError(getErrorMessage(reason, String(reason)));
        }
      },
    );
    return () => {
      stale = true;
    };
  }, [session, space, id, name, remoteSession, directory, revision]);

  async function run(operation: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await operation();
    } catch (reason) {
      setError(getErrorMessage(reason, t("common.error")));
    } finally {
      setBusy(false);
    }
  }

  const current = data?.directory === directory ? data : undefined;
  const root = data?.root ?? folder;
  return (
    <>
      <div className="flex min-h-8 shrink-0 items-center gap-1 border-b border-border-subtle px-1.5">
        <button
          type="button"
          className="app-button-ghost p-1"
          aria-label={t("herdr.remote.parentFolder")}
          disabled={!directory || busy}
          onClick={() =>
            setDirectory(directory.split("/").slice(0, -1).join("/"))
          }
        >
          <ArrowUp size={14} />
        </button>
        <span
          className="min-w-0 flex-1 truncate px-1 text-xs text-muted"
          title={join(root, directory)}
        >
          {directory || root || "/"}
        </span>
        <button
          type="button"
          className="app-button-ghost p-1"
          aria-label={t("herdr.remote.newFolder")}
          title={t("herdr.remote.newFolder")}
          disabled={busy}
          onClick={() => setFolderName("")}
        >
          <FolderPlus size={14} />
        </button>
        <button
          type="button"
          className="app-button-ghost p-1"
          aria-label={t("herdr.remote.uploadFile")}
          title={t("herdr.remote.uploadFile")}
          disabled={busy}
          onClick={() => upload.current?.click()}
        >
          <Upload size={14} />
        </button>
        <button
          type="button"
          className="app-button-ghost p-1"
          aria-label={t("common.retry")}
          onClick={refresh}
        >
          <RefreshCw size={14} />
        </button>
        <input
          hidden
          type="file"
          ref={upload}
          onChange={(event) => {
            const chosen = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (!chosen) return;
            void run(async () => {
              if (chosen.size > fileLimit)
                throw new Error(t("herdr.remote.fileTooLarge"));
              await remoteFile(target, {
                action: "upload",
                path: join(directory, chosen.name),
                data: encodeFileBytes(await chosen.arrayBuffer()),
              });
              refresh();
            });
          }}
        />
      </div>
      {folderName !== undefined && (
        <form
          className="flex items-center gap-1 p-2 text-xs"
          onSubmit={(event) => {
            event.preventDefault();
            if (!folderName.trim() || /[\\/]/.test(folderName)) return;
            void run(async () => {
              await remoteFile(target, {
                action: "mkdir",
                path: join(directory, folderName.trim()),
              });
              setFolderName(undefined);
              refresh();
            });
          }}
        >
          <input
            autoFocus
            className="app-input min-w-0 flex-1"
            value={folderName}
            aria-label={t("herdr.remote.newFolder")}
            onChange={(event) => setFolderName(event.target.value)}
          />
          <button
            type="submit"
            className="app-button-primary px-2 py-1"
            disabled={busy || !folderName.trim() || /[\\/]/.test(folderName)}
          >
            {t("common.create")}
          </button>
          <button
            type="button"
            className="app-button-ghost px-1 py-1"
            onClick={() => setFolderName(undefined)}
          >
            {t("common.cancel")}
          </button>
        </form>
      )}
      {directory && root && (
        <button
          type="button"
          className="app-button-ghost self-start px-2 py-1 text-xs"
          onClick={() =>
            onOpenFolder(join(root.replace(/[\\/]+$/, ""), directory))
          }
        >
          {t("herdr.remote.openFolderWorkspace")}
        </button>
      )}
      {error && (
        <p role="alert" className="break-words p-2 text-xs text-danger">
          {error}
        </p>
      )}
      {!current && !error && (
        <p role="status" className="p-2 text-xs text-muted">
          {t("common.loading")}
        </p>
      )}
      {current?.truncated && (
        <p className="px-2 py-1 text-xs text-muted">
          {t("herdr.remote.listLimit")}
        </p>
      )}
      {current && !current.entries.length && (
        <p className="p-2 text-xs text-muted">
          {t("herdr.remote.emptyFolder")}
        </p>
      )}
      <ul className="min-h-0 flex-1 overflow-y-auto p-1">
        {current?.entries.map((entry) => (
          <li key={entry.name}>
            <button
              type="button"
              className="app-button-ghost flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs"
              disabled={busy}
              title={entry.name}
              onClick={() => {
                const path = join(directory, entry.name);
                if (entry.directory) setDirectory(path);
                else
                  void run(async () =>
                    setFile({
                      path,
                      ...(await remoteFile(target, { action: "read", path })),
                    }),
                  );
              }}
            >
              {entry.directory ? (
                <Folder size={14} className="shrink-0 text-muted" />
              ) : (
                <File size={14} className="shrink-0 text-muted" />
              )}
              <span className="truncate">{entry.name}</span>
            </button>
          </li>
        ))}
      </ul>
      {file && (
        <RemoteFileEditor
          target={target}
          path={file.path}
          content={file.content}
          version={file.revision}
          onClose={() => setFile(undefined)}
        />
      )}
    </>
  );
}
