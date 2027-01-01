import { expect, it, vi } from "vitest";
import { checkMainPush } from "../pre-push.mjs";

const url = "git@github.com:JTBlink/agent-hub.git";
const main = "refs/heads/main";
const update = main + " new " + main + " old\n";
const running = () =>
  JSON.stringify([{ databaseId: 42, status: "in_progress" }]);
const git = (cmd) =>
  ({ "rev-parse": "new", show: "1.2.3", "ls-remote": "" })[cmd];

it("protects main during candidate verification even after PR merge or other pushes", () => {
  const multi = "refs/heads/task new refs/heads/task old\n" + update;
  expect(() => checkMainPush(url, multi, "41", running, git)).toThrow(
    "runs/42",
  );
  for (const permit of ["42", "42:other:new", "42:old:other"]) {
    expect(() => checkMainPush(url, update, permit, running, git)).toThrow(
      "runs/42",
    );
  }
  expect(() =>
    checkMainPush(url, update, "42:old:new", running, git),
  ).not.toThrow();
});
it.each([
  "https://github.com/JTBlink/agent-hub.git",
  "https://github.com:443/jtblink/agent-hub/",
  "ssh://git@github.com:22/JTBlink/agent-hub.git",
  "ssh://git@ssh.github.com:443/JTBlink/agent-hub.git",
])("protects main via %s", (remote) => {
  expect(() => checkMainPush(remote, update, undefined, running, git)).toThrow(
    "runs/42",
  );
});
it("requires the exact peeled release tag or a completed run", () => {
  const withTag =
    (sha) =>
    (cmd, ...args) =>
      cmd === "ls-remote" ? sha + "\t" + args.at(-1) : git(cmd);
  expect(() =>
    checkMainPush(url, update, undefined, running, withTag("other")),
  ).toThrow("runs/42");
  expect(() =>
    checkMainPush(url, update, undefined, running, withTag("old")),
  ).not.toThrow();
  expect(() =>
    checkMainPush(
      url,
      update,
      undefined,
      () => '[{"status":"completed"}]',
      git,
    ),
  ).not.toThrow();
});
it.each(["HEAD", "refs/heads/topic"])(
  "rejects %s at the accepted SHA and explains how to push main",
  (source) => {
    const push = () =>
      checkMainPush(url, update.replace(main, source), undefined, running, git);
    expect(push).toThrow(/同一提交.*git push origin main:main/);
  },
);
it.each(["HEAD", main])(
  "rejects a different SHA from %s before checking release status",
  (source) => {
    const query = vi.fn();
    expect(() =>
      checkMainPush(url, `${source} other ${main} old`, undefined, query, git),
    ).toThrow("与本地 main 不一致");
    expect(query).not.toHaveBeenCalled();
  },
);
it("rejects non-fast-forwards and unavailable release status", () => {
  const diverged = (cmd) => {
    if (cmd === "merge-base") throw Error("diverged");
    return git(cmd);
  };
  expect(() =>
    checkMainPush(url, update, undefined, running, diverged),
  ).toThrow("diverged");
  expect(() =>
    checkMainPush(
      url,
      update,
      undefined,
      () => {
        throw Error("offline");
      },
      git,
    ),
  ).toThrow("offline");
});
it("leaves other repositories and feature branches alone", () => {
  const query = vi.fn();
  checkMainPush(
    url,
    update.replaceAll(main, "refs/heads/topic"),
    undefined,
    query,
    query,
  );
  checkMainPush(
    "https://github.com/example/agent-hub",
    update,
    undefined,
    query,
    query,
  );
  expect(query).not.toHaveBeenCalled();
});
