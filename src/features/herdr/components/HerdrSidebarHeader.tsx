import { useContext, type ComponentProps, type ReactNode } from "react";
import {
  SidebarVisibilityContext,
  WorkspaceDirectoryContext,
} from "../../../hooks/sidebarVisibility";
import { RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { HerdrSidebarViewTabs } from "./HerdrSidebarViewTabs";

export function HerdrSidebarHeader({
  picker,
  viewTabs,
  children,
  refreshDisabled,
  onRefresh,
}: {
  picker: ReactNode;
  viewTabs: ComponentProps<typeof HerdrSidebarViewTabs>;
  children?: ReactNode;
  refreshDisabled?: boolean;
  onRefresh: () => void;
}) {
  const { t } = useTranslation();
  const side = useContext(SidebarVisibilityContext);
  const directory = useContext(WorkspaceDirectoryContext);
  const refresh = t("herdr.refreshWorkspaces");
  return (
    <header className="app-sidebar-header flex min-h-9 min-w-0 items-center px-1 py-1">
      <HerdrSidebarViewTabs
        {...viewTabs}
        inactive={!!directory}
        onChange={(view) => {
          viewTabs.onChange(view);
          if (directory)
            side?.openSidebarPanel?.("herdr", undefined, { mode: "toggle" });
        }}
      />
      {directory ? (
        <div className="ml-0.5 shrink-0" ref={side?.setWorkspaceTools} />
      ) : (
        side?.workspaceEntry
      )}
      {!directory && (
        <>
          {" "}
          {picker}
          <button
            type="button"
            className="app-button-ghost ml-auto shrink-0 rounded p-1 focus-visible:ring-2 focus-visible:ring-accent"
            aria-label={refresh}
            title={refresh}
            disabled={refreshDisabled}
            onClick={onRefresh}
          >
            <RefreshCw size={14} />
          </button>
          {children}
        </>
      )}
    </header>
  );
}
