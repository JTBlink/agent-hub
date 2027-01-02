// Only installed by the in-browser product preview. Never dispatch to an installed Core.
import { workspaceChatFixture } from "./workspace-chat-fixture";
const panes = new Map<string, Record<string, unknown>>();
const machine = {
  id: "fixture-1",
  name: "build-01",
  session: "demo",
  state: "connected",
};
const remote = {
  id: "demo",
  name: "demo-web",
  folder: "/demo/web",
  tabs: JSON.parse(
    sessionStorage.getItem("bot-remote-tabs") ?? "[]",
  ) as unknown[],
};
let serial = remote.tabs.length;
export function teamFixture(
  command: string,
  args: Record<string, unknown> = {},
) {
  const ok = (value: unknown) => ({ handled: true, value });
  if (new URLSearchParams(location.search).get("workspace-chat") === "panes") {
    const result = workspaceChatFixture(command, args);
    if (result) return result;
  }
  const storageKey = "agent-team-fixture";
  const target = args.target as Record<string, unknown> | undefined;
  switch (command) {
    case "agent_team_models":
      if (sessionStorage.getItem("model-failure"))
        throw new Error("Catalog unavailable");
      return ok(
        [
          "Astra",
          "Sol",
          "Terra",
          "Luna",
          "Nova",
          "Orion",
          "Long model name for testing truncation in a narrow panel",
        ].map((label, index) => ({
          label,
          model: label.toLowerCase().replaceAll(" ", "-"),
          isDefault: index === 0,
          efforts: ["low", "medium", "high", "xhigh"],
          effort: "low",
          fastTier: index < 2 ? "priority" : null,
        })),
      );
    case "agent_team_probe":
      return ok({
        status: sessionStorage.getItem("agent-probe") ?? "ready",
        inlineImages: sessionStorage.getItem("bot-images") === "enabled",
        canLoad: true,
      });
    case "agent_team_native": {
      const key = "native-" + args.delivery;
      const previous = JSON.parse(sessionStorage.getItem(key) ?? "null");
      if (args.action === "read") return ok(previous ?? { status: "unknown" });
      if (args.action === "start" && previous)
        throw new Error("Duplicate turn");
      if (args.action === "allow" && args.approval !== previous?.request)
        throw new Error("Stale approval");
      const state =
        args.action === "start"
          ? {
              seq: 2,
              status: "permission",
              request: args.delivery,
              detail: "Review sample action",
              contextUsage: { used: 32200, limit: 500000 },
              answer: "Partial reply",
            }
          : {
              seq: 3,
              contextUsage: { used: 33200, limit: 500000 },
              status: args.action === "stop" ? "interrupted" : "done",
              answer:
                args.action === "allow" ? "Approved result" : "Stopped result",
            };
      Object.assign(state, { session: "sample-session" });
      sessionStorage.setItem(key, JSON.stringify(state));
      return ok(state);
    }
    case "agent_team_session":
      return ok(
        JSON.parse(sessionStorage.getItem("agent-session-snapshot") ?? "null"),
      );
    case "agent_team_continue": {
      const record = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
      const messages = record.data.threads[0].messages;
      return ok(messages.at(-2).deliveries[0].target.local.target);
    }
    case "agent_team_reply": {
      const record = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
      for (const thread of record?.data.threads ?? []) {
        for (const message of thread.messages) {
          const row = message.deliveries.find(
            (d: { id: string }) => d.id === args.delivery,
          );
          if (!row) continue;
          if (message.seats) return ok(null);
          if (
            row.machine &&
            sessionStorage.getItem("bot-finished") === row.target?.pane.tab
          )
            return ok({
              closed: true,
              answer: "Saved reply · " + message.body,
            });
          if (row.machine)
            return ok(
              row.turn ? "Verified remote reply · " + message.body : null,
            );
        }
      }
      return ok("Preview · Terminal output");
    }
    case "agent_team_read":
      return ok(JSON.parse(sessionStorage.getItem(storageKey) ?? "null"));
    case "agent_team_save": {
      const record = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
      if ((record?.revision ?? 0) !== args.revision)
        throw new Error("AGENT_TEAM_CONFLICT");
      const revision = Number(args.revision) + 1;
      sessionStorage.setItem(
        storageKey,
        JSON.stringify({ revision, data: args.data }),
      );
      return ok(revision);
    }
    case "herdr_inventory":
      return ok({
        installed: true,
        local_hostname: "studio.local",
        sessions: [],
      });
    case "herdr_machines":
      return ok([machine]);
    case "herdr_remote_snapshot":
      return ok({ machine, spaces: [remote] });
    case "herdr_remote_agent_preview":
      return ok({ argv: ["example"], directory: remote.folder });
    case "herdr_remote_spawn": {
      const address = "t" + ++serial,
        tab = "tab-" + serial;
      remote.tabs.push({
        id: tab,
        name: tab,
        panes: [
          {
            address,
            identity: tab,
            app: (args.request as { agent: { selection: { agent: string } } })
              .agent.selection.agent,
            status: "idle",
          },
        ],
      });
      sessionStorage.setItem("bot-remote-tabs", JSON.stringify(remote.tabs));
      return ok({ status: "created", address, space: remote.id, tab });
    }
    case "herdr_remote_send":
      return ok(true);
    case "herdr_remote_read":
      return ok("Preview · build-01");
    case "herdr_terminal_create":
    case "herdr_remote_attach": {
      const request = args.request as
        | {
            target: { pane_id: string };
            project_id: string;
            worktree_path: string;
          }
        | undefined;
      const pane =
        request?.target.pane_id ?? (args.pane as { address: string }).address;
      const events = args.events as { onmessage: (event: unknown) => void };
      setTimeout(
        () =>
          events.onmessage({
            kind: "output",
            seq: 1,
            data: btoa("Attached to " + pane + "\r\n"),
          }),
        40,
      );
      return ok({
        id: "client-" + pane,
        project_id: request?.project_id ?? "",
        cwd: request?.worktree_path ?? remote.folder,
        exited: false,
      });
    }
    case "herdr_ensure":
      return ok({
        project_id: args.projectId,
        path: args.worktreePath || "/agent-homes/coco",
        target: {
          session: "default",
          workspace_id: args.worktreePath || "/agent-homes/coco",
          pane_id: "hc:t0",
          terminal_id: "shell",
          revision: 1,
        },
      });
    case "herdr_start_agent": {
      const n = ++serial,
        app = (args.input as { kind: string }).kind;
      const dest = {
        ...target,
        pane_id: "hc:t" + n,
        terminal_id: "terminal-" + n,
        revision: n,
        agent_session: { app, identity: String(n) },
      };
      panes.set(dest.pane_id, {
        ...dest,
        tab_id: "tab-" + n,
        cwd: target?.workspace_id,
        agent: app,
        agent_status: "idle",
      });
      return ok({ target: { ...dest, agent_session: null }, warning: null });
    }
    case "herdr_lookup_pane":
      return ok({
        version: "herdr-core",
        pane: panes.get(String(target?.pane_id)),
      });
    case "herdr_snapshot":
      return ok({
        version: "herdr-core",
        panes: [...panes.values()],
        agents: [],
        tabs: [],
        workspaces: [],
      });
    case "herdr_action":
      return ok({ target, output: "Preview · Terminal output" });
    default:
      return { handled: false };
  }
}
