import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as api from "../../lib/tauri";
import { sortTasks, type TaskSort } from "../../lib/taskSort";
export interface TaskSource {
  binding: api.TaskBinding;
  items: api.RepositoryTask[];
  identity: string;
  nextPage: number;
  hasMore: boolean;
  limited: boolean;
  loading: boolean;
  error: api.TaskFailure | null;
}
const emptySources: TaskSource[] = [];

export function useRepositoryTasks(
  bindings: api.TaskBinding[],
  filters: api.TaskFilters,
  refreshKey: number,
  accountRevision: number,
  sort: TaskSort,
) {
  // The search field accepts multiple spellings of the same filters.
  const filterKey = JSON.stringify(filters);
  const query = useMemo(
    () => JSON.parse(filterKey) as api.TaskFilters,
    [filterKey],
  );
  const scopeKey = JSON.stringify([accountRevision, filterKey, bindings]);
  const [result, setResult] = useState({ scopeKey: "", sources: emptySources });
  const sources = result.scopeKey === scopeKey ? result.sources : emptySources;
  const discoveringSources =
    bindings.length > 0 && result.scopeKey !== scopeKey;
  const updateSource = useCallback(
    (id: string, update: (source: TaskSource) => TaskSource) =>
      setResult((previous) =>
        previous.scopeKey !== scopeKey
          ? previous
          : {
              ...previous,
              sources: previous.sources.map((source) =>
                source.binding.id === id ? update(source) : source,
              ),
            },
      ),
    [scopeKey],
  );
  const generation = useRef(0);
  const knownIdentities = useRef(new Map<string, string>());
  const requests = useRef(new Map<string, string>());
  const load = useCallback(
    async (binding: api.TaskBinding, page: number) => {
      if (requests.current.has(binding.id)) return;
      const scope = generation.current;
      const requestId = crypto.randomUUID();
      requests.current.set(binding.id, requestId);
      updateSource(binding.id, (source) => ({
        ...source,
        loading: true,
        error: null,
      }));
      const identityKey = JSON.stringify([accountRevision, binding]);
      try {
        const response = await api.getRepositoryTasks(
          binding.id,
          query,
          page,
          requestId,
        );
        if (scope !== generation.current) return;
        knownIdentities.current.set(identityKey, response.identity);
        updateSource(binding.id, (source) => {
          const items = new Map(
            (page === 1 ? [] : source.items).map((item) => [item.key, item]),
          );
          response.items.forEach((item) => items.set(item.key, item));
          return {
            ...source,
            items: [...items.values()],
            identity: response.identity,
            nextPage: page + 1,
            hasMore: response.has_more,
            limited: response.limited,
            loading: false,
            error: null,
          };
        });
      } catch (error) {
        if (scope !== generation.current) return;
        const failure = api.taskFailure(error);
        const signedOut = failure.kind === "authentication";
        if (signedOut) knownIdentities.current.delete(identityKey);
        updateSource(binding.id, (source) => ({
          ...source,
          items: signedOut || failure.kind === "permission" ? [] : source.items,
          loading: false,
          error: failure,
          identity: signedOut ? "" : source.identity,
        }));
      } finally {
        if (requests.current.get(binding.id) === requestId)
          requests.current.delete(binding.id);
      }
    },
    [accountRevision, query, updateSource],
  );
  useEffect(() => {
    generation.current += 1;
    setResult((previous) => {
      const previousSources =
        previous.scopeKey === scopeKey
          ? new Map(
              previous.sources.map((source) => [source.binding.id, source]),
            )
          : undefined;
      return {
        scopeKey,
        sources: bindings.map((binding) => ({
          binding,
          items: previousSources?.get(binding.id)?.items ?? [],
          identity:
            knownIdentities.current.get(
              JSON.stringify([accountRevision, binding]),
            ) ?? "",
          nextPage: 1,
          hasMore: false,
          limited: false,
          loading: true,
          error: null,
        })),
      };
    });
    bindings.forEach((binding) => void load(binding, 1));
    const active = requests.current;
    return () => {
      generation.current += 1;
      active.forEach(
        (request) => void api.cancelTaskQuery(request).catch(() => {}),
      );
      active.clear();
    };
  }, [accountRevision, bindings, load, refreshKey, scopeKey]);
  const items = useMemo(
    () =>
      sortTasks(
        sources.flatMap((source) => source.items),
        sort,
      ),
    [sources, sort],
  );
  return { sources, items, load, discoveringSources };
}
