// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useApplicationMenu } from "./useApplicationMenu";
import { makeProject } from "../../tests/fixtures/workspace";
import { useProjectWorktrees } from "./useProjectWorktrees";
import { projectWorkspaceRoute, worktreeUrl } from "../lib/worktreeApi";
const mocks = vi.hoisted(() => ({
  open: vi.fn(),
  worktrees: vi.fn(),
  visit: vi.fn().mockResolvedValue(undefined),
  refresh: vi.fn().mockResolvedValue(undefined),
  install: vi.fn().mockResolvedValue({
    close: vi.fn().mockResolvedValue(undefined),
    setAsAppMenu: vi.fn().mockResolvedValue(null),
    setAsWindowMenu: vi.fn().mockResolvedValue(null),
  }),
  actions: null as null | {
    openProject: () => void;
    openRecent: (project: ReturnType<typeof makeProject>) => void;
  },
  error: vi.fn(),
}));
const t = (key: string) => key;
const projects: never[] = [];
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t }) }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({
    label: "main",
    onFocusChanged: vi.fn().mockResolvedValue(() => {}),
    isFocused: vi.fn().mockResolvedValue(true),
  }),
}));
vi.mock("../context/AppContext", () => ({
  useApp: () => ({ projects, refreshProjects: mocks.refresh }),
}));
vi.mock("../lib/openProject", () => ({ openProjectFolder: mocks.open }));
vi.mock("../lib/worktreeApi", async (original) => ({
  ...(await original<typeof import("../lib/worktreeApi")>()),
  getProjectWorktrees: mocks.worktrees,
}));
vi.mock("../lib/tauri", () => ({ touchProjectVisited: mocks.visit }));
vi.mock("../lib/applicationMenu", () => ({
  applicationMenuOptions: (
    _t: unknown,
    _projects: unknown,
    actions: NonNullable<typeof mocks.actions>,
  ) => {
    mocks.actions = actions;
    return {};
  },
  installApplicationMenu: mocks.install,
}));
vi.mock("sonner", () => ({ toast: { error: mocks.error } }));
vi.mock("../i18n", () => ({ default: { t: (key: string) => key } }));
function Harness({ discover = false }: { discover?: boolean }) {
  useApplicationMenu(
    () => {},
    () => {},
  );
  const location = useLocation();
  const project = projectWorkspaceRoute(location.pathname, location.search);
  const { loading, worktrees } = useProjectWorktrees(
    discover ? project?.projectId : undefined,
  );
  return (
    <output data-loading={loading} data-available={worktrees[0]?.available}>
      {location.pathname + location.search}
    </output>
  );
}
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
const render = (discover = false) =>
  act(async () =>
    root.render(
      <MemoryRouter>
        <Harness discover={discover} />
      </MemoryRouter>,
    ),
  );

it("opens one folder picker at a time and enters the automatically associated project", async () => {
  const project = { ...makeProject(), id: "opened-project" };
  const opened = { project, directory: project.path, visits: [] };
  let resolve: (value: typeof opened) => void = () => {};
  mocks.open.mockReturnValue(
    new Promise<typeof opened>((done) => {
      resolve = done;
    }),
  );
  await render();
  await act(async () => {
    mocks.actions!.openProject();
    mocks.actions!.openProject();
  });
  expect(mocks.open).toHaveBeenCalledOnce();
  await act(async () => resolve(opened));
  expect(mocks.refresh).toHaveBeenCalledWith(project);
  expect(host.textContent).toBe(worktreeUrl(project.id, project.path));
  expect(mocks.error).not.toHaveBeenCalled();
});

it("enters the latest recent project while older worktree discovery is still pending", async () => {
  const first = { ...makeProject(), id: "recent-first" };
  const next = { ...makeProject(), id: "recent-next" };
  type Result = { path: string; available: boolean }[];
  const finish = new Map<string, (trees: Result) => void>();
  mocks.worktrees.mockImplementation(
    (id: string) => new Promise<Result>((resolve) => finish.set(id, resolve)),
  );
  const output = () => host.querySelector("output")!;
  await render(true);
  await act(async () => mocks.actions!.openRecent(first));
  expect(output().textContent).toBe(worktreeUrl(first.id, first.path));
  expect(output().dataset.loading).toBe("true");
  const destination = worktreeUrl(next.id, next.path);
  await act(async () => mocks.actions!.openRecent(next));
  expect(output().textContent).toBe(destination);
  await act(async () =>
    finish.get(next.id)!([{ path: next.path, available: true }]),
  );
  await act(async () =>
    finish.get(first.id)!([{ path: first.path, available: false }]),
  );
  expect(output().textContent).toBe(destination);
  expect(output().dataset.available).toBe("true");
  expect(mocks.worktrees.mock.calls).toEqual([[first.id], [next.id]]);

  await act(async () => mocks.actions!.openRecent(next));
  expect(output().dataset.available).toBe("true");
  expect(output().dataset.loading).toBe("true");
  await act(async () =>
    finish.get(next.id)!([{ path: next.path, available: false }]),
  );
  expect(output().textContent).toBe(destination);
  expect(output().dataset.available).toBe("false");
});
