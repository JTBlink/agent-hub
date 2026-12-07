import type { ComponentProps, ReactNode } from "react";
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
  const refresh = t("herdr.refreshWorkspaces");
  return (
    <header className="app-sidebar-header flex min-h-9 min-w-0 items-center gap-1 px-2 py-1">
      {picker}
      <HerdrSidebarViewTabs {...viewTabs} />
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
    </header>
  );
}
