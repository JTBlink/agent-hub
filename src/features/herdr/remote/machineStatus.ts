const states = [
  "connected",
  "connecting",
  "needs_login",
  "needs_update",
  "unreachable",
];

export function machineStatus(state?: string) {
  return `herdr.remote.states.${state && states.includes(state) ? state : "unknown"}`;
}

export { localMachineLabel } from "../../../lib/machineHostname";
