import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { AppDialog } from "../../../components/AppDialog";
import { ThemedSelect } from "../../../components/ThemedSelect";
import { useAgentLaunchSettings } from "../../../hooks/useAgentLaunchSettings";
import { agentLaunchSchemes } from "../../../lib/agentLaunchConfig";
import { getErrorMessage } from "../../../lib/error";
import { herdrAgents } from "../../../lib/terminalAgents";
import {
  previewRemoteAgent,
  type AgentPreview,
  type AgentSelection,
  type Placement,
  type SpawnRequest,
} from "./api";
import type { RemoteLocation } from "./navigation";

export function RemoteLaunchDialog({
  target,
  destination,
  mode,
  disabled,
  onClose,
  onSubmit,
}: {
  target: RemoteLocation;
  destination: Placement;
  mode: "space" | "agent";
  disabled: boolean;
  onClose: () => void;
  onSubmit: (request: SpawnRequest) => Promise<void>;
}) {
  const { t } = useTranslation();
  const launch = useAgentLaunchSettings();
  const [name, setName] = useState(
    destination.placement === "space" ? destination.name : "",
  );
  const [folder, setFolder] = useState(
    destination.placement === "space" ? destination.directory : "",
  );
  const [agent, setAgent] = useState("codex");
  const [scheme, setScheme] = useState("");
  const [prompt, setPrompt] = useState("");
  const [preview, setPreview] = useState<AgentPreview>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const tool = herdrAgents.find((choice) => choice.id === agent);
  const schemes =
    tool && launch.snapshot
      ? agentLaunchSchemes(launch.snapshot, tool.toolKey, t("common.default"))
      : undefined;
  const selection: AgentSelection = {
    agent,
    scheme: scheme || schemes?.default_id,
    prompt: prompt.trim() || undefined,
  };
  const place: Placement =
    destination.placement === "space"
      ? { placement: "space", directory: folder.trim(), name: name.trim() }
      : destination;
  const command = preview?.argv.map((part) => JSON.stringify(part)).join(" ");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || disabled) return;
    setBusy(true);
    setError("");
    try {
      if (mode === "agent" && !preview) {
        setPreview(
          await previewRemoteAgent(
            target.session,
            target.machine,
            place,
            selection,
          ),
        );
      } else {
        await onSubmit({
          token: crypto.randomUUID(),
          destination: place,
          agent: preview ? { ...preview, selection } : undefined,
        });
        onClose();
      }
    } catch (cause) {
      setError(getErrorMessage(cause, t("common.error")));
    } finally {
      setBusy(false);
    }
  }
  return (
    <AppDialog
      title={t(mode === "space" ? "herdr.newSpace" : "herdr.remote.startAgent")}
      busy={busy}
      onClose={onClose}
    >
      <form
        className="flex flex-col gap-3 text-xs"
        onSubmit={(event) => void submit(event)}
      >
        <p className="break-words font-medium">{target.machine.name}</p>
        {mode === "space" ? (
          <>
            <label className="flex flex-col gap-1">
              {t("herdr.spaceName")}
              <input
                data-initial-focus
                className="app-input"
                value={name}
                maxLength={80}
                disabled={busy}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1">
              {t("herdr.remote.directory")}
              <input
                className="app-input"
                value={folder}
                maxLength={8192}
                disabled={busy}
                placeholder={t("herdr.remote.homeDirectory")}
                onChange={(e) => setFolder(e.target.value)}
              />
            </label>
          </>
        ) : preview ? (
          <>
            <p className="break-words text-muted">
              {preview.directory || t("herdr.remote.homeDirectory")}
            </p>
            <pre className="max-h-52 overflow-auto whitespace-pre-wrap break-words rounded border border-border bg-background p-2">
              {command}
            </pre>
            <button
              type="button"
              className="app-button-ghost self-start px-2 py-1"
              disabled={busy}
              onClick={() => setPreview(undefined)}
            >
              {t("herdr.remote.editLaunch")}
            </button>
          </>
        ) : (
          <>
            <label className="flex flex-col gap-1">
              Agent
              <ThemedSelect
                aria-label="Agent"
                value={agent}
                disabled={busy}
                onChange={(e) => {
                  setAgent(e.target.value);
                  setScheme("");
                }}
              >
                {herdrAgents.map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.label}
                  </option>
                ))}
              </ThemedSelect>
            </label>
            {schemes && (
              <label className="flex flex-col gap-1">
                {t("herdr.remote.scheme")}
                <ThemedSelect
                  value={scheme || schemes.default_id}
                  disabled={busy}
                  onChange={(e) => setScheme(e.target.value)}
                >
                  {schemes.items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </ThemedSelect>
              </label>
            )}
            <label className="flex flex-col gap-1">
              {t("herdr.remote.prompt")}
              <textarea
                className="app-input min-h-20"
                value={prompt}
                maxLength={25000}
                disabled={busy}
                onChange={(e) => setPrompt(e.target.value)}
              />
            </label>
          </>
        )}
        {(error || (mode === "agent" && launch.error)) && (
          <p role="alert" className="break-words text-danger">
            {error || launch.error}
          </p>
        )}
        <button
          type="submit"
          className="app-button-primary self-end px-3 py-2"
          disabled={busy || disabled}
        >
          {t(
            busy
              ? "common.loading"
              : mode === "space"
                ? "common.create"
                : preview
                  ? "herdr.remote.startAgent"
                  : "herdr.remote.previewCommand",
          )}
        </button>
      </form>
    </AppDialog>
  );
}
