import { it, vi, expect } from "vitest";
import { shotRoute } from "../useShotAttachment";
const make = () => ({
  identity: "tab:pane",
  pane: {
    sessionId: "a",
    cwd: "/",
    focus: vi.fn(),
    inputRevision: () => 0,
    ownsFocus: () => true,
    pasteImage: vi.fn(() => true),
  },
});
it("only pastes one image into the original pane without submitting", async () => {
  const target = make(),
    fallback = vi.fn();
  const route = shotRoute(
    () => target,
    async () => true,
    fallback,
  );
  await route({ id: "1", stage: "begin" });
  await route({ id: "2", stage: "paste" });
  await route({ id: "1", stage: "paste" });
  await route({ id: "1", stage: "paste" });
  expect(target.pane.pasteImage).toHaveBeenCalledOnce();
  expect(fallback).not.toHaveBeenCalled();
});
it("does not redirect a paste after a pane or session changes, or paste clipboard text", async () => {
  const first = make(),
    second = make(),
    fallback = vi.fn();
  let target = first;
  let change = true;
  const route = shotRoute(
    () => target,
    async () => {
      if (change) target = second;
      return true;
    },
    fallback,
  );
  await route({ id: "1", stage: "begin" });
  await route({ id: "1", stage: "paste" });
  const text = shotRoute(
    () => target,
    async () => false,
    fallback,
  );
  await text({ id: "2", stage: "begin" });
  await text({ id: "2", stage: "paste" });
  change = false;
  await route({ id: "3", stage: "begin" });
  target = { ...second, identity: "different" };
  await route({ id: "3", stage: "paste" });
  expect(fallback).toHaveBeenCalledTimes(3);
  expect(first.pane.pasteImage).not.toHaveBeenCalled();
  expect(second.pane.pasteImage).not.toHaveBeenCalled();
});

it("ignores an old confirmation after the next shot has already pasted", async () => {
  const target = make();
  const fallback = vi.fn();
  let confirmFirst!: (ok: boolean) => void;
  const first = new Promise<boolean>((resolve) => {
    confirmFirst = resolve;
  });
  const route = shotRoute(
    () => target,
    async (id) => (id === "1" ? first : true),
    fallback,
  );
  await route({ id: "1", stage: "begin" });
  const waiting = route({ id: "1", stage: "paste" });
  await route({ id: "2", stage: "begin" });
  await route({ id: "2", stage: "paste" });
  expect(target.pane.pasteImage).toHaveBeenCalledOnce();
  confirmFirst(true);
  await waiting;
  expect(target.pane.pasteImage).toHaveBeenCalledOnce();
  expect(fallback).not.toHaveBeenCalled();
});
