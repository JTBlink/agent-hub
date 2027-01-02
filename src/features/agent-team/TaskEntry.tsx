import { ClipboardCheck } from "lucide-react";
import { Link, useLocation } from "react-router-dom";
import { workbenchModules } from "../../app/product/workbench";
import { useBook } from "./store";
import { useText } from "./text";
export default function TaskEntry() {
  const t = useText();
  const { pathname, search } = useLocation();
  const { record } = useBook();
  const count =
    record?.data.runs.filter((run) => run.state === "review").length ?? 0;
  const tasks = workbenchModules["agent-team"].path;
  const active = pathname === tasks;
  const label = t("tasks") + (count ? " · " + t("review") + " " + count : "");
  return (
    <Link
      to={tasks}
      state={{
        chatSearch:
          pathname === workbenchModules.messages.path ? search : undefined,
      }}
      aria-current={active ? "page" : undefined}
      title={label}
      aria-label={label}
      className={
        "app-button-ghost ml-0.5 inline-flex shrink-0 items-center gap-1 rounded p-1 focus-visible:ring-2 focus-visible:ring-accent " +
        (active ? "bg-accent-bg text-accent hover:bg-accent-bg" : "")
      }
    >
      <ClipboardCheck size={17} />
      {count > 0 && (
        <span className="rounded-full bg-accent px-1 text-[10px] text-[var(--color-on-accent)]">
          {count}
        </span>
      )}
    </Link>
  );
}
