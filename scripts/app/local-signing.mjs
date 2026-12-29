import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

function run(command, ...args) {
  try {
    execFileSync(command, args, { stdio: "pipe" });
  } catch (error) {
    // The command line can contain the temporary keychain password.
    throw new Error(
      `本地签名失败 (${command}): ${error.stderr?.toString().trim() || error.code}`,
    );
  }
}

// Publish the pair together. Never rotate an existing identity on a signing error.
function ensureIdentity(dir, name) {
  if (!existsSync(dir)) {
    const stage = mkdtempSync(dir + "-");
    try {
      writeFileSync(
        join(stage, "config"),
        `[req]
distinguished_name=dn
x509_extensions=ext
[dn]
[ext]
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature
extendedKeyUsage=critical,codeSigning
`,
      );
      run(
        "/usr/bin/openssl",
        "req",
        "-config",
        join(stage, "config"),
        "-new",
        "-x509",
        "-newkey",
        "rsa:2048",
        "-nodes",
        "-keyout",
        join(stage, "key"),
        "-out",
        join(stage, "cert"),
        "-days",
        "3650",
        "-subj",
        "/CN=" + name,
      );
      chmodSync(join(stage, "key"), 0o600);
      renameSync(stage, dir);
    } finally {
      rmSync(stage, { recursive: true, force: true });
    }
  }
  const info = lstatSync(dir);
  if (!info.isDirectory() || info.uid !== process.getuid() || info.mode & 0o077)
    throw new Error("本地签名目录必须仅当前用户可访问");
}

// Only local installs use this identity. No system trust or TCC changes.
export function signLocalApp(
  app,
  identifier,
  dir = join(
    homedir(),
    "Library",
    "Application Support",
    identifier,
    "local-signing",
  ),
) {
  const name = "Local " + identifier;
  mkdirSync(join(dir, ".."), { recursive: true, mode: 0o700 });
  ensureIdentity(dir, name);
  const temp = mkdtempSync(join(tmpdir(), "agent-hub-sign-"));
  const keychain = join(temp, "sign.keychain-db");
  const archive = join(temp, "sign.p12");
  const password = randomBytes(24).toString("hex");
  const security = (...args) => run("/usr/bin/security", ...args);
  try {
    run(
      "/usr/bin/openssl",
      "pkcs12",
      "-export",
      "-in",
      join(dir, "cert"),
      "-inkey",
      join(dir, "key"),
      "-out",
      archive,
      "-passout",
      "pass:" + password,
    );
    security("create-keychain", "-p", password, keychain);
    try {
      security(
        "import",
        archive,
        "-k",
        keychain,
        "-P",
        password,
        "-T",
        "/usr/bin/codesign",
      );
      security(
        "set-key-partition-list",
        "-S",
        "apple-tool:,apple:",
        "-s",
        "-k",
        password,
        keychain,
      );
      run(
        "/usr/bin/codesign",
        "--force",
        "--sign",
        name,
        "--keychain",
        keychain,
        "--timestamp=none",
        "--identifier",
        identifier,
        app,
      );
    } finally {
      security("delete-keychain", keychain);
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}
