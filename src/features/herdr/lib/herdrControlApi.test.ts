import { invoke } from "@tauri-apps/api/core";
import { expect, it, vi } from "vitest";
import { getHerdrSnapshot } from "./herdrControlApi";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));

it("shares an in-flight Herdr snapshot only within its session and honors a fresh read", async () => {
  const replies: ((reply: unknown) => void)[] = [];
  vi.mocked(invoke).mockImplementation(
    () => new Promise((resolve) => replies.push(resolve)),
  );
  const share = { sharePending: true };
  const first = getHerdrSnapshot("default", share);
  const joined = getHerdrSnapshot("default", share);
  expect(invoke).toHaveBeenCalledTimes(1);

  const anotherSession = getHerdrSnapshot("hc:review", share);
  const newer = getHerdrSnapshot("default");
  expect(invoke).toHaveBeenCalledTimes(3);
  replies[0]({ version: "first" });
  await expect(Promise.all([first, joined])).resolves.toEqual([
    { version: "first" },
    { version: "first" },
  ]);
  const newest = getHerdrSnapshot("default", share);
  expect(invoke).toHaveBeenCalledTimes(3);
  replies[1]({ version: "review" });
  replies[2]({ version: "newer" });
  await expect(Promise.all([anotherSession, newer, newest])).resolves.toEqual([
    { version: "review" },
    { version: "newer" },
    { version: "newer" },
  ]);

  vi.mocked(invoke).mockRejectedValueOnce(new Error("Core unavailable"));
  await expect(getHerdrSnapshot("default", share)).rejects.toThrow(
    "Core unavailable",
  );
  vi.mocked(invoke).mockResolvedValueOnce({ version: "reconnected" });
  await expect(getHerdrSnapshot("default", share)).resolves.toEqual({
    version: "reconnected",
  });
});
