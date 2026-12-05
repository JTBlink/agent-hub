import { useState } from "react";
import { Download, Save } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AppDialog } from "../../../components/AppDialog";
import { CodeEditor } from "../../../components/file-reader/CodeEditor";
import { VscodeButton } from "../../../components/VscodeButton";
import { openPreviewInVscode } from "../../../lib/openInVscode";
import { getErrorMessage } from "../../../lib/error";
import { worktreeDirectoryName } from "../../../lib/worktreeApi";
import {
  downloadFileBytes,
  fileLimit,
  remoteFile,
  type ResourceTarget,
} from "./resourcesApi";

export function RemoteFileEditor({
  target,
  path,
  content,
  version,
  onClose,
}: {
  target: ResourceTarget;
  path: string;
  content: string | null;
  version: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [saved, setSaved] = useState(content);
  const [draft, setDraft] = useState(content ?? "");
  const [revision, setRevision] = useState(version);
  const [discard, setDiscard] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dirty = saved !== null && saved !== draft;
  const name = worktreeDirectoryName(path);
  async function mutate(operation: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await operation();
    } catch (cause) {
      setError(getErrorMessage(cause, t("common.error")));
    } finally {
      setBusy(false);
    }
  }
  const save = () =>
    mutate(async () => {
      const result = await remoteFile(target, {
        action: "save",
        path,
        revision,
        content: draft,
      });
      setRevision(result.revision);
      setSaved(draft);
    });
  const download = () =>
    mutate(async () => {
      const result = await remoteFile(target, { action: "download", path });
      downloadFileBytes(name, result.data);
    });
  return (
    <AppDialog
      title={name}
      className="max-w-4xl"
      busy={busy}
      onClose={() => (dirty ? setDiscard(true) : onClose())}
    >
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        <span title={path} className="min-w-0 flex-1 truncate text-muted">
          {path}
        </span>
        {saved !== null && (
          <VscodeButton
            iconOnly
            title={t("herdr.remote.previewFileInVscode")}
            onOpen={() => openPreviewInVscode(path, draft)}
          />
        )}
        <button
          type="button"
          title={t("herdr.remote.downloadFile")}
          aria-label={t("herdr.remote.downloadFile")}
          className="app-button-ghost p-1.5"
          disabled={busy}
          onClick={() => void download()}
        >
          <Download size={15} />
        </button>
        {saved !== null && (
          <button
            type="button"
            className="app-button-primary flex items-center gap-1 px-2.5 py-1.5"
            disabled={busy || !dirty}
            onClick={() => void save()}
          >
            <Save size={14} />
            {t("common.save")}
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="mb-2 break-words text-xs text-danger">
          {error}
        </p>
      )}
      {saved === null ? (
        <p className="py-4 text-sm text-muted">
          {t("herdr.remote.binaryFile")}
        </p>
      ) : (
        <div
          className="flex h-[min(48vh,30rem)] min-h-28 overflow-hidden rounded border border-border-subtle"
          onKeyDown={(event) => {
            if (
              dirty &&
              (event.metaKey || event.ctrlKey) &&
              event.key.toLowerCase() === "s"
            ) {
              event.preventDefault();
              void save();
            }
          }}
        >
          <CodeEditor
            file={{ path, content: draft }}
            wrap={false}
            maxLength={fileLimit}
            onChange={busy ? undefined : setDraft}
          />
        </div>
      )}
      {discard && (
        <div
          role="alert"
          className="mt-3 flex flex-wrap items-center gap-2 border-t border-border-subtle pt-2 text-xs"
        >
          <span className="flex-1">{t("herdr.remote.discardFile")}</span>
          <button
            type="button"
            className="app-button-ghost px-2 py-1"
            onClick={() => setDiscard(false)}
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            className="app-button-ghost px-2 py-1 text-danger"
            onClick={onClose}
          >
            {t("herdr.remote.discard")}
          </button>
        </div>
      )}
    </AppDialog>
  );
}
