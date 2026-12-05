import type { ComponentProps, ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "../../../utils";
import { HerdrSidebarViewTabs } from "./HerdrSidebarViewTabs";

export function HerdrSidebarHeader({
  picker,
  viewTabs,
  beforeRefresh,
  children,
  refreshDisabled,
  onRefresh,
}: {
  picker: ReactNode;
  viewTabs: ComponentProps<typeof HerdrSidebarViewTabs>;
  beforeRefresh?: ReactNode;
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
      {beforeRefresh}
      <button
        type="button"
        className={cn(
          "app-button-ghost shrink-0 rounded p-1 focus-visible:ring-2 focus-visible:ring-accent",
          !beforeRefresh && "ml-auto",
        )}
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
