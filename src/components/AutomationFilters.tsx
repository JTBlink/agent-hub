import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { HIDE_PAUSED } from "../lib/automation";
import { ThemedSelect } from "./ThemedSelect";
import { cn } from "../utils";

export function FilterHeader({
  title,
  allLabel = title,
  label,
  selected,
  onChange,
  children,
}: {
  title: string;
  allLabel?: string;
  label: string;
  selected: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <th scope="col" aria-label={title} className="px-2 py-1 font-medium">
      <ThemedSelect
        value={selected}
        onChange={(event) => onChange(event.target.value)}
        aria-label={label}
        renderValue={(value, optionLabel) =>
          value === "all" ? allLabel : optionLabel
        }
        fitContent
        className={cn(
          "h-8 w-fit max-w-full cursor-pointer gap-1 border-0 bg-transparent px-0 align-middle text-xs font-medium hover:bg-transparent hover:text-primary",
          selected === "all" ? "text-muted" : "text-accent",
        )}
      >
        {children}
      </ThemedSelect>
    </th>
  );
}

export function AutomationStatusFilter({
  status,
  onStatus,
}: {
  status: string;
  onStatus: (value: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <FilterHeader
      title={t("automation.columns.status")}
      label={t("automation.statusFilter")}
      selected={status}
      onChange={onStatus}
    >
      <option value={HIDE_PAUSED}>{t("automation.hidePaused")}</option>
      <option value="all">{t("automation.allStatuses")}</option>
      {[
        "active",
        "running",
        "paused",
        "read_only",
        "completed",
        "error",
        "unknown",
      ].map((value) => (
        <option key={value} value={value}>
          {t(`automation.states.${value}`)}
        </option>
      ))}
    </FilterHeader>
  );
}
