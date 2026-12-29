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

export function localMachineLabel(local: string, hostname?: string) {
  const name = hostname?.trim().replace(/\.local\.?$/i, "");
  return { label: name ? `${local} · ${name}` : local, name };
}
