// Local PTYs only. The first belongs to a saved Bot chat, the second is a plain agent.
const path = "~/projects/demo-web";
const workspace_id = "hc:space/demo";
const panes = ["codex", "claude", null].map((agent, index) => ({
  session: "default",
  workspace_id,
  tab_id: "tab-" + index,
  pane_id: "hc:t" + index,
  terminal_id: "hc:viewer-" + index,
  cwd: path,
  revision: 1,
  focused: true,
  agent,
  agent_status: "idle",
  title: ["Review changes", "Independent agent", "Shell"][index],
  agent_session: agent ? { app: agent, identity: "viewer-" + index } : null,
}));
const turns = [
  {
    id: "manual",
    tag: null,
    at: Date.now() - 5000,
    body: "Terminal question",
    status: "done",
    answer: "Terminal reply",
    progress: "",
  },
];
const project_id = "project-0";
const target = panes[0];
const record = {
  revision: 1,
  data: {
    version: 1,
    team: "AutoTeam",
    runs: [],
    rooms: [],
    people: [
      {
        id: "coco",
        name: "Coco",
        tool: "codex",
        team: true,
        role: "",
        skills: [],
        memory: "",
        links: [{ path, projectId: project_id, memory: "" }],
      },
    ],
    threads: [
      {
        owner: "coco",
        projectId: project_id,
        id: "thread",
        title: "Review changes",
        created: 1,
        messages: [
          {
            id: "message",
            body: "Original Bot question",
            at: Date.now() - 10000,
            deliveries: [
              {
                id: "original",
                member: "coco",
                name: "Coco",
                path,
                tool: "codex",
                state: "sent",
                turn: "tag",
                target: {
                  sessionId: "bound",
                  local: { path, project_id, target },
                },
              },
            ],
          },
        ],
      },
    ],
  },
};

export function workspaceChatFixture(
  command: string,
  args: Record<string, unknown>,
) {
  const ok = (value: unknown) => ({ handled: true, value });
  const key = "agent-team-fixture";
  switch (command) {
    case "take_terminal_shortcut":
      return ok(null);
    case "agent_team_read":
      if (!sessionStorage.getItem(key))
        sessionStorage.setItem(key, JSON.stringify(record));
      break;
    case "herdr_snapshot":
      return ok({
        version: "herdr-core",
        panes,
        agents: [],
        tabs: panes.map((p, i) => ({
          workspace_id,
          tab_id: p.tab_id,
          label: ["Coco", "Claude", "Shell"][i],
        })),
        workspaces: [],
      });
    case "herdr_lookup_pane":
      return ok({
        version: "herdr-core",
        pane: panes.find(
          (p) => p.pane_id === (args.target as typeof target).pane_id,
        ),
      });
    case "agent_team_session":
      return ok({
        live: true,
        sessionId: "bound",
        cursor: "bot",
        turns: [
          {
            ...turns[0],
            id: "bound",
            at: Date.now() - 10000,
            tag: "tag",
            body: "",
            answer: "Bot reply",
          },
          ...turns,
        ],
      });
    case "terminal_chat_session":
      return ok({
        live: true,
        sessionId: "standalone",
        cursor: String(turns.length),
        turns,
      });
    case "herdr_action":
      if (args.action === "continue_prompt") {
        turns.push({
          ...turns[0],
          id: "next",
          body: String(args.text),
          answer: "Continued here",
          at: Date.now(),
        });
        window.dispatchEvent(new Event("focus"));
      }
      break;
  }
}
