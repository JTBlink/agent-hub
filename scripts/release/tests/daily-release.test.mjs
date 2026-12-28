import { readFileSync } from "node:fs";
import { parse } from "yaml";
import { afterEach, describe, expect, it, vi } from "vitest";
import { planRelease, updateChangelog } from "../daily-plan.mjs";
import { dispatch } from "../daily-actions.mjs";

const source =
  "# Log\n\n## [Unreleased]\n\n- 用户修改\n\n## [1.0.0] - 2026-12-01\n\n- 原记录\n";
const options = {
  source,
  version: "1.0.1",
  date: "2026-12-28",
  subjects: ["fix: 调整布局", "fix: 调整布局"],
};
const input = {
  current: "1.0.0",
  tags: ["v1.0.0", "sdk-v2.0.0"],
  latestPublished: true,
  changed: true,
};
describe("daily desktop release", () => {
  it("only schedules main in the upstream repository", () => {
    const flow = parse(
      readFileSync(
        new URL(
          "../../../.github/workflows/daily-release.yml",
          import.meta.url,
        ),
        "utf8",
      ),
    );
    expect(flow.on.schedule).toEqual([{ cron: "0 0 * * *" }]);
    expect(flow.jobs.release.if).toContain("refs/heads/main");
    expect(flow.jobs.release.if).toContain("JTBlink/agent-hub");
    expect(flow.concurrency["cancel-in-progress"]).toBe(false);
  });
  it("skips unchanged main and increments only patch for a new revision", () => {
    expect(planRelease({ ...input, changed: false }).action).toBe("skip");
    expect(planRelease(input)).toMatchObject({
      action: "prepare",
      tag: "v1.0.1",
    });
  });
  it("resumes prepared releases and retries an unpublished tag without bumping", () => {
    expect(planRelease({ ...input, current: "1.0.1" })).toMatchObject({
      action: "resume",
      tag: "v1.0.1",
    });
    expect(planRelease({ ...input, latestPublished: false })).toMatchObject({
      action: "retry",
      tag: "v1.0.0",
    });
    expect(() =>
      planRelease({ ...input, current: "1.0.1", latestPublished: false }),
    ).toThrow();
  });
  it("moves notes with the previous section intact", () => {
    expect(updateChangelog(options)).toBe(
      source.replace(
        "## [Unreleased]",
        "## [Unreleased]\n\n## [1.0.1] - 2026-12-28",
      ),
    );
  });
  it("uses unique commit subjects only if empty and rejects duplicate versions", () => {
    const result = updateChangelog({
      ...options,
      source: source.replace("- 用户修改", ""),
    });
    expect(result.match(/调整布局/g)).toHaveLength(1);
    expect(() => updateChangelog({ ...options, source: result })).toThrow();
    expect(() => updateChangelog({ ...options, source: "" })).toThrow();
  });
  afterEach(() => vi.unstubAllGlobals());
  it.each([
    ["success", "abc", true],
    ["failure", "abc", false],
    ["success", "def", false],
  ])(
    "requires successful run at exact revision %s %s",
    async (conclusion, head_sha, ok) => {
      const responses = [
        { workflow_runs: [] },
        { workflow_run_id: 25 },
        {
          event: "workflow_dispatch",
          head_sha,
          path: ".github/workflows/ci.yml",
          status: "completed",
          conclusion,
          html_url: "ok",
        },
      ];
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({
          ok: true,
          status: 200,
          json: async () => responses.shift(),
        })),
      );
      const run = dispatch("ci", "release", "abc");
      if (ok) await expect(run).resolves.toBe("ok");
      else await expect(run).rejects.toThrow();
    },
  );
});
