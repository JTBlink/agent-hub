import { spawnSync } from "node:child_process";

/** Read the Mach-O debug map without buffering the executable's entire symbol table. */
export function readLinkedObjects(binary) {
  if (process.platform !== "darwin") return [];
  const result = spawnSync(
    "/bin/bash",
    [
      "-o",
      "pipefail",
      "-c",
      `/usr/bin/nm -pa -- "$1" | /usr/bin/awk '$5 == "OSO" && /\\.rcgu\\.o$/ { sub(/^.* OSO /, ""); print }'`,
      "linked-objects",
      binary,
    ],
    { encoding: "utf8", timeout: 10000, maxBuffer: 4 * 1024 * 1024 },
  );
  return result.status === 0 ? result.stdout.split("\n") : [];
}
