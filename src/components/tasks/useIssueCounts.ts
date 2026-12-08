import { useEffect, useState } from "react";
import {
  cancelTaskQuery,
  getRepositoryIssueCounts,
  type IssueCounts,
  type TaskBinding,
  type TaskFilters,
} from "../../lib/taskBrowserApi";

export function useIssueCounts(
  bindings: TaskBinding[],
  filters: TaskFilters,
  refreshKey: number,
  accountRevision: number,
  visible: boolean,
) {
  // State changes and pagination share the same counts.
  const filterKey = JSON.stringify({ ...filters, state: "all" });
  const scopeKey = JSON.stringify([filterKey, bindings, accountRevision]);
  const [result, setResult] = useState<{
    scopeKey: string;
    counts?: IssueCounts;
  }>();

  useEffect(() => {
    if (!visible || filters.kind !== "issue" || bindings.length === 0) return;
    const query: TaskFilters = JSON.parse(filterKey);
    const active = new Set<string>();
    let disposed = false;
    const requests = bindings.map(({ id }) => {
      const requestId = crypto.randomUUID();
      active.add(requestId);
      return getRepositoryIssueCounts(id, query, requestId).finally(() =>
        active.delete(requestId),
      );
    });
    void Promise.all(requests)
      .then((counts) => {
        if (disposed) return;
        setResult({
          scopeKey,
          counts: counts.reduce(
            (sum, item) => ({
              open: sum.open + item.open,
              closed: sum.closed + item.closed,
            }),
            { open: 0, closed: 0 },
          ),
        });
      })
      .catch(() => {
        if (!disposed) setResult({ scopeKey });
      });
    return () => {
      disposed = true;
      active.forEach((id) => void cancelTaskQuery(id).catch(() => {}));
    };
  }, [bindings, filterKey, filters.kind, refreshKey, scopeKey, visible]);

  return result?.scopeKey === scopeKey ? result.counts : undefined;
}
