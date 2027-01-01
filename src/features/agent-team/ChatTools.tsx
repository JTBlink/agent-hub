import { ArrowUp, FolderOpen, SlidersHorizontal } from "lucide-react";
import { ThemedSelect } from "../../components/ThemedSelect";
import { useText } from "./text";
import { workspace } from "./store";
import type { Profile, ProjectRef, Room } from "./model";

export function ChatTools({
  task,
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
          className="at-context-select"
          leadingIcon={<FolderOpen size={15} />}
          aria-label={t("project")}
          title={project?.path || project?.name || t("chooseProject")}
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
