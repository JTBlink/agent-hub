// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it } from "vitest";
import { useMachineFolds } from "../useMachineFolds";

const machines = ["dev-linux", "dev-win", "runner-mac"].map((id) => ({
  id,
  session: null,
}));
const [linux, win, mac] = machines;
type Selected = (typeof machines)[number] | undefined;

let root: Root;
let host: HTMLElement;
function Probe({ session, selected }: { session: string; selected: Selected }) {
  const folds = useMachineFolds(session, machines, selected);
  return [undefined, ...machines].map((machine) => (
    <button
      key={machine?.id ?? "local"}
      aria-expanded={!folds.isFolded(machine)}
      onClick={() => folds.toggle(machine)}
    >
      {machine?.id ?? "local"}
    </button>
  ));
}
const mount = () => {
  host = document.createElement("div");
  root = createRoot(host);
};
const show = (selected: Selected, session = "default") =>
  act(() => root.render(<Probe session={session} selected={selected} />));
const groups = () => [...host.querySelectorAll("button")];
const open = () =>
  groups()
    .filter((group) => group.getAttribute("aria-expanded") === "true")
    .map((group) => group.textContent);
const toggle = (machine: NonNullable<Selected>) =>
  act(() =>
    groups()
      .find((group) => group.textContent === machine.id)
      ?.click(),
  );

beforeEach(() => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  localStorage.clear();
  mount();
});
afterEach(() => act(() => root.unmount()));

it("keeps every group as the user left it until the machine changes", () => {
  show(undefined);
  expect(open()).toEqual(["local", "dev-linux", "dev-win", "runner-mac"]);
});

it("folds the other machines when moving to one", () => {
  show(undefined);
  show(win);
  expect(open()).toEqual(["dev-win"]);
  show(undefined);
  expect(open()).toEqual(["local"]);
});

it("unfolds the machine moved to", () => {
  show(undefined);
  toggle(mac);
  expect(open()).not.toContain("runner-mac");
  show(mac);
  expect(open()).toEqual(["runner-mac"]);
});

it("lets the user unfold another machine without leaving the current one", () => {
  show(undefined);
  show(linux);
  toggle(win);
  expect(open()).toEqual(["dev-linux", "dev-win"]);
  show(win);
  expect(open()).toEqual(["dev-win"]);
});

it("remembers the folds and leaves them alone when the session changes", () => {
  show(undefined);
  show(linux);
  act(() => root.unmount());
  mount();
  show(linux);
  expect(open()).toEqual(["dev-linux"]);
  show(undefined, "other");
  expect(open()).toEqual(["local", "dev-linux", "dev-win", "runner-mac"]);
});
