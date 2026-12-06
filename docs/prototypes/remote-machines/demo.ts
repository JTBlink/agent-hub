import type { Channel, InvokeArgs } from "@tauri-apps/api/core";
import catalogFixture from "../../../src-tauri/src/core/applications/catalog.json";
import type {
  Application,
  Batch,
  Change,
  InventoryProgress,
  Machine,
  Mode,
  Overview,
} from "../../../src/features/applications/api";

type DemoMachine = Pick<Machine["target"], "id" | "os" | "arch" | "online"> & {
  local?: boolean;
  versions: Record<string, string>;
};

const initialMachines: DemoMachine[] = [
  {
    id: "local",
    local: true,
    os: "macos",
    arch: "aarch64",
    online: true,
    versions: {
      codex: "0.62.0",
      claude_code: "2.0.48",
      "cc-switch": "2.9.0",
      vscode: "1.98.0",
      chrome: "145.0.0",
      "herdr-core": "1.0.0",
      node: "22.19.0",
      python: "3.12.0",
      git: "2.51.0",
      rg: "14.1.0",
    },
  },
  {
    id: "dev-linux",
    os: "linux",
    arch: "x86_64",
    online: true,
    versions: { codex: "0.58.0", opencode: "1.19.6", hermes: "0.21.0" },
  },
  {
    id: "mac-builder",
    os: "macos",
    arch: "aarch64",
    online: true,
    versions: {
      codex: "0.60.1",
      claude_code: "2.0.45",
      opencode: "1.18.26",
      hermes: "0.21.0",
    },
  },
  {
    id: "dev-runner",
    os: "linux",
    arch: "x86_64",
    online: true,
    versions: {
      hermes: "0.21.0",
      node: "22.19.0",
      python: "3.12.0",
      git: "2.51.0",
    },
  },
  {
    id: "win-runner",
    os: "windows",
    arch: "x86_64",
    online: true,
    versions: { opencode: "1.19.6" },
  },
  {
    id: "staging-linux",
    os: "linux",
    arch: "x86_64",
    online: false,
    versions: { codex: "0.58.0", opencode: "1.18.26", hermes: "0.21.0" },
  },
];

const versions: Record<string, string> = {
  codex: "0.62.0",
  claude_code: "2.0.48",
  opencode: "1.19.6",
  hermes: "0.21.0",
  gemini_cli: "1.0.0",
  omp_agent: "1.0.0",
  "cc-switch": "3.0.0",
  vscode: "1.100.0",
  chrome: "145.0.0",
  edge: "145.0.0",
  "herdr-core": "1.0.0",
  node: "22.19.0",
  python: "3.13.0",
  git: "2.51.0",
  rg: "14.1.0",
  uv: "0.8.0",
  curl: "8.15.0",
};

function installedApp(app: Application, machine: DemoMachine, version: string) {
  const path =
    app.mac_bundle && machine.os === "macos"
      ? `/Applications/${app.mac_bundle}.app`
      : app.program && machine.os !== "windows"
        ? `~/.local/bin/${app.program}`
        : null;
  const upgradeRecipe =
    app.id === "codex" && machine.id === "mac-builder"
      ? {
          manager: "brew_cask" as const,
          package: "codex",
          download_url: "https://formulae.brew.sh/cask/codex",
        }
      : machine.os
        ? app.recipes[machine.os]
        : undefined;
  return {
    version,
    path,
    available:
      upgradeRecipe && version !== versions[app.id] ? versions[app.id] : null,
    upgrade_recipe: upgradeRecipe,
    upgrade_download_url: upgradeRecipe?.download_url,
  };
}

function withDownloadSources(apps: Application[]): Application[] {
  return apps.map((app) => ({
    ...app,
    recipes: Object.fromEntries(
      Object.entries(app.recipes).map(([system, recipe]) => {
        const name = recipe.package ?? "";
        const sources = {
          npm: `https://www.npmjs.com/package/${name}`,
          brew: `https://formulae.brew.sh/formula/${name}`,
          brew_cask: `https://formulae.brew.sh/cask/${name}`,
          apt: `https://packages.debian.org/search?keywords=${name}`,
          winget: `https://github.com/microsoft/winget-pkgs/tree/master/manifests/${name.charAt(0).toLowerCase()}/${name.replaceAll(".", "/")}`,
          herdr_core: "https://github.com/herdrdev/herdr-core/releases",
        };
        return [
          system,
          {
            ...recipe,
            download_url: recipe.download_url ?? sources[recipe.manager],
          },
        ];
      }),
    ),
  }));
}

function delay(milliseconds: number) {
  return new Promise<void>((resolve) =>
    window.setTimeout(resolve, milliseconds),
  );
}

export function createDemoIpc() {
  let catalog = withDownloadSources(catalogFixture as Application[]);
  const targets = structuredClone(initialMachines);
  const history: Batch[] = [];
  const simulatedFailures = new Set<string>();

  function overview(session: string): Overview {
    return {
      catalog,
      machines: targets
        .filter(
          (target) =>
            session === "default" || target.local || target.id === "dev-runner",
        )
        .map((target) => ({
          target: {
            id: target.id,
            os: target.os,
            arch: target.arch,
            online: target.online,
            local: Boolean(target.local),
            name: target.local ? "Local" : target.id,
          },
          installed: Object.fromEntries(
            catalog.flatMap((app) => {
              const version = target.versions[app.id];
              return version
                ? [[app.id, installedApp(app, target, version)]]
                : [];
            }),
          ),
          error: null,
        })),
      agent: "Codex",
      remote_error: null,
      sessions: ["default", "hc:development-build-runner"],
    };
  }

  async function readOverview(
    session: string,
    progress?: Channel<InventoryProgress>,
    targetId?: string,
  ) {
    const data = overview(session);
    if (targetId) {
      await delay(240);
      return {
        ...data,
        machines: data.machines.filter(({ target }) => target.id === targetId),
      };
    }
    progress?.onmessage({
      stage: "catalog",
      overview: { ...data, machines: [] },
    });
    const local = data.machines.find(({ target }) => target.local);
    if (local) {
      progress?.onmessage({
        stage: "machine",
        machine: { ...local, checking_versions: true },
      });
      await delay(240);
      progress?.onmessage({ stage: "machine", machine: local });
    }
    for (const machine of data.machines.filter(({ target }) => !target.local)) {
      await delay(90);
      progress?.onmessage({ stage: "machine", machine });
    }
    return data;
  }

  async function execute({
    session,
    changes,
    mode,
  }: {
    session: string;
    changes: Change[];
    mode: Mode;
  }): Promise<Batch> {
    const batch: Batch = {
      id: String(history.length + 1),
      started_at: Date.now(),
      mode,
      session,
      records: changes.map((change) => ({
        change,
        target_name: targets.find((item) => item.id === change.target_id)?.local
          ? "Local"
          : change.target_id,
        app_name:
          catalog.find((item) => item.id === change.app_id)?.name ??
          change.app_id,
        status: "pending",
        details: "",
      })),
    };
    history.unshift(batch);
    for (const record of batch.records) {
      record.status = "running";
      await delay(430);
      const { app_id, target_id } = record.change;
      const target = targets.find((item) => item.id === target_id);
      if (!target?.online) {
        record.status = "failed";
        record.details = "目标机器离线。";
        continue;
      }
      if (
        mode === "direct" &&
        app_id === "codex" &&
        target_id === "win-runner" &&
        !simulatedFailures.has(target_id)
      ) {
        simulatedFailures.add(target_id);
        record.status = "failed";
        record.details = "软件包下载超时。";
        continue;
      }
      const version = versions[app_id] ?? "1.0.0";
      target.versions[app_id] = version;
      const verifiedApp = catalog.find(({ id }) => id === app_id);
      if (verifiedApp)
        record.installed = installedApp(verifiedApp, target, version);
      record.status = "success";
      const app = catalog.find(({ id }) => id === app_id);
      const source = target.os && app?.recipes[target.os]?.download_url;
      record.details =
        mode === "agent"
          ? `Herdr 默认 Agent · Codex · 批次 ${batch.id}\n${source ? `下载地址 · ${source}\n` : ""}目标机版本已核验 · ${version}`
          : `目标机版本已核验 · ${version}`;
    }
    return structuredClone(batch);
  }

  return (command: string, args?: InvokeArgs) => {
    switch (command) {
      case "applications_overview": {
        const { session, progress, targetId } = args as {
          session: string;
          progress?: Channel<InventoryProgress>;
          targetId?: string;
        };
        return readOverview(session, progress, targetId);
      }
      case "applications_history":
        return structuredClone(history);
      case "applications_build_tools": {
        const { session, request } = args as {
          session: string;
          request: { target_id: string };
        };
        const target = targets.find(({ id }) => id === request.target_id);
        if (!target?.online) throw new Error("这台机器当前离线。");
        const batch: Batch = {
          id: String(history.length + 1),
          started_at: Date.now(),
          mode: "agent",
          session,
          records: [
            {
              change: {
                target_id: target.id,
                app_id: "@setup-build-tools",
                action: "install",
              },
              target_name: target.id,
              app_name: "setup-build-tools",
              status: "running",
              details: "",
            },
          ],
        };
        history.unshift(batch);
        return delay(650).then(() => {
          batch.records[0].status = "success";
          batch.records[0].details =
            "模拟：默认 Agent 已检查构建工具，并在所选机器完成编译与链接探针。";
          return structuredClone(batch);
        });
      }
      case "applications_execute":
        return execute(args as Parameters<typeof execute>[0]);
      case "applications_configure": {
        const configuration = args as { catalog: string };
        const draft: unknown = JSON.parse(configuration.catalog);
        if (!Array.isArray(draft) || !draft.length)
          throw new Error("应用目录应为非空 JSON 数组。");
        const entries = draft as Application[];
        for (const app of entries) {
          for (const recipe of Object.values(app.recipes)) {
            if (
              recipe.download_url &&
              !recipe.download_url.startsWith("https://")
            ) {
              throw new Error("下载链接需要使用 HTTPS。");
            }
          }
        }
        catalog = withDownloadSources(entries);
        return catalog;
      }
      default:
        throw new Error(`原型没有实现 ${command}`);
    }
  };
}
