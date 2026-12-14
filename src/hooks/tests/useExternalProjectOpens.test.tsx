// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { takePendingProjectOpen } from "../../lib/tauri";
import {
  PROJECT_OPEN_REQUESTED_EVENT,
  useExternalProjectOpens,
} from "../useExternalProjectOpens";

const mocks = vi.hoisted(() => ({
  label: "main",
  listener: null as null | (() => void),
  stop: vi.fn(),
  show: vi.fn<(opened: unknown) => Promise<void>>(() => Promise.resolve()),
}));

vi.mock("../../lib/tauri", () => ({ takePendingProjectOpen: vi.fn() }));
vi.mock("../../lib/workspaceWindow", () => ({
  workspaceWindowLabel: () => mocks.label,
  listenWorkspaceEvent: vi.fn(async (event: string, callback: () => void) => {
    expect(event).toBe(PROJECT_OPEN_REQUESTED_EVENT);
    mocks.listener = callback;
    return mocks.stop;
  }),
}));
vi.mock("../useOpenProject", () => ({
  useShowOpenedProject: () => mocks.show,
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

let root: Root;
let host: HTMLDivElement;

function Probe() {
  useExternalProjectOpens();
  return null;
}

const opened = {
  project: { id: "p1", name: "demo" },
  directory: "/work/demo",
  visits: [],
} as unknown as Awaited<ReturnType<typeof takePendingProjectOpen>>;

beforeEach(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  mocks.label = "main";
  mocks.listener = null;
  mocks.stop.mockClear();
  mocks.show.mockClear();
  vi.mocked(toast.error).mockClear();
  vi.mocked(takePendingProjectOpen).mockReset().mockResolvedValue(null);
  host = document.createElement("div");
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
});

it("shows a project queued before the main window subscribed", async () => {
  vi.mocked(takePendingProjectOpen).mockResolvedValueOnce(opened);
  await act(async () => root.render(<Probe />));
  expect(mocks.show).toHaveBeenCalledWith(opened);
});

it("drains again on each signal and stops listening on unmount", async () => {
  await act(async () => root.render(<Probe />));
  expect(mocks.show).not.toHaveBeenCalled();
  vi.mocked(takePendingProjectOpen).mockResolvedValueOnce(opened);
  await act(async () => mocks.listener?.());
  expect(mocks.show).toHaveBeenCalledWith(opened);
  act(() => root.unmount());
  await act(async () => {});
  expect(mocks.stop).toHaveBeenCalledTimes(1);
  root = createRoot(host);
});

it("reports failures to refresh or navigate", async () => {
  vi.mocked(takePendingProjectOpen).mockResolvedValueOnce(opened);
  mocks.show.mockRejectedValueOnce(new Error("gone"));
  await act(async () => root.render(<Probe />));
  expect(toast.error).toHaveBeenCalledWith("gone");
});

it("leaves additional workspace windows alone", async () => {
  mocks.label = "workspace-1";
  await act(async () => root.render(<Probe />));
  expect(mocks.listener).toBeNull();
  expect(takePendingProjectOpen).not.toHaveBeenCalled();
});
