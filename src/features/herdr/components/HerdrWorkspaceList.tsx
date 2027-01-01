import {
  Fragment,
  useState,
  type ComponentProps,
  type PointerEventHandler,
  type ReactNode,
  type Ref,
} from "react";
import { createPortal } from "react-dom";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ChevronDown,
  ChevronRight,
  GitBranch,
  GripVertical,
  FolderOpen,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import type { HerdrPane, HerdrWorkspace } from "../lib/herdrControlApi";
import { HerdrWorktreeMenu } from "./HerdrWorktreeMenu";
import { HerdrWorkspaceRow } from "./HerdrWorkspaceRow";
import { toast } from "sonner";
import { getErrorMessage } from "../../../lib/error";
import {
  setHerdrSpaceColor,
  useHerdrSpaceColors,
} from "../hooks/useHerdrSpaceColors";
import {
  herdrSpaceColorAction,
  type HerdrSpaceColor,
} from "../lib/herdrSpaceColors";

import type { Project } from "../../../lib/tauri";
import { useProjectWorktrees } from "../../../hooks/useProjectWorktrees";
import { relativeDirectoryPath } from "../../../lib/directoryPath";
import { worktreeDirectoryName } from "../../../lib/worktreeApi";
import { CreateWorktreeDialog } from "../../../components/worktree/CreateWorktreeDialog";
import {
  groupHerdrWorkspaces,
  herdrDirectoryKey,
  isHerdrAppSpace,
} from "../lib/herdrWorkspaces";

type WorkspaceDirectories = ReadonlyMap<string, ReadonlyMap<string, HerdrPane>>;

export function HerdrWorkspaceList({
  spaces,
  allSpaces = spaces,
  selected,
  directories,
  disabled,
  onOpen,
  projects = [],
  session = "default",
  onWorktreeDeleted,
  onOpenWorktree,
  onReorder,
  onManageSpace,
  reorderDisabled = false,
}: {
  spaces: HerdrWorkspace[];
  allSpaces?: HerdrWorkspace[];
  selected?: string;
  disabled: boolean;
  directories?: WorkspaceDirectories;
  onOpen: (id: string, pane?: string) => void;
  session?: string;
  onWorktreeDeleted?: (projectId: string, path: string) => void;
  projects?: Project[];
  onOpenWorktree?: (
    projectId: string,
    path: string,
    parentWorkspaceId: string,
  ) => void;
  onReorder?: (activeId: string, overId: string) => void;
  onManageSpace?: (action: "rename" | "close", space: HerdrWorkspace) => void;
  reorderDisabled?: boolean;
}) {
  const { t } = useTranslation();
  const colorOf = useHerdrSpaceColors(session);
  const { roots, children } = groupHerdrWorkspaces(spaces);
  const openDirectories = new Set(
    allSpaces.map((space) =>
      herdrDirectoryKey(space.worktree?.checkout_path ?? space.directory),
    ),
  );
  const firstStandalone = roots.findIndex(
    (space) => !isHerdrAppSpace(space.workspace_id),
  );
  const sharedCount = roots.filter((space) =>
    isHerdrAppSpace(space.workspace_id),
  ).length;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );
  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (
      over &&
      active.id !== over.id &&
      isHerdrAppSpace(String(active.id)) === isHerdrAppSpace(String(over.id))
    )
      onReorder?.(String(active.id), String(over.id));
  };
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={(args) => {
        const shared = isHerdrAppSpace(String(args.active.id));
        const detect =
          shared && args.pointerCoordinates ? pointerWithin : closestCenter;
        return detect({
          ...args,
          droppableContainers: args.droppableContainers.filter(
            ({ id }) => isHerdrAppSpace(String(id)) === shared,
          ),
        });
      }}
      onDragEnd={handleDragEnd}
    >
      <SortableContext
        items={roots.map((space) => space.workspace_id)}
        strategy={verticalListSortingStrategy}
      >
        {roots.map((space, index) => (
          <Fragment key={space.workspace_id}>
            {firstStandalone > 0 && index === firstStandalone && (
              <h3 className="px-2 pt-2 pb-1 text-xs font-medium text-secondary">
                {t("herdr.standaloneCoreWorkspaces")}
              </h3>
            )}
            <SortableHerdrWorkspaceGroup
              space={space}
              session={session}
              colorOf={colorOf}
              onWorktreeDeleted={onWorktreeDeleted}
              linked={children.get(space.workspace_id) ?? []}
              openDirectories={openDirectories}
              selected={selected}
              directories={directories}
              disabled={disabled}
              onOpen={onOpen}
              project={projects.find(
                (project) =>
                  herdrDirectoryKey(project.path) ===
                  herdrDirectoryKey(space.directory),
              )}
              onOpenWorktree={onOpenWorktree}
              onManageSpace={onManageSpace}
              sortable={
                !!onReorder &&
                (isHerdrAppSpace(space.workspace_id)
                  ? !!onManageSpace && sharedCount > 1
                  : roots.length - sharedCount > 1)
              }
              reorderDisabled={
                disabled ||
                (reorderDisabled && !isHerdrAppSpace(space.workspace_id))
              }
            />
          </Fragment>
        ))}
      </SortableContext>
    </DndContext>
  );
}

function SortableHerdrWorkspaceGroup({
  sortable,
  reorderDisabled,
  ...props
}: ComponentProps<typeof HerdrWorkspaceGroup> & {
  sortable: boolean;
  reorderDisabled: boolean;
}) {
  const { t } = useTranslation();
  const shared = isHerdrAppSpace(props.space.workspace_id);
  const {
    activeIndex,
    attributes,
    index,
    isOver,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: props.space.workspace_id,
    disabled: !sortable || reorderDisabled,
  });
  const rowPointerDown = shared ? listeners?.onPointerDown : undefined;
  const insertion =
    shared && isOver && activeIndex >= 0 && activeIndex !== index
      ? activeIndex < index
        ? "after"
        : "before"
      : undefined;
  const dragHandle: ReactNode = sortable ? (
    <button
      type="button"
      ref={setActivatorNodeRef}
      {...attributes}
      {...listeners}
      data-herdr-workspace-drag={props.space.workspace_id}
      aria-disabled={reorderDisabled || undefined}
      className="app-button-ghost flex h-8 w-3 shrink-0 cursor-grab items-center justify-center rounded text-muted opacity-0 transition-opacity group-hover/workspace:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 focus-visible:ring-2 focus-visible:ring-accent active:cursor-grabbing aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
      title={t("herdr.dragWorkspace", { name: props.space.label })}
      aria-label={t("herdr.dragWorkspace", { name: props.space.label })}
      onClick={(event) => event.stopPropagation()}
    >
      <GripVertical size={12} />
    </button>
  ) : null;
  return (
    <div
      ref={shared ? undefined : setNodeRef}
      className="group/workspace"
      data-herdr-workspace-group={props.space.workspace_id}
      style={{
        transform: shared ? undefined : CSS.Transform.toString(transform),
        transition: shared ? undefined : transition,
        opacity: isDragging ? 0.5 : undefined,
      }}
    >
      <HerdrWorkspaceGroup
        {...props}
        dragHandle={dragHandle}
        primaryDragRef={shared ? setNodeRef : undefined}
        onPrimaryPointerDown={
          rowPointerDown ? (event) => rowPointerDown(event) : undefined
        }
        insertion={insertion}
      />
    </div>
  );
}

function HerdrWorkspaceGroup({
  space,
  session,
  colorOf,
  onWorktreeDeleted,
  linked: opened,
  openDirectories,
  selected,
  directories,
  disabled,
  onOpen,
  project,
  onOpenWorktree,
  onManageSpace,
  dragHandle,
  primaryDragRef,
  onPrimaryPointerDown,
  insertion,
}: {
  space: HerdrWorkspace;
  session: string;
  colorOf: (space: string) => HerdrSpaceColor | undefined;
  onWorktreeDeleted?: (projectId: string, path: string) => void;
  linked: HerdrWorkspace[];
  openDirectories: ReadonlySet<string | undefined>;
  selected?: string;
  disabled: boolean;
  directories?: WorkspaceDirectories;
  onOpen: (id: string, pane?: string) => void;
  project?: Project;
  onOpenWorktree?: (
    projectId: string,
    path: string,
    parentWorkspaceId: string,
  ) => void;
  onManageSpace?: (action: "rename" | "close", space: HerdrWorkspace) => void;
  dragHandle?: ReactNode;
  primaryDragRef?: Ref<HTMLDivElement>;
  onPrimaryPointerDown?: PointerEventHandler<HTMLButtonElement>;
  insertion?: "before" | "after";
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(true);
  const [showUnopened, setShowUnopened] = useState(false);
  const [createFrom, setCreateFrom] = useState<string>();
  const { worktrees, refresh } = useProjectWorktrees(
    onOpenWorktree ? project?.id : undefined,
  );
  const missing = worktrees.filter(
    (tree) =>
      tree.available && !openDirectories.has(herdrDirectoryKey(tree.path)),
  );
  const linked = [
    ...opened,
    ...missing.map((tree): HerdrWorkspace => ({
      workspace_id: `worktree:${tree.path}`,
      label: worktreeDirectoryName(tree.path),
      directory: tree.path,
      branch: tree.branch,
      head: tree.head,
      detached: !tree.branch && !!tree.head,
      active_tab_id: "",
      repository_icon: space.repository_icon,
    })),
  ];
  const openWorktree = (checkout: HerdrWorkspace) => {
    if (checkout !== space && project && checkout.directory && onOpenWorktree)
      onOpenWorktree(project.id, checkout.directory, space.workspace_id);
    else onOpen(checkout.workspace_id);
  };
  const openWorkspace = (checkout: HerdrWorkspace) => {
    if (
      missing.some((tree) => `worktree:${tree.path}` === checkout.workspace_id)
    )
      openWorktree(checkout);
    else onOpen(checkout.workspace_id);
  };
  const projectRoot = project?.path ?? space.directory;
  const row = (checkout: HerdrWorkspace, connector?: "branch" | "last") => {
    const paths = directories?.get(checkout.workspace_id);
    const tree = worktrees.find((tree) => tree.path === checkout.directory);
    const canCreate =
      project &&
      onOpenWorktree &&
      checkout.directory &&
      tree?.available !== false &&
      (tree?.head || checkout.head);
    const canDelete =
      project && tree && !tree.is_main && tree.path !== project.path;
    return (
      <HerdrWorktreeMenu
        target={connector ? "worktree" : "project"}
        disabled={disabled}
        unavailable={tree?.available === false}
        workspace={checkout}
        projectId={project?.id}
        relativePath={relativeDirectoryPath(projectRoot, checkout.directory)}
        onOpen={() => openWorktree(checkout)}
        spaceActions={
          onManageSpace && checkout.workspace_id.startsWith("hc:")
            ? {
                rename: isHerdrAppSpace(checkout.workspace_id)
                  ? () => onManageSpace("rename", checkout)
                  : undefined,
                color: herdrSpaceColorAction(
                  t,
                  colorOf(checkout.workspace_id),
                  (color) =>
                    void setHerdrSpaceColor(
                      session,
                      checkout.workspace_id,
                      color,
                    ).catch((cause) =>
                      toast.error(getErrorMessage(cause, t("common.error"))),
                    ),
                ),
                close: () => onManageSpace("close", checkout),
              }
            : undefined
        }
        worktreeActions={
          isHerdrAppSpace(checkout.workspace_id)
            ? [
                ...(paths && paths.size > 1
                  ? [
                      {
                        key: "workspace_directories",
                        label: t("herdr.groups.directories"),
                        icon: <FolderOpen size={14} />,
                        submenu: Array.from(paths, ([key, pane]) => ({
                          key,
                          label: pane.cwd ?? key,
                          onSelect: () =>
                            onOpen(checkout.workspace_id, pane.pane_id),
                        })),
                      },
                    ]
                  : []),
                ...(canCreate
                  ? [
                      {
                        key: "new_worktree",
                        label: t("herdr.newWorktree"),
                        icon: <GitBranch size={14} />,
                        onSelect: () =>
                          setCreateFrom(checkout.directory ?? undefined),
                      },
                    ]
                  : []),
                ...(!connector && linked.length
                  ? [
                      {
                        key: "open_existing_worktree",
                        label: t("herdr.openExistingWorktree"),
                        icon: <GitBranch size={14} />,
                        submenu: linked.map((child) => ({
                          key: child.workspace_id,
                          label: child.label,
                          onSelect: () => openWorkspace(child),
                        })),
                      },
                    ]
                  : []),
              ]
            : undefined
        }
        deletion={
          canDelete
            ? {
                session,
                projectId: project.id,
                path: tree.path,
                workspaceId: missing.some(
                  (tree) => `worktree:${tree.path}` === checkout.workspace_id,
                )
                  ? undefined
                  : checkout.workspace_id,
                disabled: tree.locked,
                onDeleted: () => {
                  void refresh();
                  onWorktreeDeleted?.(project.id, tree.path);
                },
              }
            : undefined
        }
      >
        <HerdrWorkspaceRow
          workspace={checkout}
          connector={connector}
          color={colorOf(checkout.workspace_id)}
          selected={selected === checkout.workspace_id}
          disabled={disabled}
          onOpen={() => openWorkspace(checkout)}
          onPointerDown={checkout === space ? onPrimaryPointerDown : undefined}
          unavailable={tree?.available === false}
        />
      </HerdrWorktreeMenu>
    );
  };
  return (
    <div key={space.workspace_id}>
      {project &&
        createFrom &&
        onOpenWorktree &&
        createPortal(
          <CreateWorktreeDialog
            projectId={project.id}
            projectPath={project.path}
            sourcePath={createFrom}
            onClose={() => setCreateFrom(undefined)}
            onCreated={(worktree) => {
              setCreateFrom(undefined);
              onOpenWorktree(project.id, worktree.path, space.workspace_id);
            }}
          />,
          document.body,
        )}
      <div className="relative" ref={primaryDragRef}>
        {insertion && (
          <span
            aria-hidden="true"
            data-herdr-space-insertion={insertion}
            className={`pointer-events-none absolute inset-x-0 z-10 h-0.5 rounded bg-accent ${insertion === "before" ? "top-0" : "bottom-0"}`}
          />
        )}
        <div className="flex min-w-0 items-start">
          {dragHandle}
          <div
            className={linked.length ? "min-w-0 flex-1 pr-6" : "min-w-0 flex-1"}
          >
            {row(space)}
          </div>
        </div>
        {linked.length > 0 && (
          <button
            className="app-button-ghost absolute right-1 top-1 rounded p-1 focus-visible:ring-2 focus-visible:ring-accent"
            aria-label={t("herdr.worktrees", { name: space.label })}
            aria-expanded={expanded}
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>
        )}
      </div>
      {expanded && linked.length > 0 && (
        <div className="ml-6">
          {opened.map((child, index) => (
            <div key={child.workspace_id}>
              {row(child, index === opened.length - 1 ? "last" : "branch")}
            </div>
          ))}
          {missing.length > 0 && (
            <>
              <button
                data-herdr-unopened-worktrees
                type="button"
                aria-expanded={showUnopened}
                className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left text-xs text-muted hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                onClick={() => {
                  setShowUnopened((value) => !value);
                  if (!showUnopened) void refresh();
                }}
              >
                {showUnopened ? (
                  <ChevronDown size={12} />
                ) : (
                  <ChevronRight size={12} />
                )}
                {t("herdr.unopenedWorktrees", { count: missing.length })}
              </button>
              {showUnopened &&
                linked
                  .slice(opened.length)
                  .map((child, index) => (
                    <div key={child.workspace_id}>
                      {row(
                        child,
                        index === missing.length - 1 ? "last" : "branch",
                      )}
                    </div>
                  ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}
