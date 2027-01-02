import { beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { dispatch, plan, updateRun, type Request } from "../dispatch";
import { deliver } from "../runtime";
import { workspace } from "../store";
import { firstBook, defaultOptions, emptyProfile, type Book } from "../model";
import { roster } from "../rooms";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("../runtime", () => ({ deliver: vi.fn() }));
const project = { id: "a", name: "site", path: "/a" };
const t = (key: string) => key;
let saved: Book;
let input: Request;
beforeEach(async () => {
  vi.resetAllMocks();
  saved = firstBook("lead");
  saved.people.push({ ...emptyProfile("peer"), name: "Peer", team: true });
  saved.people.forEach(
    (p) => (p.links = [{ projectId: "a", path: "/a", memory: "test" }]),
  );
  const room = { ...roster("chat", ["coco", "peer"]), replyTo: "mentions" };
  saved.rooms = [room];
  let revision = 1;
  vi.mocked(invoke).mockImplementation(async (cmd, args) => {
    if (cmd === "agent_team_read") return { data: saved, revision };
    if (cmd === "get_projects") return [project];
    const record = args as { data: Book; revision: number };
    if (record.revision !== revision) throw new Error("conflict");
    saved = record.data;
    return ++revision;
  });
  await workspace.load("lead");
  input = {
    project,
    body: "@Coco hi",
    options: defaultOptions,
    owner: room.id,
    room,
    people: [saved.people[0]],
  };
  vi.mocked(deliver).mockImplementation(async (row) => ({
    ...row,
    state: "sent",
  }));
});
it("journals intent before delivery, records once, blocks automatic replay on lost acknowledgement", async () => {
  vi.mocked(deliver).mockImplementationOnce(async (row) => {
    expect(saved.threads[0].messages[0].deliveries[0].state).toBe("sending");
    return { ...row, state: "unknown" };
  });
  await dispatch(input, t);
  await workspace.load("lead");
  expect(() => plan({ ...input, thread: saved.threads[0] }, t)).toThrow(
    "previousContext",
  );
  expect(deliver).toHaveBeenCalledTimes(1);
});
it("rejects stale membership, a changed recipient or an uncommitted dispatch", async () => {
  await expect(
    dispatch({ ...input, room: { ...input.room! } }, t),
  ).rejects.toThrow("changed");
  await expect(dispatch({ ...input, people: saved.people }, t)).rejects.toThrow(
    "badMention",
  );
  vi.mocked(invoke).mockRejectedValueOnce(new Error("conflict"));
  await expect(dispatch(input, t)).rejects.toThrow("conflict");
  expect(deliver).not.toHaveBeenCalled();
});
it("keeps quiet notes local, sends to both seats only on explicit request", async () => {
  await dispatch({ ...input, body: "note", people: [] }, t);
  expect(deliver).not.toHaveBeenCalled();
  await dispatch(
    {
      ...input,
      thread: saved.threads[0],
      body: "@everyone",
      people: saved.people,
    },
    t,
  );
  expect(deliver).toHaveBeenCalledTimes(2);
  expect(saved.threads).toHaveLength(1);
  expect(saved.threads[0].messages[1].deliveries.map((d) => d.member)).toEqual([
    "coco",
    "peer",
  ]);
});
it("returns revisions to the same task with the original evidence and reviewer role", async () => {
  const task = {
    ...input,
    room: undefined,
    owner: "coco",
    task: true,
    people: saved.people,
  };
  await dispatch(task, t);
  expect(vi.mocked(deliver).mock.calls[1][3]).toContain("Read-only review");
  const run = saved.runs[0];
  expect(run.state).toBe("sent");
  await workspace.change((b) =>
    updateRun(b, run.id, { state: "returned", notes: ["fix"] }),
  );
  await dispatch(
    {
      ...task,
      body: "fix",
      revisionOf: saved.runs[0],
      thread: saved.threads[0],
    },
    t,
  );
  expect(saved.runs).toHaveLength(1);
  expect(saved.runs[0]).toMatchObject({
    id: run.id,
    state: "sent",
    notes: ["fix"],
  });
  expect(saved.threads[0].messages).toHaveLength(2);
});

it("starts one terminal with no message and never replays a draft to other seats", async () => {
  const terminal = {
    ...input,
    body: "Terminal",
    terminalOnly: true,
    turn: crypto.randomUUID(),
  };
  expect(() => plan({ ...terminal, people: saved.people }, t)).toThrow();
  await dispatch(terminal, t);
  expect(deliver).toHaveBeenCalledTimes(1);
  expect(vi.mocked(deliver).mock.calls[0][3]).toBe("");
  expect(saved.threads[0].messages[0]).toMatchObject({ terminalOnly: true });
});

it("can send a tagged direct chat without a project and without project notes", async () => {
  const turn = crypto.randomUUID();
  const direct = {
    ...input,
    room: undefined,
    owner: "coco",
    body: "hello",
    turn,
    project: { id: "agent-chat", name: "Chat", path: "" },
  };
  await dispatch(direct, t);
  const prompt = vi.mocked(deliver).mock.calls[0][3];
  expect(prompt).toContain("[AgentHub:" + turn + "]");
  expect(prompt).not.toContain("Project notes");
  expect(saved.threads[0].messages[0].deliveries[0].turn).toBe(turn);
  expect(saved.runs).toEqual([]);
});

it("routes only addressed members through native sessions, retaining quiet group notes", async () => {
  const native = { ...input, native: true };
  const targets = plan(native, t);
  expect(targets.map(({ p }) => p.name)).toEqual(["Coco"]);
  expect(targets[0].prompt).toContain("Group chat:");
  await dispatch({ ...native, body: "note", people: [] }, t);
  expect(saved.threads[0].messages[0].deliveries).toEqual([]);
  expect(deliver).not.toHaveBeenCalled();
});

it("correlates a workflow dispatch to a single Agent team task across retries", async () => {
  const request = {
    ...input,
    room: undefined,
    owner: "coco",
    task: true,
    workflowRequest: crypto.randomUUID(),
  };
  const result = await dispatch(request, t);
  expect(result.task).toBe(request.workflowRequest);
  expect(saved.runs[0].thread).toBe(result.thread);
  await expect(dispatch(request, t)).rejects.toThrow("changed");
  expect(deliver).toHaveBeenCalledTimes(1);
});

const images = [{ id: "image", name: "@everyone.png", png: "private-bytes" }];
it("prepares images once for the addressed bots without journaling files or changing the request suffix", async () => {
  const turn = crypto.randomUUID();
  vi.mocked(invoke).mockResolvedValueOnce({
    attachments: ["/tmp/example image.png"],
  });
  await dispatch(
    { ...input, people: saved.people, body: "@everyone check", images, turn },
    t,
  );
  expect(invoke).toHaveBeenCalledWith("preview_request", {
    request: { kind: "prepare_delivery", text: "", images: ["private-bytes"] },
  });
  expect(deliver).toHaveBeenCalledTimes(2);
  for (const [, , , prompt] of vi.mocked(deliver).mock.calls) {
    expect(prompt.startsWith("[AgentHub:" + turn + "]\n")).toBe(true);
    expect(prompt).toContain('"/tmp/example image.png"');
    expect(prompt.endsWith("Request:\n@everyone check")).toBe(true);
    expect(prompt).not.toContain("@everyone.png");
  }
  expect(JSON.stringify(saved)).not.toMatch(
    /private-bytes|example image|@everyone.png/,
  );
});

it("blocks image delivery to remote or absent recipients before creating files", async () => {
  const peer = {
    ...saved.people[1],
    machine: { session: "demo", name: "server", id: "remote" },
  };
  await expect(
    dispatch({ ...input, people: [saved.people[0], peer], images }, t),
  ).rejects.toThrow("imageLocalOnly");
  await expect(dispatch({ ...input, people: [], images }, t)).rejects.toThrow(
    "imageRecipient",
  );
  await expect(
    dispatch({ ...input, terminalOnly: true, images }, t),
  ).rejects.toThrow("changed");
  expect(invoke).not.toHaveBeenCalledWith("preview_request", expect.anything());
  expect(saved.threads).toEqual([]);
});

it("never submits a partial packet or a prompt exceeding the wire limit after adding paths", async () => {
  vi.mocked(invoke).mockResolvedValueOnce({ attachments: [] });
  await expect(dispatch({ ...input, images }, t)).rejects.toThrow(
    "imageFailed",
  );
  vi.mocked(invoke).mockResolvedValueOnce({ attachments: ["x".repeat(32768)] });
  await expect(dispatch({ ...input, images }, t)).rejects.toThrow("tooLong");
  expect(deliver).not.toHaveBeenCalled();
  expect(saved.threads).toEqual([]);
});

it("resumes a verified workflow attempt only across its own failed continuation", async () => {
  const { prepare, memberTargets } = await import("../workflowAdapter");
  const target = memberTargets(saved, [project]).find(
    (x) => x.member === "coco" && !x.native,
  )!;
  vi.mocked(deliver).mockImplementation(async (row) => ({
    ...row,
    state: "sent",
    target: {
      local: {
        project_id: project.id,
        path: project.path,
        target: {
          session: "default",
          workspace_id: "hc:space/1",
          pane_id: "hc:t7",
          terminal_id: "hc:identity",
          revision: 1,
          agent_session: null,
        },
      },
    },
  }));
  const start = await prepare(target, "start", "first");
  await start.send();
  const next = await prepare(target, "continue", "second", "first");
  await next.send();
  await expect(prepare(target, "retry", "third", "first")).rejects.toThrow();
  const retry = await prepare(target, "retry", "third", "first", ["second"]);
  await retry.send();
  expect(saved.threads).toHaveLength(1);
  expect(saved.threads[0].messages).toHaveLength(3);
  await expect(
    prepare(target, "stale", "fourth", "first", ["second"]),
  ).rejects.toThrow();
  expect(deliver).toHaveBeenCalledTimes(3);
});
