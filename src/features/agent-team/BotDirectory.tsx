import { type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { workbenchModules } from "../../app/product/workbench";
import { useText } from "./text";
export function BotDirectory({
  pending,
  action,
  children,
}: {
  pending: number;
  action: ReactNode;
  children: ReactNode;
}) {
  const t = useText();
  const location = useLocation();
  return (
    <nav className="at-nav" aria-label={t("tasks")}>
      <div className="at-line at-nav-title">
        <Link
          className="app-button-ghost rounded p-1"
          aria-label={t("chatMode")}
          title={t("chatMode")}
          to={{
            pathname: workbenchModules.messages.path,
            search: location.state?.chatSearch,
          }}
        >
          <ArrowLeft size={15} />
        </Link>
        <h2 className="at-fill">
          {t("tasks")}
          {pending > 0 && " · " + pending}
        </h2>
        {action}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">{children}</div>
    </nav>
  );
}
