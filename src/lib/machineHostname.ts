export function displayHostname(name: string) {
  return name.trim().replace(/\.local\.?$/i, "");
}

export function localMachineLabel(local: string, hostname?: string) {
  const name = hostname && displayHostname(hostname);
  return { label: name ? `${local} · ${name}` : local, name };
}
