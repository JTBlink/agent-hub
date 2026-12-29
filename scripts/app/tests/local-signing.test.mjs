import { execFileSync, spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { signLocalApp } from "../local-signing.mjs";

it.runIf(process.platform === "darwin")(
  "keeps the same designated requirement across different local builds",
  () => {
    const root = mkdtempSync(join(tmpdir(), "local signing "));
    try {
      const requirements = ["true", "false"].map((name) => {
        const binary = join(root, name);
        copyFileSync(join("/usr/bin", name), binary);
        signLocalApp(binary, "com.example.test", join(root, "identity"));
        execFileSync("/usr/bin/codesign", ["--verify", "--strict", binary]);
        return spawnSync("/usr/bin/codesign", ["-dr", "-", binary], {
          encoding: "utf8",
        })
          .stdout.split("designated => ")[1]
          ?.trim();
      });
      expect(requirements[0]).toContain(
        'identifier "com.example.test" and certificate leaf',
      );
      expect(requirements[1]).toBe(requirements[0]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
);

it.runIf(process.platform === "darwin")(
  "refuses unsafe or incomplete identities and reuses the same certificate after recovery",
  () => {
    const root = mkdtempSync(join(tmpdir(), "local signing recovery "));
    try {
      const binary = join(root, "app");
      const dir = join(root, "identity");
      const cert = join(dir, "cert");
      const saved = join(root, "saved");
      const sign = () => signLocalApp(binary, "com.example.test", dir);
      copyFileSync("/usr/bin/true", binary);
      sign();
      const original = readFileSync(cert);
      chmodSync(dir, 0o755);
      expect(sign).toThrow(/仅当前用户/);
      chmodSync(dir, 0o700);
      renameSync(cert, saved);
      expect(sign).toThrow(/本地签名失败/);
      renameSync(saved, cert);
      expect(() =>
        signLocalApp(join(root, "missing"), "com.example.test", dir),
      ).toThrow(/本地签名失败/);
      sign();
      expect(readFileSync(cert)).toEqual(original);
      execFileSync("/usr/bin/codesign", ["--verify", "--strict", binary]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
);
