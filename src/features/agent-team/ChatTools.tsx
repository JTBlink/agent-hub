import { provider } from "./providers";
import { AgentIcon } from "../../components/AgentIcon";
import { ArrowUp, Plus, SlidersHorizontal, ChevronDown } from "lucide-react";
import { ThemedSelect } from "../../components/ThemedSelect";
import { useText } from "./text";
import { workspace } from "./store";
import type { Profile, ProjectRef, Room } from "./model";

export function ChatTools({
  task,
  native,
  mode,
  settings,
  project,
  availableProjects,
  changeProject,
  room,
  team,
  recipients,
  invalid,
  incompatible,
  confirm,
  canSend,
  preview,
  prepare,
}: {
  task: boolean;
  native: boolean;
  mode?: (native: boolean) => void;
  settings?: () => void;
  project?: ProjectRef;
  availableProjects: ProjectRef[];
  changeProject: (id: string) => void;
  room?: Room;
  team: Profile[];
  recipients: Profile[];
  invalid: boolean;
  incompatible: Profile[];
  confirm: boolean;
  canSend: boolean;
  preview: () => void;
  prepare: () => void;
}) {
  const t = useText();
  const action = t(
    confirm ? "preview" : recipients.length ? "sendNow" : "save",
  );
  return (
    <div className="at-line at-tools">
      {!task && (
        <ThemedSelect
          fitContent
          menuTitle={t("project")}
          className="at-context-select at-project-trigger"
          leadingIcon={<Plus size={16} />}
          aria-label={t("project")}
          title={[t("project"), project?.name, project?.path]
            .filter(Boolean)
            .join(" · ")}
          value={project?.id ?? ""}
          onChange={(e) => changeProject(e.target.value)}
          renderValue={(_id, label) => project?.name ?? label}
        >
          <option value="">{t("chooseProject")}</option>
          {availableProjects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.path ? p.name + " · " + p.path : p.name}
            </option>
          ))}
        </ThemedSelect>
      )}
      {!confirm && recipients.length === 1 && (
        <button
          className="at-link"
          disabled={!canSend}
          onClick={preview}
          aria-label={t("preview")}
          title={t("reviewContext")}
        >
          <SlidersHorizontal size={16} />
        </button>
      )}
      {room && (
        <ThemedSelect
          className="at-context-select"
          aria-label={t("replyMode")}
          value={room.replyTo}
          onChange={(e) => {
            const replyTo = e.target.value;
            void workspace
              .change((b) => ({
                ...b,
                rooms: b.rooms.map((r) =>
                  r.id === room.id ? { ...r, replyTo } : r,
                ),
              }))
              .catch(() => {});
          }}
        >
          <option value="mentions">{t("mentions")}</option>
          {team.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
          <option value="all">{t("all")}</option>
        </ThemedSelect>
      )}
      <small className="at-fill">
        {invalid
          ? t("badMention")
          : incompatible.length
            ? incompatible.map((p) => p.name).join(", ") +
              " · " +
              t("notLinked")
            : !recipients.length
              ? t("noteOnly")
              : task || room
                ? recipients.map((p) => p.name).join(" · ")
                : ""}
      </small>
      {mode ? (
        <ThemedSelect
          fitContent
          className="at-context-select"
          aria-label={t("transport")}
          value={native ? "native" : "terminal"}
          onChange={(e) => mode(e.target.value === "native")}
        >
          <option value="terminal">{t("managed")}</option>
          <option value="native">{t("native")}</option>
        </ThemedSelect>
      ) : (
        native && <small>{t("native")}</small>
      )}
      {!task && settings && recipients.length === 1 && (
        <button
          className="at-engine"
          title={t("tool") + " · " + t("edit")}
          onClick={settings}
        >
          <AgentIcon
            agentKey={recipients[0].tool}
            className="size-3.5 border-none bg-transparent rounded-none"
          />
          {provider(recipients[0].tool).label}
          <ChevronDown size={12} />
        </button>
      )}
      <button
        disabled={!canSend}
        aria-label={action}
        title={action}
        className={
          "app-button-primary" +
          (confirm || !recipients.length ? "" : " at-send")
        }
        onClick={prepare}
      >
        {(confirm || !recipients.length) && action}
        <ArrowUp size={17} />
      </button>
    </div>
  );
}
