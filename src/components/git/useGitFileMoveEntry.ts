import {
  createContext,
  useContext,
  useId,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { useCombinedRefs } from "@dnd-kit/utilities";

export const GitFileMoveEnabled = createContext(false);

export function useGitFileMoveEntry(
  path: string,
  {
    source = true,
    directory = false,
  }: { source?: boolean; directory?: boolean } = {},
) {
  const id = useId();
  const enabled = useContext(GitFileMoveEnabled);
  const drag = useDraggable({
    id,
    data: { path },
    disabled: !enabled || !source,
  });
  const drop = useDroppable({
    id,
    data: { path },
    disabled: !enabled || !directory,
  });
  const ref = useCombinedRefs(
    drag.setNodeRef,
    drag.setActivatorNodeRef,
    drop.setNodeRef,
  );
  return {
    bindings: {
      ref: enabled ? ref : undefined,
      // The folder summary also contains independent stage and discard buttons.
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        const button =
          event.target instanceof Element && event.target.closest("button");
        if (!button || button === event.currentTarget)
          drag.listeners?.onPointerDown?.(event);
      },
      onKeyDown: (event: KeyboardEvent<HTMLElement>) =>
        drag.listeners?.onKeyDown?.(event),
      "aria-describedby": drag.listeners
        ? drag.attributes["aria-describedby"]
        : undefined,
    },
    highlighted: drop.isOver,
    dragging: drag.isDragging,
  };
}
