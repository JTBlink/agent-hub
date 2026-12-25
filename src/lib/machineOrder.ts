const names = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

interface NamedMachine {
  id: string;
  name: string;
  local: boolean;
}
export function compareMachineNames(a: NamedMachine, b: NamedMachine) {
  if (a.local !== b.local) return a.local ? -1 : 1;
  return names.compare(a.name, b.name) || a.id.localeCompare(b.id);
}
