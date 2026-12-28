// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { GithubBackupConnect } from "../BackupConnect";

const { start, poll, open, connected, busy } = vi.hoisted(() => ({
  start: vi.fn(),
  poll: vi.fn(),
  open: vi.fn(),
  connected: vi.fn(),
  busy: vi.fn(),
}));
vi.mock("../../../lib/tauri", () => ({
  githubDeviceFlowStart: start,
  githubDeviceFlowPoll: poll,
}));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: open }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k }),
}));
const host = document.createElement("div");
let root: ReturnType<typeof createRoot>;
const info = {
  device_code: "old",
  user_code: "code",
  verification_uri: "https://github.com/login/device",
  interval: 5,
  expires_in: 900,
};
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  start.mockResolvedValue(info);
  poll.mockResolvedValue({ status: "pending" });
  root = createRoot(host);
  act(() =>
    root.render(
      <GithubBackupConnect
        reconnect={false}
        busy={false}
        onBusyChange={busy}
        onConnected={connected}
        mapGitError={() => "error"}
      />,
    ),
  );
});
afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
async function click(label: string) {
  const button = Array.from(host.querySelectorAll("button")).find(
    (b) => b.textContent === label,
  );
  expect(button).toBeDefined();
  await act(async () => {
    button!.click();
  });
}
const login = () => click("backup.github.deviceSignIn");
const tick = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(5000);
  });
it("cancels the old timer before retrying", async () => {
  await login();
  await click("common.cancel");
  expect(vi.getTimerCount()).toBe(0);
  start.mockResolvedValueOnce({ ...info, device_code: "new" });
  await login();
  await tick();
  expect(poll).toHaveBeenCalledTimes(1);
  expect(poll).toHaveBeenCalledWith("new", "agent-hub-backup");
});
it("ignores a cancelled poll that succeeds during a retry", async () => {
  let resolve!: (result: unknown) => void;
  poll.mockReturnValueOnce(
    new Promise((r) => {
      resolve = r;
    }),
  );
  await login();
  await tick();
  await click("common.cancel");
  await login();
  await act(async () => {
    resolve({ status: "connected", result: {} });
  });
  expect(connected).not.toHaveBeenCalled();
  expect(busy).toHaveBeenLastCalledWith(true);
});
it("does not open a late device URL after leaving", async () => {
  let resolve!: (result: unknown) => void;
  start.mockReturnValueOnce(
    new Promise((r) => {
      resolve = r;
    }),
  );
  await login();
  act(() => root.render(null));
  await act(async () => {
    resolve(info);
  });
  expect(open).not.toHaveBeenCalled();
});
