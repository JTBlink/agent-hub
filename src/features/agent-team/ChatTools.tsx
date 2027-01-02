import { ContextMeter, type Usage } from "./ContextMeter";
import { ChatModelPicker, type PickerState } from "./ChatModelPicker";
import { hasModelCatalog } from "../../lib/chatModels";
import { listChatModels } from "../../lib/tauri";
import { provider } from "./providers";
import { AgentIcon } from "../../components/AgentIcon";
import { ArrowUp, Folder, SlidersHorizontal, ChevronDown } from "lucide-react";
import { ThemedSelect } from "../../components/ThemedSelect";
import { useText } from "./text";
import { initialResponder } from "./rooms";
import { workspace } from "./store";
import type { Profile, ProjectRef, Room } from "./model";

export function ChatTools({
  modelPicker,
  attach,
  usage,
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
  modelPicker: PickerState;
  attach: React.ReactNode;
  usage?: Usage;
  task: boolean;
  native: boolean;
  mode?: (native: boolean) => void;
  settings?: () => void;
  project?: ProjectRef;
  availableProjects: ProjectRef[];
  changeProject?: (id: string) => void;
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
  async function changeReply(replyTo: string) {
    if (!room || room.replyTo === replyTo || workspace.get().busy) return;
    await workspace.change((b) => ({
      ...b,
      rooms: b.rooms.map((r) => (r === room ? { ...r, replyTo } : r)),
    }));
  }
  const first = room && !recipients.length ? initialResponder(team) : undefined;
  const names = recipients.map((p) => p.name).join(" · ");
  const replyLabel =
    recipients.length === 1
      ? t("replyBy").replace("{name}", () => names)
      : recipients.length && recipients.length === team.length
        ? t("all")
        : names;
  const tool = recipients[0]?.tool;
  const picker =
    native &&
    !task &&
    settings &&
    recipients.length === 1 &&
    !recipients[0].machine &&
    hasModelCatalog(tool);
  const action = t(
    confirm ? "preview" : recipients.length ? "sendNow" : "save",
  );
  return (
    <div className="at-line at-tools">
      {!task && changeProject && (
        <ThemedSelect
          fitContent
          menuTitle={t("project")}
          className="at-context-select at-project-trigger"
          leadingIcon={<Folder size={15} />}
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
      {attach}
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
          fitContent
          title={replyLabel || t("replyMode")}
          renderValue={(_, label) => replyLabel || label}
          menuTitle={t("defaultReplyMode")}
          value={room.replyTo}
          onChange={(e) => void changeReply(e.target.value).catch(() => {})}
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
        {invalid ? (
          t("badMention")
        ) : incompatible.length ? (
          incompatible.map((p) => p.name).join(", ") + " · " + t("notLinked")
        ) : !recipients.length ? (
          first ? (
            <button
              type="button"
              className="at-link"
              onClick={() => void changeReply(first.id).catch(() => {})}
            >
              {t("useResponder").replace("{name}", () => first.name)}
            </button>
          ) : (
            t("noteOnly")
          )
        ) : task ? (
          names
        ) : (
          ""
        )}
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
        !picker && native && <small>{t("native")}</small>
      )}
      {picker ? (
        <ChatModelPicker
          key={tool}
          tool={tool}
          settings={settings}
          load={listChatModels}
          {...modelPicker}
        />
      ) : (
        !task &&
        settings &&
        recipients.length === 1 && (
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
        )
      )}
      {!room && !task && <ContextMeter usage={usage} />}
      <ChatSendButton
        action={action}
        showLabel={confirm || !recipients.length}
        canSend={canSend}
        prepare={prepare}
      />
    </div>
  );
}

export function ChatSendButton({
  action,
  showLabel = false,
  canSend,
  prepare,
}: {
  action: string;
  showLabel?: boolean;
  canSend: boolean;
  prepare: () => void;
}) {
  return (
    <button
      disabled={!canSend}
      aria-label={action}
      title={action}
      className={"app-button-primary" + (showLabel ? "" : " at-send")}
      onClick={prepare}
    >
      {showLabel && action}
      <ArrowUp size={17} />
    </button>
  );
}
