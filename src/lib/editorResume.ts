/** Keep one return draft per editor in memory. History holds only its ID. */
export function createEditorResume<T>(key: string) {
  let pending: { id: string; value: T } | null = null;

  const read = (state: unknown): T | null => {
    if (!pending || !state || typeof state !== "object") return null;
    return Reflect.get(state, key) === pending.id ? pending.value : null;
  };

  return {
    remember(value: T) {
      const id = crypto.randomUUID();
      pending = { id, value };
      return id;
    },
    read,
    forget(state: unknown) {
      if (read(state) !== null) pending = null;
    },
  };
}
