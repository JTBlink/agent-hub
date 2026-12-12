import type { ReactNode, Ref, RefCallback } from "react";
import { MessageSquareText } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ResizableSidebar } from "./ResizableSidebar";

export function AgentSidebarPanel({
  id,
  title,
  headingRef,
  tabs,
  actions,
  children,
}: {
  id: string;
  title: string;
  headingRef: Ref<HTMLHeadingElement>;
  tabs?: ReactNode;
  actions: ReactNode;
  children: ReactNode;
}) {
  return (
    <aside
      aria-labelledby={`${id}-title`}
      className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-border-subtle bg-bg-secondary max-[900px]:shadow-xl"
    >
      <header
        className={`app-sidebar-header flex shrink-0 items-center ${tabs ? "agent-sidebar-tab-header gap-1 px-2" : "gap-2 px-3 py-2"}`}
      >
        {!tabs && (
          <MessageSquareText
            size={16}
            className="shrink-0 text-accent-light"
            aria-hidden="true"
          />
        )}
        <h2
          id={`${id}-title`}
          ref={headingRef}
          title={title}
          tabIndex={-1}
          className={
            tabs
              ? "sr-only"
              : "min-w-0 flex-1 truncate text-sm font-semibold outline-none"
          }
        >
          {title}
        </h2>
        {tabs}
        {actions}
      </header>
      {children}
    </aside>
  );
}

export function AgentSidebarFrame({
  id,
  hidden,
  children,
}: {
  id: string;
  hidden?: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <ResizableSidebar
      id={id}
      storageKey="agent-hub:agent-sidebar-width"
      label={t("agentSidebar.title")}
      side="right"
      defaultWidth={400}
      minWidth={300}
      maxWidth={720}
      constrainToParent
      hidden={hidden}
      className="z-40 mr-1 max-[900px]:absolute max-[900px]:inset-y-0 max-[900px]:right-0"
    >
      {children}
    </ResizableSidebar>
  );
}

export function TaskLaunchSidebarSlot({
  id,
  onContainer,
  hidden,
}: {
  id: string;
  onContainer: RefCallback<HTMLDivElement>;
  hidden: boolean;
}) {
  return (
    <AgentSidebarFrame id={id} hidden={hidden}>
      <div ref={onContainer} className="flex min-h-0 flex-1 flex-col" />
    </AgentSidebarFrame>
  );
}
