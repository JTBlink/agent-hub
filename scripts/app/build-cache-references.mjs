function retentionKey(record) {
  if (record.outputs)
    return `${record.packageName}:${record.source}:${record.key}:${record.outputKind}`;
  if (record.script && record.nested && record.packageName === "agent-hub")
    return `${record.packageName}:${record.key}`;
  return undefined;
}

/** Retire replaced units only when no kept Cargo fingerprint references them. */
export function pruneReferencedUnits(profiles, canRemove, remove) {
  const records = profiles.flat();
  const obsolete = new Map();
  for (const profile of profiles) {
    const newest = new Map();
    const units = profile
      .filter(({ reference }) => reference)
      .map((record) => ({ record, key: retentionKey(record) }))
      .filter(({ key }) => key !== undefined);
    for (const {
      record: { time },
      key,
    } of units)
      newest.set(key, Math.max(newest.get(key) ?? -Infinity, time));
    for (const { record, key } of units) {
      const paths = record.outputs ?? [record.directory];
      if (record.time < newest.get(key) && paths.every(canRemove))
        obsolete.set(record, paths);
    }
  }
  const references = new Map();
  for (const record of obsolete.keys()) {
    const matches = references.get(record.reference) ?? [];
    matches.push(record);
    references.set(record.reference, matches);
  }

  // Follow dependencies transitively, including consumers from other profiles.
  const live = records.filter((record) => !obsolete.has(record));
  for (const record of live)
    for (const dependency of record.dependencies)
      for (const target of references.get(dependency) ?? [])
        if (obsolete.delete(target)) live.push(target);

  const ordered = [...obsolete.keys()].sort(
    (a, b) =>
      Number(b.stamp.startsWith("run-")) - Number(a.stamp.startsWith("run-")),
  );
  for (const record of ordered)
    for (const path of obsolete.get(record)) if (!remove(path)) return null;
  return obsolete;
}
