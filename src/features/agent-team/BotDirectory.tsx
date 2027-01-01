import { useContext, useEffect, useRef, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { workbenchModules } from "../../app/product/workbench";
import { SidebarVisibilityContext } from "../../hooks/sidebarVisibility";
import { useTranslation } from "react-i18next";
import { Check, PanelsTopLeft } from "lucide-react";
import { BotIcon } from "../../components/BotIcon";
import {
  SegmentedTabPanel,
  SegmentedTabs,
} from "../../components/SegmentedTabs";
import { useText } from "./text";

const paths = {
  chat: workbenchModules.messages.path,
  team: workbenchModules["agent-team"].path,
};

export function BotDirectory({
  selected,
  chatSearch,
  pending,
  action,
  children,
}: {
  pending: number;
  chatSearch?: () => string;
  selected: keyof typeof paths;
  action: ReactNode;
  children: ReactNode;
}) {
  const t = useText();
  const navigate = useNavigate();
  const location = useLocation();
  const side = useContext(SidebarVisibilityContext);
  const { t: translate } = useTranslation();
  const nav = useRef<HTMLElement>(null);
  const tabs = [
    {
      id: "chat",
      label: t("chatMode"),
      icon: (
        <span title={t("chatMode")}>
          <BotIcon name="bot-chat" size={18} />
        </span>
      ),
    },
    {
      id: "team",
      label: t("squad"),
      icon: (
        <span
          title={
            pending
              ? t("squad") + " · " + t("review") + " " + pending
              : t("squad")
          }
        >
          <BotIcon name="bot-team" size={18} />
          {pending > 0 && (
            <span aria-hidden className="at-count">
              <Check size={11} />
              {pending}
            </span>
          )}
        </span>
      ),
    },
  ] as const;
  useEffect(() => {
    if (location.state?.focusBotTab)
      nav.current
        ?.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')
        ?.focus();
  }, [location.key, location.state]);
  return (
    <nav ref={nav} className="at-nav" aria-label={t("title")}>
      <div className="app-sidebar-header at-directory-tools">
        {side?.workspaceEntry && side.openSidebarPanel && (
          <button
            className="at-directory-tab"
            title={translate("herdr.workspaces")}
            onClick={() =>
              side.openSidebarPanel?.("herdr", undefined, { mode: "toggle" })
            }
          >
            <span>
              <PanelsTopLeft size={17} />
            </span>
          </button>
        )}
        <SegmentedTabs
          id="bot-directory"
          className="flex gap-1"
          buttonClassName="at-directory-tab"
          labelClassName="sr-only"
          label={t("title")}
          tabs={tabs}
          selected={selected}
          onSelect={(tab) => {
            if (tab !== selected)
              navigate(
                {
                  pathname: paths[tab],
                  search: tab === "chat" ? location.state?.chatSearch : "",
                },
                {
                  state: {
                    focusBotTab: true,
                    chatSearch: chatSearch?.(),
                  },
                },
              );
          }}
        />
      </div>
      <div className="at-line at-nav-title">
        <h2 className="at-fill">
          {t(selected === "chat" ? "chatMode" : "squad")}
        </h2>
        {action}
      </div>
      {tabs.map(({ id }) => (
        <SegmentedTabPanel
          key={id}
          id="bot-directory"
          tab={id}
          active={selected === id}
          className=""
        >
          {selected === id && children}
        </SegmentedTabPanel>
      ))}
    </nav>
  );
}
