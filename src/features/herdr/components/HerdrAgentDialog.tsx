import { useState } from "react";
import { useTranslation } from "react-i18next";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import * as api from "../api";
import { getErrorMessage } from "../../../lib/error";

export interface HerdrDialogRequest {
  mode: "prompt" | "output" | "interrupt";
  target: api.HerdrTarget;
  label: string;
  output?: string;
}
export function HerdrAgentDialog({
  request,
  onClose,
  onComplete,
  onFocus,
}: {
  request: HerdrDialogRequest;
  onClose: () => void;
  onComplete: () => void;
  onFocus: (target: api.HerdrTarget) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [prompt, setPrompt] = useState("");
  const [error, setError] = useState("");
  const task = request.mode === "prompt";
  const confirm = async () => {
    setError("");
    try {
      if (task) await api.runHerdrAction(request.target, "prompt", prompt);
      else if (request.mode === "interrupt")
        await api.runHerdrAction(request.target, "interrupt");
      else await onFocus(request.target);
      onComplete();
    } catch (error) {
      setError(getErrorMessage(error, t("common.error")));
      return false;
    }
  };
  return (
    <ConfirmDialog
      open
      title={t(`herdr.dialog.${request.mode}`)}
      message={request.label}
      tone={request.mode === "interrupt" ? "danger" : "warning"}
      onClose={onClose}
      onConfirm={confirm}
      confirmLabel={t(
        request.mode === "output"
          ? "herdr.focus"
          : task
            ? "herdr.sendTask"
            : "herdr.interrupt",
      )}
      confirmDisabled={task && !prompt.trim()}
      secondaryAction={
        request.mode === "output" ? (
          <button
            type="button"
            className="app-button-secondary"
            onClick={() =>
              void writeText(request.output ?? "").catch((error) =>
                setError(getErrorMessage(error, t("common.error"))),
              )
            }
          >
            {t("herdr.copyOutput")}
          </button>
        ) : undefined
      }
    >
      <div className="flex min-w-0 flex-col gap-3 text-xs">
        {task && (
          <>
            <label className="flex flex-col gap-1">
              {t("herdr.task")}
              <textarea
                className="app-input min-h-28 resize-y"
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                maxLength={32768}
              />
            </label>
            <div className="flex flex-wrap gap-1">
              {["review", "test", "debug"].map((key) => (
                <button
                  type="button"
                  key={key}
                  className="app-button-secondary px-2 py-1"
                  onClick={() => setPrompt(t(`herdr.templates.${key}.prompt`))}
                >
                  {t(`herdr.templates.${key}.label`)}
                </button>
              ))}
            </div>
          </>
        )}
        {request.mode === "output" && (
          <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded border border-border bg-background p-3 font-mono">
            {request.output}
          </pre>
        )}
        {request.mode === "interrupt" && (
          <p className="text-muted">{t("herdr.interruptHelp")}</p>
        )}
        {error && (
          <p role="alert" className="text-danger whitespace-pre-wrap">
            {error}
          </p>
        )}
      </div>
    </ConfirmDialog>
  );
}
