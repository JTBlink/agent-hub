import { ArrowDownWideNarrow, ArrowUpNarrowWide } from "lucide-react";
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
  const directionLabel = (direction: TaskSort["direction"]) =>
    t(
      sort.field === "comments"
        ? `tasks.sort.comments_${direction}`
        : `tasks.sort.${direction}`,
    );
  return (
    <CardActionMenu
      label={`${t("tasks.sort.menu")} · ${fieldLabel} · ${directionLabel(sort.direction)}`}
      className="flex justify-center"
      triggerClassName="size-7"
      triggerIcon={<Icon size={16} aria-hidden="true" />}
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
          label: directionLabel(direction),
          headingBefore: index === 0 ? t("tasks.sort.order") : undefined,
          separatorBefore: index === 0,
          checked: sort.direction === direction,
          onSelect: () => onSort({ ...sort, direction }),
        })),
      ]}
    />
  );
}
