import { MessageSquareText, Terminal } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SegmentedTabs } from "./SegmentedTabs";

export function ConversationModes({
  id,
  terminal,
  viewTerminal,
}: {
  id: string;
  terminal: boolean;
  viewTerminal: (on: boolean) => void;
}) {
  const { t } = useTranslation();
  const chat = t("agentTeam.chatMode");
  const shell = t("agentTeam.terminalMode");
  return (
    <SegmentedTabs
      id={id}
      className="at-modes inline-flex shrink-0 items-center gap-0.5"
      buttonClassName="app-button-ghost size-6 rounded p-0 text-muted aria-selected:bg-surface-active aria-selected:text-primary"
      labelClassName="sr-only"
      label={t("agentTeam.mode")}
      tabs={[
        {
          id: "chat",
          label: chat,
          icon: (
            <span title={chat}>
              <MessageSquareText size={14} />
            </span>
          ),
        },
        {
          id: "terminal",
          label: shell,
          icon: (
            <span title={shell}>
              <Terminal size={14} />
            </span>
          ),
        },
      ]}
      selected={terminal ? "terminal" : "chat"}
      onSelect={(mode) => {
        if ((mode === "terminal") !== terminal)
          viewTerminal(mode === "terminal");
      }}
    />
  );
}
