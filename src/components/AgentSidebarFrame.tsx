import type { ReactNode, RefCallback } from "react";
import { useTranslation } from "react-i18next";
import { ResizableSidebar } from "./ResizableSidebar";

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
