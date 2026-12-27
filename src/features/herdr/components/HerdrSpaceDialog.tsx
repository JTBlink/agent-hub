import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import { getErrorMessage } from "../../../lib/error";
import type { HerdrSpaceAction } from "../lib/herdrControlApi";
import { isHerdrAppSpace } from "../lib/herdrWorkspaces";

export type HerdrSpaceDialogRequest =
  | { action: "create"; project: { id: string; name: string }; path?: string }
  | {
      action: "close";
      tabs: number;
      terminals: number;
      workspaceId: string;
      label: string;
    }
  | { action: "rename"; workspaceId: string; label: string };

export function HerdrSpaceDialog({
  request,
  disabled,
  onClose,
  submit,
}: {
  request: HerdrSpaceDialogRequest;
  disabled: boolean;
  onClose: () => void;
  submit: (
    action: HerdrSpaceAction,
    onError: (error: unknown) => void,
  ) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const isCreate = request.action === "create";
  const isClose = request.action === "close";
  const [name, setName] = useState(isCreate ? "" : request.label);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement | null>(null);
  const title = t(
    isCreate
      ? "herdr.newSpace"
      : isClose
        ? "herdr.closeSpace"
        : "herdr.renameSpace",
  );
  const trimmed = name.trim();
  const tooLong = Array.from(trimmed).length > 80;
  const confirm = async () => {
    setError("");
    const action: HerdrSpaceAction =
      request.action === "create"
        ? {
            action: "create",
            project_id: request.project.id,
            path: request.path,
            name: trimmed,
          }
        : request.action === "rename"
          ? {
              action: "rename",
              workspace_id: request.workspaceId,
              name: trimmed,
            }
          : {
              action: "close",
              workspace_id: request.workspaceId,
              confirmed: true,
            };
    if (
      !(await submit(action, (cause) =>
        setError(getErrorMessage(cause, t("common.error"))),
      ))
    )
      return false;
  };
  return (
    <ConfirmDialog
      open
      title={title}
      tone={isClose ? "danger" : "warning"}
      message={
        isClose ? (
          <>
            <span className="block mb-2 text-secondary [overflow-wrap:anywhere]">
              {request.label} — {t("herdr.spaceTabs", { count: request.tabs })},{" "}
              {t("herdr.spaceTerminals", { count: request.terminals })}
            </span>
            {t(
              isHerdrAppSpace(request.workspaceId)
                ? "herdr.closeSpaceHelp"
                : "herdr.closeStandaloneSpaceHelp",
            )}
          </>
        ) : isCreate ? (
          t("herdr.newSpaceHelp", { project: request.project.name })
        ) : (
          t("herdr.spaceNameHelp")
        )
      }
      confirmLabel={
        isClose ? title : t(isCreate ? "common.create" : "common.save")
      }
      confirmDisabled={disabled || (!isClose && tooLong)}
      initialFocusRef={isClose ? undefined : input}
      submitOnEnter={!isClose}
      onClose={onClose}
      onConfirm={confirm}
    >
      {!isClose && (
        <label className="flex flex-col gap-1 text-xs text-muted">
          {t("herdr.spaceName")}
          <input
            ref={input}
            className="app-input w-full"
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t("herdr.automaticSpaceName")}
          />
        </label>
      )}
      {(error || (!isClose && tooLong)) && (
        <p
          role="alert"
          className="mt-2 text-xs text-danger whitespace-pre-wrap"
        >
          {error || t("herdr.spaceNameTooLong")}
        </p>
      )}
    </ConfirmDialog>
  );
}
