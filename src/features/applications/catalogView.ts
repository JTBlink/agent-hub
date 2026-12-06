import type { Application, Machine } from "./api";

export function recipe(machine: Machine, app: Application) {
  return machine.target.os ? app.recipes[machine.target.os] : undefined;
}

export function updateVersion(machine: Machine, app: Application) {
  const installed = machine.installed[app.id];
  return installed?.available !== installed?.version
    ? installed?.available
    : undefined;
}

export function machineReady(machine: Machine) {
  return machine.target.online && !machine.error && !machine.checking_versions;
}

export function matchesApp(app: Application, query: string, category: string) {
  return `${app.name} ${app.id} ${category}`
    .toLowerCase()
    .includes(query.trim().toLowerCase());
}
