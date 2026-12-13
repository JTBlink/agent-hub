function coreScriptKeys(records) {
  const keys = new Map();
  const compiles = new Map();
  const scripts = records.filter(
    (record) => record.coreScriptOutput && record.reference,
  );
  for (const record of scripts) {
    if (record.stamp.startsWith("run-")) continue;
    if (
      (typeof record.source !== "bigint" && !Number.isInteger(record.source)) ||
      record.source === 0
    )
      continue;
    const key = `${record.packageName}:${record.source}:${record.key}`;
    keys.set(record, key);
    const matches = compiles.get(record.reference) ?? new Set();
    matches.add(key);
    compiles.set(record.reference, matches);
  }
  for (const record of scripts) {
    if (!record.stamp.startsWith("run-") || record.dependencies.length !== 1)
      continue;
    // Cargo's run fingerprint has no source path. Its compiled script supplies
    // the source and profile, including for runs targeting another architecture.
    const sources = compiles.get(record.dependencies[0]);
    if (sources?.size === 1)
      keys.set(record, `${record.key}:${sources.values().next().value}`);
  }
  return keys;
}

function retentionKey(record, scriptKeys) {
  if (record.outputs)
    return `${record.packageName}:${record.source}:${record.key}:${record.outputKind}`;
  if (record.script && record.nested && record.packageName === "agent-hub")
    return `${record.packageName}:${record.key}`;
  return scriptKeys.get(record);
}

/** Retire replaced units only when no kept Cargo fingerprint references them. */
export function pruneReferencedUnits(profiles, canRemove, remove) {
  const records = profiles.flat();
  const scriptKeys = coreScriptKeys(records);
  const obsolete = new Map(
    records.flatMap((record) =>
      record.retirement ? [[record, record.retirement]] : [],
    ),
  );
  for (const profile of profiles) {
    const newest = new Map();
    const units = profile
      .filter(({ reference }) => reference)
      .map((record) => ({ record, key: retentionKey(record, scriptKeys) }))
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
      Number(!a.retirement) - Number(!b.retirement) ||
      Number(b.stamp.startsWith("run-")) - Number(a.stamp.startsWith("run-")),
  );
  for (const record of ordered)
    if (!remove(...obsolete.get(record))) return null;
  return obsolete;
}
