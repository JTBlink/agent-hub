import type { Application, Change, Machine } from "./api";
import { machineReady, recipe, updateVersion } from "./catalogView";

export function agentOperation(machine: Machine, app: Application) {
  if (!machineReady(machine)) return;
  const installed = machine.installed[app.id];
  const version = updateVersion(machine, app);
  const installation = recipe(machine, app);
  const action = installed ? "upgrade" : "install";
  if (installed ? !version : !installation) return;
  return {
    app,
    machine,
    current: installed?.version,
    version,
    source:
      installed?.upgrade_download_url ??
      installed?.upgrade_recipe?.download_url ??
      installation?.download_url,
    change: {
      target_id: machine.target.id,
      app_id: app.id,
      action,
    } satisfies Change,
  };
}
