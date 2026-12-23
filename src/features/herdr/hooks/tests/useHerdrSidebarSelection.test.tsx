// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  herdrSidebarSelectionState,
  useHerdrSidebarSelection,
} from "../useHerdrSidebarSelection";

let root: Root;
let selection: ReturnType<typeof useHerdrSidebarSelection>;
const report = (value: typeof selection) => {
  selection = value;
};
function Harness(props: {
  session: string;
  path: string;
  state?: unknown;
  report: (value: typeof selection) => void;
}) {
  props.report(
    useHerdrSidebarSelection(props.session, {
      pathname: props.path,
      search: "",
      state: props.state,
    }),
  );
  return null;
}
const render = (session: string, path: string, state?: unknown) =>
  act(async () =>
    root.render(
      <Harness session={session} path={path} state={state} report={report} />,
    ),
  );
const begin = async (id?: string, session?: string) => {
  let current!: () => boolean;
  await act(async () => {
    current = selection.begin(id, session);
  });
  return current;
};

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.createElement("div"));
  await render("default", "/one");
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

it("replaces an earlier choice even when the newer one has no row", async () => {
  const slow = await begin("a");
  expect(selection.opening).toBe("a");
  const newer = await begin();
  expect([slow(), newer()]).toEqual([false, true]);
  expect(selection.opening).toBeUndefined();
});

it("survives its predecessor's navigation but not one from elsewhere", async () => {
  const choice = await begin("a");
  await render("default", "/two", herdrSidebarSelectionState);
  expect(choice()).toBe(true);
  await render("default", "/settings");
  expect(choice()).toBe(false);
  expect(selection.opening).toBeUndefined();
});

it("can be cancelled by a choice that leaves the route unchanged", async () => {
  const choice = await begin("a");
  await act(async () => selection.cancel());
  expect(choice()).toBe(false);
});

it("belongs to the session it was made for", async () => {
  const before = await begin("a");
  const switched = await begin(undefined, "work");
  await render("work", "/one");
  expect([before(), switched()]).toEqual([false, true]);
  await begin("b");
  expect(switched()).toBe(false);
});
