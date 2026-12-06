import {
  DndContext,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { SidebarChoice } from "../../app/product/sidebarPreferences";
import { ThemedSelect } from "../ThemedSelect";

const choices: readonly SidebarChoice[] = ["default", "show", "hide"];

export interface SidebarEntry {
  id: string;
  name: string;
  description: string;
  choice?: SidebarChoice;
  modified: boolean;
}

function SidebarEntryRow({
  entry,
  onStep,
  onSelect,
}: {
  entry: SidebarEntry;
  onStep?: (offset: number) => void;
  onSelect: (id: string, choice: SidebarChoice) => void;
}) {
  const { t } = useTranslation();
  const { id, name, description, choice, modified } = entry;
  const {
    attributes,
    listeners,
    setActivatorNodeRef,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, disabled: !onStep });
  const label = t("featureSettings.reorder", { name });
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className="feature-settings-row feature-settings-sidebar-row border-border-subtle"
      data-changed={modified}
      data-dragging={isDragging}
    >
      {onStep && (
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={label}
          title={label}
          onKeyDown={(event) => {
            if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
            event.preventDefault();
            const handle = event.currentTarget;
            onStep(event.key === "ArrowUp" ? -1 : 1);
            requestAnimationFrame(() => {
              if (!handle.isConnected) return;
              handle.focus({ preventScroll: true });
              handle.scrollIntoView({ block: "nearest" });
            });
          }}
          className="app-button-ghost feature-settings-grip touch-none self-start cursor-grab active:cursor-grabbing"
        >
          <GripVertical size={16} aria-hidden="true" />
        </button>
      )}
      <div className="feature-settings-entry min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <h4 className="font-medium">{name}</h4>
          {modified && (
            <span className="text-xs text-accent-light">
              {t("featureSettings.modified")}
            </span>
          )}
        </div>
        {description && (
          <p className="mt-0.5 text-xs leading-5 text-secondary">
            {description}
          </p>
        )}
        <code className="block break-all text-xs leading-5 text-muted">
          #sidebar-{id}
        </code>
      </div>
      <div className="feature-settings-entry-control">
        {choice ? (
          <ThemedSelect
            className="w-full"
            value={choice}
            aria-label={t("featureSettings.entryLabel", { name })}
            onChange={(event) => {
              const next = choices.find(
                (value) => value === event.target.value,
              );
              if (next) onSelect(id, next);
            }}
          >
            {choices.map((value) => (
              <option key={value} value={value}>
                {t(`featureSettings.${value}`)}
              </option>
            ))}
          </ThemedSelect>
        ) : (
          <span className="block py-1.5 text-xs text-muted">
            {t("featureSettings.alwaysShown")}
          </span>
        )}
      </div>
    </li>
  );
}

export function SidebarEntryList({
  entries,
  sortableIds,
  onSelect,
  onMove,
}: {
  entries: SidebarEntry[];
  sortableIds: string[];
  onSelect: (id: string, choice: SidebarChoice) => void;
  onMove: (from: string, to: string) => void;
}) {
  const { t } = useTranslation();
  const ids = entries
    .map(({ id }) => id)
    .filter((id) => sortableIds.includes(id));
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );
  return (
    <section className="mt-4" aria-labelledby="feature-sidebar-title">
      <h3 id="feature-sidebar-title" className="font-semibold">
        {t("featureSettings.sidebar")}
      </h3>
      <p className="mb-2 mt-1 text-xs leading-5 text-muted">
        {t(
          ids.length > 1
            ? "featureSettings.sortHint"
            : "featureSettings.sidebarDescription",
        )}
      </p>
      <DndContext
        sensors={sensors}
        accessibility={{
          screenReaderInstructions: {
            draggable: t("featureSettings.sortKeyboard"),
          },
        }}
        collisionDetection={({ droppableContainers, ...args }) => {
          return pointerWithin({
            ...args,
            droppableContainers: droppableContainers.filter(({ id }) =>
              ids.includes(String(id)),
            ),
          });
        }}
        onDragEnd={({ active, over }) => {
          if (over && active.id !== over.id)
            onMove(String(active.id), String(over.id));
        }}
      >
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          <ul className="app-panel">
            {entries.map((entry) => (
              <SidebarEntryRow
                key={entry.id}
                entry={entry}
                onStep={
                  ids.length > 1 && ids.includes(entry.id)
                    ? (offset) => {
                        const target = ids[ids.indexOf(entry.id) + offset];
                        if (target) onMove(entry.id, target);
                      }
                    : undefined
                }
                onSelect={onSelect}
              />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
    </section>
  );
}
