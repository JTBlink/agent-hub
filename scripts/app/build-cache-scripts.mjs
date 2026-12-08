/** Keep every project build script still referenced by a Cargo fingerprint. */
export function pruneBuildScripts(profiles, canRemove, remove) {
  const records = profiles.flat();
  const obsolete = new Set();
  for (const profile of profiles) {
    const scripts = profile.filter(
      ({ script, nested, digest }) => script && nested && digest,
    );
    const newest = new Map();
    for (const { key, time } of scripts)
      newest.set(key, Math.max(newest.get(key) ?? -Infinity, time));
    for (const script of scripts)
      if (script.time < newest.get(script.key) && canRemove(script.directory))
        obsolete.add(script);
  }
  const references = new Map();
  for (const script of obsolete) {
    const matches = references.get(script.digest) ?? [];
    matches.push(script);
    references.set(script.digest, matches);
  }

  // Follow run-script → compiled-script links as well as direct references
  // from kept targets, including fingerprints in other architectures.
  const live = records.filter((record) => !obsolete.has(record));
  for (const record of live)
    for (const dependency of record.scriptDependencies)
      for (const script of references.get(dependency) ?? [])
        if (obsolete.delete(script)) live.push(script);

  const ordered = [...obsolete].sort(
    (a, b) =>
      Number(b.stamp.startsWith("run-")) - Number(a.stamp.startsWith("run-")),
  );
  for (const script of ordered) if (!remove(script.directory)) return;
}
