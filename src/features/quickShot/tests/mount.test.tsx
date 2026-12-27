// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { mountShot } from "../mount";

const service = vi.hoisted(() => ({
  frame: vi.fn(),
  export: vi.fn(async () => ""),
  captureId: vi.fn(async () => "capture-a"),
  read: vi.fn(async () => ({ settings: { copy: false } })),
  present: vi.fn(async () => {}),
  close: vi.fn(async () => {}),
}));
vi.mock("../../../lib/quickShotApi", async (original) => ({
  ...(await original<typeof import("../../../lib/quickShotApi")>()),
  quickShot: service,
}));
vi.mock("../../../i18n", () => ({ default: { t: (key: string) => key } }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("../editor/render", () => ({
  renderCrop: vi.fn(),
  exportPng: async () => new ArrayBuffer(4),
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
  const editor = await pending;
  editor?.unmount();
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

it("exports to the Agent with the capture id from mount", async () => {
  const root = document.createElement("div");
  document.body.append(root);
  service.captureId.mockResolvedValueOnce("original");
  service.export.mockRejectedValueOnce("clipboard_changed");
  const editor = await mountShot(root);
  try {
    window.dispatchEvent(
      new KeyboardEvent("keydown", { code: "KeyA", ctrlKey: true }),
    );
    const button = await vi.waitFor(() => {
      const agent = root.querySelector<HTMLButtonElement>(
        'button[aria-label="quickShot.agent"]',
      );
      if (!agent) throw new Error("Agent action unavailable");
      return agent;
    });
    button.click();
    await vi.waitFor(() =>
      expect(root.textContent).toContain("quickShot.clipboardChanged"),
    );
    await vi.waitFor(() =>
      expect(service.export).toHaveBeenCalledWith(
        expect.any(ArrayBuffer),
        "agent",
        "original",
      ),
    );
  } finally {
    editor?.unmount();
    root.remove();
  }
});
