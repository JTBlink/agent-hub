import { useLayoutEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { MessageSquare, MessagesSquare, Plus } from "lucide-react";
import { WorkspaceTabStrip } from "../../components/WorkspaceTabStrip";
import { TabCloseButton } from "../../components/TabCloseButton";
import { BotIcon } from "../../components/BotIcon";
import type { Thread } from "./model";
import { chatOrder, rememberChat } from "./chatWorkspace";
import { useText } from "./text";

export function ChatTabs({
  title,
  owner,
  current,
  threads,
  group,
  select,
}: {
  title: string;
  owner: string;
  current: string;
  threads: Thread[];
  group: boolean;
  select: (thread?: Thread) => void;
}) {
  const t = useText();
  const { t: translate } = useTranslation();
  const [open, setOpen] = useState(() => chatOrder(owner, threads, current));
  const order = chatOrder(owner, threads, current, open);
  if (order.length !== open.length || order.some((id, i) => id !== open[i]))
    setOpen(order);
  useLayoutEffect(() => {
    rememberChat(owner, current, open);
  }, [owner, current, open]);
  const byId = new Map(threads.map((th) => [th.id, th]));
  function close(id: string, index: number) {
    setOpen(order.filter((key) => key !== id));
    if (id === current) select(byId.get(order[index - 1]));
  }
  return (
    <WorkspaceTabStrip label={t("history")}>
      {order.map((id, index) => {
        const thread = byId.get(id);
        const label = index === 0 ? title : thread?.title || t("newChat");
        const selected = current === id;
        return (
          <div key={id} className="at-chat-tab" data-active={selected}>
            <button
              type="button"
              role="tab"
              aria-selected={selected}
              title={thread?.title || label}
              onClick={() => {
                if (!selected) select(thread);
              }}
              onAuxClick={(e) => {
                if (index && e.button === 1) close(id, index);
              }}
              onKeyDown={(e) => {
                if (index && e.key === "Delete") {
                  close(id, index);
                  return;
                }
                const next =
                  e.key === "ArrowRight"
                    ? (index + 1) % order.length
                    : e.key === "ArrowLeft"
                      ? (index + order.length - 1) % order.length
                      : e.key === "Home"
                        ? 0
                        : e.key === "End"
                          ? order.length - 1
                          : -1;
                if (next < 0) return;
                e.preventDefault();
                const buttons = e.currentTarget
                  .closest('[role="tablist"]')
                  ?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
                buttons?.[next]?.focus();
                if (next !== index) select(byId.get(order[next]));
              }}
            >
              {index ? (
                <MessageSquare size={13} />
              ) : group ? (
                <MessagesSquare size={15} />
              ) : (
                <BotIcon name="bot-chat" size={16} />
              )}
              <span>{label}</span>
            </button>
            {index > 0 && (
              <TabCloseButton
                aria-label={translate("preview.closeTab", { title: label })}
                onClick={() => close(id, index)}
              />
            )}
          </div>
        );
      })}
      <button
        className="app-button-ghost self-center"
        title={t("newChat")}
        onClick={() => select()}
      >
        <Plus size={15} />
      </button>
    </WorkspaceTabStrip>
  );
}
