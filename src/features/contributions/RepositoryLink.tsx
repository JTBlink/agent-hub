import { useRepositoryAction } from "./useRepositoryAction";

export function RepositoryLink({ host, name }: { host: string; name: string }) {
  const repositoryAction = useRepositoryAction();
  const action = repositoryAction(host, name);
  if (!action) return null;
  return (
    <button
      type="button"
      className="app-button-ghost h-6 w-6 shrink-0 p-0 text-muted"
      aria-label={action.label}
      title={action.label}
      onClick={action.onSelect}
    >
      {action.icon}
    </button>
  );
}
