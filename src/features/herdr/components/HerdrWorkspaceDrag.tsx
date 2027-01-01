import type { ReactNode } from "react";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import {
  isGroup,
  looseTarget,
  WorkspaceGroups,
  useWorkspaceGroups,
  type Grouping,
} from "./herdrWorkspaceGrouping";
import { isHerdrAppSpace } from "../lib/herdrWorkspaces";

/** One sensor scope for all groups, including empty and collapsed targets. */
export function WorkspaceDragArea({
  children,
  grouping,
  onDrop,
}: {
  children: ReactNode;
  grouping?: Grouping;
  onDrop?: (active: string, over: string) => void;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
  const nested = useWorkspaceGroups();
  if (nested) return <>{children}</>;
  return (
    <WorkspaceGroups.Provider value={grouping ?? null}>
      <DndContext
        sensors={sensors}
        collisionDetection={(args) => {
          const id = String(args.active.id);
          const shared = isHerdrAppSpace(id);
          const detect =
            (shared || isGroup(id)) && args.pointerCoordinates
              ? pointerWithin
              : closestCenter;
          return detect({
            ...args,
            droppableContainers: args.droppableContainers.filter((target) => {
              const other = String(target.id);
              if (isGroup(id)) return isGroup(other);
              if (isGroup(other) || other === looseTarget) return shared;
              return isHerdrAppSpace(other) === shared;
            }),
          });
        }}
        onDragEnd={({ active, over }) => {
          if (!over || active.id === over.id) return;
          const from = String(active.id),
            to = String(over.id);
          if (grouping || isHerdrAppSpace(from) === isHerdrAppSpace(to))
            onDrop?.(from, to);
        }}
      >
        {children}
      </DndContext>
    </WorkspaceGroups.Provider>
  );
}
