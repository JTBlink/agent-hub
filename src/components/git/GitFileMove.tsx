import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DataRef,
} from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { useTranslation } from "react-i18next";
import { getErrorMessage } from "../../lib/error";
import {
  modifyWorktreeEntry,
  WORKTREE_FILES_CHANGED,
} from "../../lib/worktreeApi";
import { notifyWorktreeFileSaved } from "../../lib/worktreeFileEvents";
import { hasPendingWorktreeDocument } from "../../hooks/useWorktreeDocument";
import { ConfirmDialog } from "../ConfirmDialog";
import { GitFileMoveEnabled } from "./useGitFileMoveEntry";

function dragPath(data?: DataRef) {
  const path: unknown = data?.current?.path;
  return typeof path === "string" ? path : undefined;
}

function canMove(path: string, directory: string) {
  const parent = path.split("/").slice(0, -1).join("/");
  return (
    path !== directory &&
    !directory.startsWith(`${path}/`) &&
    parent !== directory
  );
}

const moveCollision: CollisionDetection = (args) => {
  const path = dragPath(args.active.data);
  if (!path) return [];
  const detect = args.pointerCoordinates ? pointerWithin : closestCenter;
  return detect({
    ...args,
    droppableContainers: args.droppableContainers.filter(({ data }) => {
      const directory = dragPath(data);
      return directory !== undefined && canMove(path, directory);
    }),
  });
};

type MoveTarget = { path: string; directory: string };
type RunGitAction = (action: () => Promise<void>) => Promise<boolean>;

export function GitFileMove({
  projectId,
  worktreePath,
  disabled,
  runAction,
  children,
}: {
  projectId?: string;
  worktreePath?: string;
  disabled: boolean;
  runAction: RunGitAction;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const [dragged, setDragged] = useState<string>();
  const [target, setTarget] = useState<MoveTarget>();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: {
        start: ["Space"],
        end: ["Enter", "Space"],
        cancel: ["Escape", "Tab"],
      },
    }),
  );
  const enabled = !!projectId && !!worktreePath && !disabled && !target;
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={moveCollision}
      accessibility={{
        restoreFocus: false,
        screenReaderInstructions: { draggable: t("fileTree.moveKeyboard") },
      }}
      onDragStart={({ active }) => setDragged(dragPath(active.data))}
      onDragCancel={() => setDragged(undefined)}
      onDragEnd={({ active, over }) => {
        setDragged(undefined);
        const path = dragPath(active.data);
        const directory = dragPath(over?.data);
        if (
          enabled &&
          path &&
          directory !== undefined &&
          canMove(path, directory)
        ) {
          setTarget({ path, directory });
        }
      }}
    >
      <GitFileMoveEnabled.Provider value={enabled}>
        {children}
      </GitFileMoveEnabled.Provider>
      <DragOverlay dropAnimation={null} style={{ pointerEvents: "none" }}>
        {dragged && (
          <div className="pointer-events-none max-w-56 truncate rounded border border-border bg-surface px-2 py-1 text-xs text-primary shadow-card">
            {dragged.split("/").at(-1)}
          </div>
        )}
      </DragOverlay>
      {target && projectId && worktreePath && (
        <GitMoveConfirmation
          projectId={projectId}
          worktreePath={worktreePath}
          target={target}
          disabled={disabled}
          runAction={runAction}
          onClose={() => setTarget(undefined)}
        />
      )}
    </DndContext>
  );
}

function GitMoveConfirmation({
  projectId,
  worktreePath,
  target,
  disabled,
  runAction,
  onClose,
}: {
  projectId: string;
  worktreePath: string;
  target: MoveTarget;
  disabled: boolean;
  runAction: RunGitAction;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [error, setError] = useState("");
  const confirm = async () => {
    if (disabled) return false;
    if (hasPendingWorktreeDocument(projectId, worktreePath, target.path)) {
      setError(t("fileTree.saveFirst"));
      return false;
    }
    setError("");
    const moved = await runAction(async () => {
      try {
        await modifyWorktreeEntry(projectId, worktreePath, target.path, {
          kind: "move",
          directory: target.directory,
        });
      } catch (cause) {
        setError(getErrorMessage(cause, t("common.error")));
        throw cause;
      }
      window.dispatchEvent(
        new CustomEvent(WORKTREE_FILES_CHANGED, {
          detail: { projectId, worktreePath },
        }),
      );
      notifyWorktreeFileSaved({ projectId, worktreePath });
    });
    return moved ? undefined : false;
  };
  return createPortal(
    <ConfirmDialog
      open
      title={t("fileTree.moveTitle")}
      message={t("fileTree.moveMessage", {
        path: target.path,
        directory: target.directory || t("fileTree.moveRoot"),
      })}
      tone="warning"
      confirmLabel={t("fileTree.move")}
      confirmDisabled={disabled}
      onClose={onClose}
      onConfirm={confirm}
    >
      {error && (
        <p role="alert" className="text-xs text-danger">
          {error}
        </p>
      )}
    </ConfirmDialog>,
    document.body,
  );
}
