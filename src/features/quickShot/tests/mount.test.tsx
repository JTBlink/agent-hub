// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { mountShot } from "../mount";

const service = vi.hoisted(() => ({
  frame: vi.fn(),
  read: vi.fn(async () => ({ settings: { copy: false } })),
  present: vi.fn(async () => {}),
  close: vi.fn(async () => {}),
}));
vi.mock("../../../lib/quickShotApi", () => ({ quickShot: service }));
vi.mock("../../../i18n", () => ({ default: { t: (key: string) => key } }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("../editor/render", () => ({
  frameCanvas: () => document.createElement("canvas"),
}));

it("keeps the native window hidden until the captured canvas is mounted", async () => {
  const root = document.createElement("div");
  document.body.append(root);
  let release!: () => void;
  service.frame.mockReturnValueOnce(
    new Promise<void>((done) => {
      release = done;
    }),
  );
  service.present.mockImplementationOnce(async () => {
    expect(root.querySelector(".qs-base canvas")?.isConnected).toBe(true);
  });
  const pending = mountShot(root);
  await Promise.resolve();
  expect(service.present).not.toHaveBeenCalled();
  release();
  await pending;
  expect(service.present).toHaveBeenCalledOnce();
  expect(service.close).not.toHaveBeenCalled();
  root.remove();
});

it("does not request a visible window if loading the frame fails", async () => {
  const warn = vi.spyOn(console, "error").mockImplementation(() => {});
  service.present.mockClear();
  service.frame.mockRejectedValueOnce(new Error("Frame expired"));
  try {
    await mountShot(document.createElement("div"));
    expect(service.present).not.toHaveBeenCalled();
    expect(service.close).toHaveBeenCalledOnce();
  } finally {
    warn.mockRestore();
  }
});
