import {
  ArrowDownWideNarrow,
  ArrowUpNarrowWide,
  ChevronDown,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { taskSortFields, type TaskSort } from "../../lib/taskSort";
import { CardActionMenu } from "../CardActionMenu";

export interface TaskSortProps {
  sort: TaskSort;
  onSort: (sort: TaskSort) => void;
}

const directions = ["asc", "desc"] as const;

export function TaskSortMenu({ sort, onSort }: TaskSortProps) {
  const { t } = useTranslation();
  const Icon =
    sort.direction === "asc" ? ArrowUpNarrowWide : ArrowDownWideNarrow;
  const fieldLabel = t(`tasks.sort.${sort.field}`);
  return (
    <CardActionMenu
      label={t("tasks.sort.menu")}
      triggerClassName="h-7 w-auto gap-1.5 px-2 text-xs"
      triggerIcon={
        <>
          <Icon size={14} aria-hidden="true" />
          <span>{fieldLabel}</span>
          <ChevronDown size={12} aria-hidden="true" />
        </>
      }
      actions={[
        ...taskSortFields.map((field, index) => ({
          key: field,
          label: t(`tasks.sort.${field}`),
          headingBefore: index === 0 ? t("tasks.sort.by") : undefined,
          checked: sort.field === field,
          onSelect: () => onSort({ ...sort, field }),
        })),
        ...directions.map((direction, index) => ({
          key: direction,
          label: t(
            sort.field === "comments"
              ? `tasks.sort.comments_${direction}`
              : `tasks.sort.${direction}`,
          ),
          headingBefore: index === 0 ? t("tasks.sort.order") : undefined,
          separatorBefore: index === 0,
          checked: sort.direction === direction,
          onSelect: () => onSort({ ...sort, direction }),
        })),
      ]}
    />
  );
}
