import {
  DEFAULT_HERDR_SESSION,
  getHerdrInventory,
  getHerdrSnapshot,
  ensureHerdrWorkspace,
  startHerdrAgent,
  runHerdrAction,
  embeddedWorkspaceAgent,
  type HerdrTarget,
  type HerdrSnapshot,
} from "@app/herdr";
import {
  defaultTerminalAgent,
  installedTerminalAgents,
} from "../../lib/terminalAgents";
import {
  getAgentLaunchSettings,
  getAgentLaunchPlan,
  submitTerminalAgentPrompt,
  type ToolInfo,
} from "../../lib/tauri";
import {
  createTerminalTab,
  TERMINAL_PANE_LIMIT,
  type TerminalTab,
} from "../../lib/terminalLayout";
import { previewAgentCommand } from "../../lib/previewAgentCommand";
import {
  agentDeliveryTabTitle,
  type AgentDeliveryPlan,
} from "../../lib/agentDelivery";
import type { PreviewAgentRequest } from "../../lib/previewAgentDelivery";
import type { PaneControl } from "./TerminalPane";
import type { PreviewAgentBindingStore } from "./previewAgentBindings";
import { previewFileAgentName } from "./previewAgentFile";

interface Options {
  tabs: () => TerminalTab[];
  update: (change: (tabs: TerminalTab[]) => TerminalTab[]) => void;
  controls: () => Map<string, PaneControl>;
  tools: () => readonly ToolInfo[];
  bindings?: PreviewAgentBindingStore;
}
const sameTarget = (a: HerdrTarget, b: HerdrTarget) =>
  a.session === b.session &&
  a.workspace_id === b.workspace_id &&
  a.pane_id === b.pane_id &&
  a.terminal_id === b.terminal_id;
function refreshed(
  snapshot: HerdrSnapshot,
  target: HerdrTarget,
  path: string,
): HerdrTarget {
  const pane = snapshot.agents.find(
    (pane) =>
      pane.workspace_id === target.workspace_id &&
      pane.pane_id === target.pane_id &&
      pane.terminal_id === target.terminal_id,
  );
  const workspace = snapshot.workspaces.find(
    (space) => space.workspace_id === target.workspace_id,
  );
  if (
    !pane?.agent ||
    (pane.cwd ?? workspace?.directory) !== path ||
    JSON.stringify(pane.agent_session) !== JSON.stringify(target.agent_session)
  )
    throw Error("PREVIEW_AGENT_PANE_CHANGED");
  return {
    ...target,
    revision: pane.revision,
    agent_session: pane.agent_session,
  };
}

/** One page owns one Pane; restored ownership is revalidated and prompts are never replayed. */
export class PreviewAgentRuntime {
  private pending = false;
  // Closing a client or switching checkouts does not close its background Agent.
  // Keep ownership independent of the currently rendered terminal layout.
  private bindings = new Map<string, TerminalTab>();
  private options: Options;
  constructor(options: Options) {
    this.options = options;
    for (const tab of options.bindings?.read() ?? []) this.remember(tab);
    for (const tab of options.tabs()) this.remember(tab);
  }
  private remember(tab: TerminalTab) {
    if (tab.herdrTarget && tab.previewPageId) {
      this.bindings.set(
        JSON.stringify([
          tab.projectId,
          tab.worktreePath,
          tab.previewPageId,
          tab.agent,
        ]),
        tab,
      );
      this.options.bindings?.write([...this.bindings.values()]);
    }
  }
  async deliver(request: PreviewAgentRequest, projectId: string) {
    if (this.pending) throw Error("PREVIEW_AGENT_BUSY");
    this.pending = true;
    try {
      await this.submit(request, projectId);
    } finally {
      this.pending = false;
    }
  }
  private async existing(request: PreviewAgentRequest, projectId: string) {
    const { workspacePath: path, page } = request;
    const pageKey = page.path ? `file:${page.path}` : page.id;
    const scope = (tab: TerminalTab) =>
      tab.projectId === projectId && tab.worktreePath === path;
    const bindings = [...this.options.tabs(), ...this.bindings.values()];
    if (
      bindings.some(
        (tab) =>
          scope(tab) &&
          tab.previewPageId === pageKey &&
          (tab.previewUncertain || tab.previewPending),
      )
    )
      throw Error("PREVIEW_AGENT_UNCERTAIN");
    const bound = bindings.find(
      (tab) =>
        scope(tab) &&
        tab.previewPageId === pageKey &&
        (!request.agentId || tab.agent === request.agentId),
    );
    if (bound) {
      if (bound.previewUncertain || bound.previewPending)
        throw Error("PREVIEW_AGENT_UNCERTAIN");
      return bound;
    }
    if (page.path) {
      const inventory = await getHerdrInventory();
      if (
        inventory.installed &&
        inventory.sessions.some(
          (session) =>
            session.name === DEFAULT_HERDR_SESSION && session.running,
        )
      ) {
        const choices = installedTerminalAgents(this.options.tools());
        const eligible = request.agentId
          ? choices.filter((choice) => choice.id === request.agentId)
          : choices;
        const file = page.path;
        const names = await Promise.all(
          eligible.map(async (choice) => ({
            choice,
            name: await previewFileAgentName(projectId, path, file, choice.id),
          })),
        );
        const legacyName = await previewFileAgentName(projectId, path, file);
        const snapshot = await getHerdrSnapshot(DEFAULT_HERDR_SESSION);
        const match = names.find(({ name }) =>
          snapshot.agents.some((pane) => pane.name === name),
        );
        const pane = match
          ? snapshot.agents.find((pane) => pane.name === match.name)
          : snapshot.agents.find(
              (pane) =>
                pane.name === legacyName &&
                (!request.agentId ||
                  choices.find(
                    ({ id, toolKey }) =>
                      id === pane.agent || toolKey === pane.agent,
                  )?.id === request.agentId),
            );
        if (pane) {
          const workspace = snapshot.workspaces.find(
            (space) => space.workspace_id === pane.workspace_id,
          );
          const choice =
            match?.choice ??
            choices.find(
              ({ id, toolKey }) => id === pane.agent || toolKey === pane.agent,
            );
          if (
            !choice ||
            (pane.agent !== choice.id &&
              pane.agent !== choice.toolKey &&
              !(choice.id === "claude_teams" && pane.agent === "claude")) ||
            (pane.cwd ?? workspace?.directory) !== path
          )
            throw Error("PREVIEW_AGENT_PANE_CHANGED");
          return {
            ...createTerminalTab(projectId, undefined, path, {
              source: "preview",
            }),
            title: agentDeliveryTabTitle(page, choice.label),
            agent: choice.id,
            previewPageId: pageKey,
            herdrTarget: {
              session: DEFAULT_HERDR_SESSION,
              workspace_id: pane.workspace_id,
              pane_id: pane.pane_id,
              terminal_id: pane.terminal_id,
              revision: pane.revision,
              agent_session: pane.agent_session,
            },
          };
        }
      }
    }
    // Reuse a live embedded Agent only when it is unambiguously available and unbound.
    // Shells, development services and scripts are deliberately ineligible.
    const candidates = this.options
      .tabs()
      .filter(
        (tab) =>
          !page.path &&
          scope(tab) &&
          !tab.previewPageId &&
          !tab.scriptPath &&
          !tab.development &&
          tab.panes.length === 1 &&
          (tab.herdrTarget || tab.nativeTask),
      );
    const eligible: TerminalTab[] = [];
    const snapshots = new Map<string, HerdrSnapshot>();
    for (const candidate of candidates) {
      if (candidate.herdrTarget) {
        let snapshot = snapshots.get(candidate.herdrTarget.session);
        if (!snapshot) {
          snapshot = await getHerdrSnapshot(candidate.herdrTarget.session);
          snapshots.set(candidate.herdrTarget.session, snapshot);
        }
        const claimed = this.options
          .tabs()
          .flatMap((tab) =>
            tab.previewPageId &&
            tab.herdrTarget &&
            tab.herdrTarget.session === candidate.herdrTarget?.session
              ? [tab.herdrTarget.terminal_id]
              : [],
          );
        const target = embeddedWorkspaceAgent(
          snapshot,
          candidate.herdrTarget,
          path,
          claimed,
        );
        if (target) {
          const kind = snapshot.agents.find(
            (pane) => pane.terminal_id === target.terminal_id,
          )?.agent;
          const agent = installedTerminalAgents(this.options.tools()).find(
            (agent) => agent.id === kind || agent.toolKey === kind,
          )?.id;
          if (!request.agentId || agent === request.agentId)
            eligible.push({ ...candidate, herdrTarget: target, agent });
        }
      } else if (
        (!request.agentId || candidate.agent === request.agentId) &&
        this.options.controls().has(candidate.panes[0])
      )
        eligible.push(candidate);
    }
    return eligible.length === 1 ? eligible[0] : undefined;
  }
  async preview(
    request: PreviewAgentRequest,
    projectId: string,
  ): Promise<AgentDeliveryPlan> {
    const existing = await this.existing(request, projectId);
    const installed = installedTerminalAgents(this.options.tools());
    const settings = await getAgentLaunchSettings();
    const selected = request.agentId ?? existing?.agent;
    const choice = selected
      ? installed.find((agent) => agent.id === selected)
      : defaultTerminalAgent(installed, settings.document.default_agent);
    if (!choice) throw Error("PREVIEW_AGENT_NOT_INSTALLED");
    const launch = await getAgentLaunchPlan(
      choice.id === "claude_teams" ? "claude" : choice.id,
    );
    const inventory = await getHerdrInventory();
    const native = existing ? !existing.herdrTarget : !inventory.installed;
    const target = existing?.herdrTarget;
    if (target)
      refreshed(
        await getHerdrSnapshot(target.session),
        target,
        request.workspacePath,
      );
    return {
      backend: native ? "native" : "herdr",
      agent: choice.label,
      createsWorkspace: !native && !existing,
      command: previewAgentCommand({
        session: target?.session ?? DEFAULT_HERDR_SESSION,
        pane: target?.pane_id,
        path: request.workspacePath,
        title: agentDeliveryTabTitle(request.page, choice.label),
        prompt: request.prompt,
        launch,
        native,
      }),
    };
  }
  private async submit(request: PreviewAgentRequest, projectId: string) {
    const { workspacePath: path, page, prompt, verify } = request;
    const pageKey = page.path ? `file:${page.path}` : page.id;
    const existing = await this.existing(request, projectId);
    if (existing) {
      await verify();
      this.remember({ ...existing, previewPageId: pageKey });
      if (
        existing.herdrTarget &&
        !this.options.tabs().some((tab) => tab.id === existing.id)
      ) {
        // A fresh client reconnects only on this explicit send, never on restore.
        if (
          this.options
            .tabs()
            .reduce((count, tab) => count + tab.panes.length, 0) >=
          TERMINAL_PANE_LIMIT
        )
          throw Error("PREVIEW_AGENT_LIMIT");
        refreshed(
          await getHerdrSnapshot(existing.herdrTarget.session),
          existing.herdrTarget,
          path,
        );
        await verify();
        this.options.update((tabs) => [...tabs, existing]);
      }
      this.options.update((tabs) =>
        tabs.map((tab) =>
          tab.id === existing.id
            ? {
                ...tab,
                previewPageId: pageKey,
                herdrTarget: existing.herdrTarget,
                agent: existing.agent,
              }
            : tab,
        ),
      );
      await this.send(existing, prompt, path, verify);
      return;
    }
    const settings = await getAgentLaunchSettings();
    const installed = installedTerminalAgents(this.options.tools());
    const choice = request.agentId
      ? installed.find((agent) => agent.id === request.agentId)
      : defaultTerminalAgent(installed, settings.document.default_agent);
    if (!choice) throw Error("PREVIEW_AGENT_NOT_INSTALLED");
    const inventory = await getHerdrInventory();
    await verify();
    if (
      this.options.tabs().reduce((count, tab) => count + tab.panes.length, 0) >=
      TERMINAL_PANE_LIMIT
    )
      throw Error("PREVIEW_AGENT_LIMIT");
    const title = agentDeliveryTabTitle(page, choice.label);
    const tab = {
      ...createTerminalTab(projectId, undefined, path, { source: "preview" }),
      title,
      previewPageId: pageKey,
      agent: choice.id,
      previewPending: true,
    };
    this.options.update((tabs) => [...tabs, tab]);
    let submitted = false;
    try {
      if (inventory.installed) {
        const space = await ensureHerdrWorkspace(
          DEFAULT_HERDR_SESSION,
          projectId,
          path,
        );
        await verify();
        this.requireTab(tab.id);
        this.options.update((tabs) =>
          tabs.map((item) =>
            item.id === tab.id ? { ...item, herdrTarget: space.target } : item,
          ),
        );
        // From this point failure may mean the task was accepted. Preserve the tab and block retries.
        submitted = true;
        this.remember({ ...tab, herdrTarget: space.target });
        const started = await startHerdrAgent(space.target, {
          kind: choice.id === "claude_teams" ? "claude" : choice.id,
          ...(choice.id === "claude_teams" ? { teams: true } : {}),
          name: page.path
            ? await previewFileAgentName(projectId, path, page.path, choice.id)
            : `page-${tab.id.replaceAll("-", "").slice(0, 16)}`,
          direction: "right",
          tab_label: title,
          pane_label: title,
          prompt,
        });
        this.remember({
          ...tab,
          previewPending: false,
          herdrTarget: started.target,
          previewUncertain: !!started.warning,
        });
        this.options.update((tabs) =>
          tabs.map((item) =>
            item.id === tab.id
              ? {
                  ...item,
                  previewPending: false,
                  herdrTarget: started.target,
                  previewUncertain: !!started.warning,
                }
              : item,
          ),
        );
        if (started.warning)
          throw Error(`${started.warning}\nPREVIEW_AGENT_UNCERTAIN`);
      } else {
        await verify();
        this.requireTab(tab.id);
        submitted = true;
        await new Promise<void>((resolve, reject) => {
          let done = false;
          const timer = setTimeout(() => {
            if (!done) {
              done = true;
              reject(Error("PREVIEW_AGENT_UNCERTAIN"));
            }
          }, 30_000);
          const finish = (reason?: unknown) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            if (reason) reject(reason);
            else resolve();
          };
          this.options.update((tabs) =>
            tabs.map((item) =>
              item.id === tab.id
                ? {
                    ...item,
                    previewPending: false,
                    agent: choice.id,
                    nativeTask: {
                      prompt,
                      started: () => finish(),
                      failed: (reason) => finish(reason),
                    },
                  }
                : item,
            ),
          );
        });
      }
    } catch (error) {
      if (submitted) {
        const binding = [...this.bindings.values()].find(
          (item) => item.id === tab.id,
        );
        if (binding) this.remember({ ...binding, previewUncertain: true });
      }
      this.options.update((tabs) =>
        submitted
          ? tabs.map((item) =>
              item.id === tab.id
                ? {
                    ...item,
                    previewUncertain: true,
                    previewPending: !item.herdrTarget && !!item.previewPending,
                  }
                : item,
            )
          : tabs.filter((item) => item.id !== tab.id),
      );
      throw error;
    }
  }
  private requireTab(id: string) {
    if (!this.options.tabs().some((tab) => tab.id === id))
      throw Error("PREVIEW_AGENT_PANE_CHANGED");
  }
  private async send(
    tab: TerminalTab,
    prompt: string,
    path: string,
    verify: () => Promise<void>,
  ) {
    let submitted = false;
    try {
      if (tab.herdrTarget) {
        const snapshot = await getHerdrSnapshot(tab.herdrTarget.session);
        const target = refreshed(snapshot, tab.herdrTarget, path);
        this.requireTab(tab.id);
        if (
          this.options
            .tabs()
            .some(
              (other) =>
                other.id !== tab.id &&
                other.previewPageId &&
                other.herdrTarget &&
                sameTarget(other.herdrTarget, target),
            )
        )
          throw Error("PREVIEW_AGENT_PANE_CHANGED");
        await verify();
        submitted = true;
        await runHerdrAction(target, "prompt", prompt);
      } else {
        const control = this.options.controls().get(tab.panes[0]);
        if (!tab.nativeTask || !control || control.cwd !== path)
          throw Error("PREVIEW_AGENT_PANE_CHANGED");
        await verify();
        submitted = true;
        await submitTerminalAgentPrompt(control.sessionId, prompt);
      }
    } catch (error) {
      // Never silently retry a transport whose final result is unknown.
      if (submitted) {
        this.remember({ ...tab, previewUncertain: true });
        this.options.update((tabs) =>
          tabs.map((item) =>
            item.id === tab.id ? { ...item, previewUncertain: true } : item,
          ),
        );
      }
      throw error;
    }
  }
}
