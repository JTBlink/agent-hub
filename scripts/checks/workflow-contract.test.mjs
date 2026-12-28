import { readFileSync } from "node:fs";
import { parse } from "yaml";

import { describe, expect, it } from "vitest";

const readText = (url) => readFileSync(url, "utf8").replaceAll("\r\n", "\n");
const installers = readText(
  new URL("../../.github/workflows/build-installers.yml", import.meta.url),
);
const ci = readText(new URL("../../.github/workflows/ci.yml", import.meta.url));
const sdkCandidate = readText(
  new URL("../../.github/workflows/sdk-candidate.yml", import.meta.url),
);
const sdkRelease = readText(
  new URL("../../.github/workflows/sdk-release.yml", import.meta.url),
);
const pages = readText(
  new URL("../../.github/workflows/deploy-pages.yml", import.meta.url),
);
const desktopIndex = readFileSync(
  new URL("../../index.html", import.meta.url),
  "utf8",
);
const websiteIndex = readFileSync(
  new URL("../../homepage/index.html", import.meta.url),
  "utf8",
);

describe("GitHub Actions workflow contract", () => {
  it("verifies versioned SDK archives before uploading a read-only candidate", () => {
    const workflow = parse(sdkCandidate);
    expect(Object.keys(workflow.on)).toEqual(["workflow_dispatch"]);
    expect(workflow.permissions).toEqual({ contents: "read" });
    const { steps } = workflow.jobs.candidate;
    expect(steps[0].with.ref).toBe("${{ github.sha }}");
    const check = steps.findIndex((step) => step.run?.includes("smoke.mjs"));
    const upload = steps.findIndex((step) =>
      step.uses?.startsWith("actions/upload-artifact@"),
    );
    expect(check).toBeGreaterThan(0);
    expect(steps[check].run).toContain("packages/agent-hub-core/VERSION");
    expect(steps[check].run).toContain("--native");
    expect(steps[check].run).toContain("smoke-registry.mjs");
    expect(upload).toBeGreaterThan(check);
    expect(steps[upload].with["if-no-files-found"]).toBe("error");
  });
  it("gates crates.io publication using a successful candidate for the exact SDK tag commit", () => {
    const { on, permissions, jobs } = parse(sdkRelease);
    expect(on).toEqual({ push: { tags: ["sdk-v*"] } });
    expect(permissions).toEqual({ contents: "read" });
    expect(jobs.verify.permissions).toEqual({
      contents: "read",
      actions: "read",
    });
    const source = jobs.verify.steps.find((step) => step.id === "candidate");
    expect(source.run).toContain('test "$GITHUB_REF_NAME" = "sdk-v$version"');
    expect(source.run).toContain(
      '--event workflow_dispatch --commit "$revision" --status success',
    );
    const download = jobs.verify.steps.find((step) =>
      step.uses?.startsWith("actions/download-artifact@"),
    );
    expect(download.with["run-id"]).toBe(
      "${{ steps.candidate.outputs.run_id }}",
    );
    expect(
      jobs.verify.steps.some((step) =>
        step.run?.includes("verify-release.mjs"),
      ),
    ).toBe(true);
    expect(jobs.publish.needs).toBe("verify");
    expect(jobs.publish.environment).toBe("sdk-release");
    expect(jobs.publish.permissions).toEqual({ contents: "read" });
    const publish = jobs.publish.steps.find((step) =>
      step.run?.includes("publish-registry.mjs"),
    );
    expect(publish.env).toEqual({
      CARGO_REGISTRY_TOKEN: "${{ secrets.CARGO_REGISTRY_TOKEN }}",
    });
    expect(jobs.publish.steps.at(-1).run).toContain("GIT_ALLOW_PROTOCOL=none");
    expect(parse(installers).on.push.tags).toEqual(["v*"]);
  });
  it("isolates different revisions of main without canceling active installer runs", () => {
    const workflow = parse(installers);
    const group = (
      sha,
      event_name = "workflow_dispatch",
      ref = "refs/heads/main",
    ) =>
      workflow.concurrency.group.replace(
        /\$\{\{ github\.(event_name|sha|ref) \}\}/g,
        (_, key) => ({ sha, event_name, ref })[key],
      );
    expect(group("first-revision")).not.toBe(group("fixed-revision"));
    expect(group("fixed-revision")).toBe(
      group("fixed-revision", "workflow_dispatch", "refs/tags/v0.1.5"),
    );
    expect(group("fixed-revision", "push")).not.toBe(group("fixed-revision"));
    expect(workflow.concurrency["cancel-in-progress"]).toBe(false);
    expect(workflow.jobs.preflight.steps[0].with.ref).toBe("${{ github.sha }}");
  });

  it("requires the exact commit's installer candidate before tag builds", () => {
    const preflight = installers.match(
      /\n  preflight:[\s\S]*?(?=\n  quality:)/,
    )?.[0];
    expect(preflight).toContain("actions: read");
    const gate = preflight.match(
      /- name: Require a successful candidate[\s\S]*?(?=\n      - name:)/,
    )?.[0];
    expect(gate).toContain("github.event_name == 'push'");
    expect(gate).toContain("startsWith(github.ref, 'refs/tags/v')");
    expect(gate).toContain(
      'node scripts/release/check-release-candidate.mjs "$GITHUB_REF_NAME"',
    );
    expect(gate).toContain("GH_TOKEN: ${{ github.token }}");
  });

  it("runs native tests before installer compilation and keeps tag runs isolated", () => {
    const build = installers.match(/\n  build:[\s\S]*?(?=\n  package:)/)?.[0];
    expect(build.indexOf("- name: Run application core tests")).toBeLessThan(
      build.indexOf("- name: Build unsigned or non-macOS installers"),
    );
    expect(build).toContain(
      "cargo test --manifest-path src-tauri/Cargo.toml --locked",
    );
    expect(installers).toContain(
      "group: installers-${{ github.event_name }}-${{ github.sha }}",
    );
    for (const workflow of [installers, ci]) {
      expect(workflow).toContain(
        "save-if: ${{ github.ref == format('refs/heads/{0}', github.event.repository.default_branch) }}",
      );
    }
  });

  it.each([
    ["Build Installers", installers],
    ["Deploy website", pages],
  ])("triggers %s only manually or on version tag pushes", (_, workflow) => {
    const triggers = workflow.match(/^on:\n([\s\S]*?)(?=\n\S)/m)?.[1];
    expect(triggers).toBeDefined();
    const events = [...triggers.matchAll(/^ {2}(\w+):/gm)].map(
      (match) => match[1],
    );
    expect(events.sort()).toEqual(["push", "workflow_dispatch"]);
    expect(triggers).toMatch(/push:\n {4}tags:\n {6}- "v\*"/);
    expect(triggers).not.toMatch(
      /branches(?:-ignore)?:|tags-ignore:|paths(?:-ignore)?:/,
    );
  });

  it("runs the required PR check against the event commit with read-only permissions", () => {
    const { on, permissions, jobs } = parse(ci);
    expect(on).toEqual({
      pull_request: {
        branches: ["main"],
        types: ["opened", "reopened", "synchronize", "edited"],
      },
      push: { branches: ["main"] },
      workflow_dispatch: null,
    });
    expect(permissions).toEqual({ contents: "read" });
    expect(jobs.quality.permissions).toBeUndefined();
    expect(jobs.quality.name).toBe("Frontend and Rust checks");
    expect(jobs.quality.if).toBeUndefined();
    expect(jobs.quality.steps[0].with).toEqual({
      ref: "${{ github.sha }}",
      "persist-credentials": false,
    });
  });

  it("reports only actual release CI conclusions on the tested commit", () => {
    const { jobs } = parse(ci);
    const report = jobs["report-release-ci"];
    expect(report.needs).toBe("quality");
    expect(report.if).toContain("github.event_name == 'workflow_dispatch'");
    expect(report.if).toContain("refs/heads/automation/desktop-v");
    expect(report.if).toContain(
      "needs.quality.result == 'success' || needs.quality.result == 'failure'",
    );
    expect(report.permissions).toEqual({ statuses: "write" });
    expect(report.steps).toHaveLength(1);
    const [step] = report.steps;
    expect(step.env.RESULT).toBe("${{ needs.quality.result }}");
    expect(step.run).toContain('state="$RESULT"');
    expect(step.run).toContain('context="' + jobs.quality.name + '"');
    expect(step.run).toContain("statuses/$GITHUB_SHA");
    expect(step.run).toContain("actions/runs/$GITHUB_RUN_ID");
  });

  it("writes completion only after a successful main push and isolates push runs by SHA", () => {
    const { jobs, concurrency } = parse(ci);
    expect(concurrency.group).toContain(
      "github.event_name == 'push' && github.sha",
    );
    expect(concurrency["cancel-in-progress"]).toBe(
      "${{ github.event_name != 'push' }}",
    );
    const completion = jobs["complete-issues"];
    expect(completion.needs).toBe("quality");
    expect(completion.if).toBe(
      "${{ github.event_name == 'push' && github.ref == 'refs/heads/main' && !github.event.deleted && !github.event.forced }}",
    );
    expect(completion.permissions).toEqual({
      contents: "read",
      issues: "write",
      "pull-requests": "read",
    });
    expect(completion.steps[0].with).toEqual({
      ref: "${{ github.sha }}",
      "persist-credentials": false,
    });
    expect(completion.steps.at(-1).run).toBe(
      "node scripts/github/issue-metadata.mjs",
    );
  });

  it("records the checked-out candidate only for same-repository PR CI", () => {
    const { jobs } = parse(ci);
    const steps = jobs.quality.steps;
    const candidate = steps.find((step) => step.id === "pr-candidate");
    const record = steps.at(-1);
    expect(candidate.if).toBe(
      "${{ github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository }}",
    );
    expect(candidate.run).toContain("git rev-parse HEAD");
    expect(record.if).toBe("${{ steps.pr-candidate.outputs.sha != '' }}");
    expect(record.with.name).toBe(
      "agent-hub-pr-${{ github.event.pull_request.number }}-attempt-${{ github.run_attempt }}-candidate-${{ steps.pr-candidate.outputs.sha }}",
    );
    expect(record.with["if-no-files-found"]).toBe("error");
  });

  it("keeps the desktop and GitHub Pages entrypoints separate", () => {
    expect(desktopIndex).toContain('<div id="root"></div>');
    expect(desktopIndex).toContain(
      '<script type="module" src="/src/main.tsx"></script>',
    );
    expect(websiteIndex).not.toContain('src="/src/main.tsx"');
    expect(websiteIndex).toContain("__APP_VERSION__");
    expect(pages).toContain("npm run homepage:build -- _site/index.html");
  });

  it("publishes the offline content's documentation site beside the product homepage", () => {
    expect(pages).toContain("npm ci");
    expect(pages).toContain("node-version: 22");
    expect(pages).toContain("npm run docs:check");
    expect(pages).toContain("npm run docs:build");
    expect(pages.indexOf("npm ci")).toBeLessThan(
      pages.indexOf("npm run docs:build"),
    );
    expect(pages.indexOf("npm run docs:build")).toBeLessThan(
      pages.indexOf("actions/upload-pages-artifact"),
    );
    expect(websiteIndex).toContain('href="docs/zh/"');
  });

  it("uses official actions backed by the Node.js 24 runtime", () => {
    for (const workflow of [installers, ci]) {
      expect(workflow).not.toContain("actions/checkout@v4");
      expect(workflow).not.toContain("actions/setup-node@v4");
    }
    expect(installers).toContain("actions/checkout@v5");
    expect(installers).toContain("actions/setup-node@v5");
    expect(ci).toContain("actions/checkout@v5");
    expect(ci).toContain("actions/setup-node@v5");
  });

  it("supports manual and v-tag installer builds", () => {
    expect(installers).toContain("workflow_dispatch:");
    expect(installers).toMatch(/tags:\n\s+- "v\*"/);
    expect(installers).toContain("ref: ${{ github.sha }}");
    expect(installers).not.toContain("inputs.ref");
    expect(installers).toContain(
      '[[ "$GITHUB_REF" == refs/tags/v* ]] || exit 1',
    );
    expect(installers).not.toContain("VERSION_REF=");
  });

  it("resolves a requested ref once and builds the same immutable commit", () => {
    expect(installers).toContain(
      "resolved_sha: ${{ steps.resolve_ref.outputs.sha }}",
    );
    expect(installers).toContain('echo "sha=$(git rev-parse HEAD)"');
    expect(
      installers.match(
        /ref: \$\{\{ needs\.preflight\.outputs\.resolved_sha \}\}/g,
      ),
    ).toHaveLength(3);
  });

  it.each([
    ["windows-latest", "--bundles nsis", ".exe", ".exe"],
    ["macos-15-intel", "--target universal-apple-darwin", ".dmg", ".dmg"],
    ["ubuntu-24.04", "--bundles appimage,deb", ".AppImage", ".deb"],
  ])(
    "builds the documented installers on %s",
    (runner, args, first, second) => {
      expect(installers).toContain(`os: ${runner}`);
      expect(installers).toContain(args);
      expect(installers).toContain(`*${first}`);
      expect(installers).toContain(`*${second}`);
    },
  );

  it("checks both macOS architectures in the packaged application", () => {
    for (const arch of ["arm64", "x86_64"]) {
      expect(installers).toContain(
        `lipo "$app_path/Contents/MacOS/agent-hub" -verify_arch ${arch}`,
      );
    }
  });

  it("allows more time only for the macOS universal installer build", () => {
    const build = parse(installers).jobs.build;
    expect(build["timeout-minutes"]).toBe("${{ matrix.timeout_minutes }}");
    expect(
      Object.fromEntries(
        build.strategy.matrix.include.map(({ os, timeout_minutes }) => [
          os,
          timeout_minutes,
        ]),
      ),
    ).toEqual({
      "windows-latest": 60,
      "macos-15-intel": 105,
      "ubuntu-24.04": 60,
    });
  });

  it("routes installer builds through the shared Node orchestrator", () => {
    expect(installers).toContain(
      "run: npm run app:build -- ${{ matrix.tauri_args }}",
    );
    expect(installers).not.toContain("run: npm run tauri build --");
  });

  it("isolates production Apple secrets from manual builds", () => {
    expect(installers).toContain(
      "if: (github.event_name == 'workflow_dispatch' && inputs.publish != true) || runner.os != 'macOS' || vars.ENABLE_APPLE_SIGNING != 'true'",
    );
    expect(installers).toContain(
      "if: (github.event_name == 'push' || inputs.publish == true) && startsWith(github.ref, 'refs/tags/v') && runner.os == 'macOS' && vars.ENABLE_APPLE_SIGNING == 'true'",
    );
    expect(installers).not.toMatch(/^\s+APPLE_RELEASE_SIGNING:/m);
    expect(installers).toContain(
      "name: Validate Apple signing and notarization configuration",
    );
  });

  it("documents optional Windows signing behind a tag-only switch", () => {
    expect(installers).toContain("vars.ENABLE_WINDOWS_SIGNING == 'true'");
    expect(installers).toContain("name: Sign Windows installers");
    expect(installers).toContain("signtool.exe");
    expect(installers).toContain("WINDOWS_CERTIFICATE_PASSWORD");
    expect(installers).toContain(
      "if: (github.event_name == 'push' || inputs.publish == true) && startsWith(github.ref, 'refs/tags/v') && runner.os == 'Windows' && vars.ENABLE_WINDOWS_SIGNING == 'true'",
    );
  });

  it("runs the current application core and package smoke checks", () => {
    expect(installers).toContain("name: Run application core tests");
    expect(installers).toContain(
      "cargo test --manifest-path src-tauri/Cargo.toml",
    );
    expect(installers).not.toContain("--test agent_configs");
    expect(installers).toContain("agent-hub --smoke");
    expect(installers).toContain("--smoke");
  });

  it.each([ci, installers])(
    "validates the versioned Rust library package",
    (workflow) => {
      const checks = parse(workflow).jobs.quality.steps.find(
        (step) => step["working-directory"] === "packages/agent-hub-core",
      );
      expect(checks?.run).toContain("cargo test --locked");
      expect(checks?.run).toContain("cargo package --locked");
    },
  );

  it("captures the Windows GUI smoke exit code explicitly", () => {
    expect(installers).toContain(
      '$smoke = Start-Process -FilePath $executable -ArgumentList "--smoke" -Wait -PassThru',
    );
    expect(installers).toContain(
      'if ($smoke.ExitCode -ne 0) { throw "Installed AgentHub package smoke checks failed (exit code $($smoke.ExitCode))" }',
    );
    expect(installers).not.toContain(
      "& $executable --smoke\n          if ($LASTEXITCODE -ne 0)",
    );
  });

  it("uses the configured macOS app bundle for installation and notarization", () => {
    const config = JSON.parse(
      readText(new URL("../../src-tauri/tauri.conf.json", import.meta.url)),
    );
    const bundle = `${config.productName}.app`;
    expect(installers).toContain(`app_path="$RUNNER_TEMP/${bundle}"`);
    expect(installers).toContain(`ditto "$mount_point/${bundle}" "$app_path"`);
    expect(installers).toContain(
      `app="src-tauri/target/universal-apple-darwin/release/bundle/macos/${bundle}"`,
    );
  });

  it("validates notarization only for signed tag builds", () => {
    expect(installers).toContain("name: Verify macOS notarization");
    expect(installers).toContain("xcrun stapler validate");
    expect(installers).toContain("spctl --assess --type execute");
    const notarization = installers.match(
      /- name: Verify macOS notarization[\s\S]*?(?=\n      - name:|\n  package:)/,
    )?.[0];
    expect(notarization).toContain("github.event_name == 'push'");
    expect(notarization).toContain("startsWith(github.ref, 'refs/tags/v')");
    expect(notarization).toContain("vars.ENABLE_APPLE_SIGNING == 'true'");
  });

  it("assembles complete artifacts before publishing tag releases", () => {
    expect(installers).toContain(
      'run: npm run release:assemble -- release-assets "$BUILD_REF"',
    );
    expect(installers).toContain(
      "run: npm run release:verify -- release-assets",
    );
    expect(installers).toContain("name: agent-hub-${{ matrix.artifact }}");
    expect(installers).toContain(
      "if: (github.event_name == 'push' || inputs.publish == true) && startsWith(github.ref, 'refs/tags/v')",
    );
    expect(installers).toContain("needs: [preflight, build]");
    expect(installers).toContain("contents: write");
    expect(installers).not.toContain("publish_release:");
    expect(installers).not.toContain("inputs.release_tag");
    expect(installers).toContain(
      "tag_name: ${{ needs.preflight.outputs.release_tag }}",
    );
    expect(installers).toContain(
      "name: AgentHub ${{ needs.preflight.outputs.release_tag }}",
    );
    expect(installers).toContain(
      "target_commitish: ${{ needs.preflight.outputs.resolved_sha }}",
    );
    expect(installers).toContain("generate_release_notes: false");
    expect(installers).toContain("release-assets/CHANGELOG.md");
    expect(installers).toContain("retention-days: 1");
    expect(installers).toContain("release-assets/SHA256SUMS");
    expect(installers).toContain("npm run release:verify -- release-assets");
    for (const extension of ["exe", "dmg", "AppImage", "deb"]) {
      expect(installers).toContain(`release-assets/*.${extension}`);
    }
  });

  it("does not ask the release action to update an existing release", () => {
    expect(installers).toContain(
      "name: Check whether GitHub Release already exists",
    );
    expect(installers).toContain("gh api --silent");
    expect(installers).toContain(
      "steps.existing_release.outputs.exists != 'true'",
    );
  });

  it("requires explicit publication for a dispatched tag", () => {
    expect(parse(installers).on.workflow_dispatch.inputs.publish.default).toBe(
      false,
    );
    for (const productionCondition of installers.matchAll(
      /^\s*if: .*startsWith\(github\.ref, 'refs\/tags\/v'\).*$/gm,
    )) {
      expect(productionCondition[0]).toContain(
        "(github.event_name == 'push' || inputs.publish == true) && startsWith(github.ref, 'refs/tags/v')",
      );
    }
  });

  it("keeps the full quality gate for tag and manual runs", () => {
    for (const command of [
      "npm run format:check",
      "npm run lint",
      "npm run test",
      "npm run build",
      "cargo fmt",
      "cargo clippy",
      "cargo test",
    ]) {
      expect(ci).toContain(command);
    }
  });

  it("keeps production publishing behind immutable preflight output", () => {
    expect(installers).toContain(
      "resolved_sha: ${{ steps.resolve_ref.outputs.sha }}",
    );
    expect(installers).toContain(
      "ref: ${{ needs.preflight.outputs.resolved_sha }}",
    );
    expect(installers).toContain("fail_on_unmatched_files: true");
    expect(installers).toContain("contents: write");
  });
});

describe("native preview cloud validation", () => {
  it("tests actual views on three standard runners at the fixed revision without publishing", () => {
    const source = readText(
      new URL("../../.github/workflows/native-preview.yml", import.meta.url),
    );
    const workflow = parse(source);
    expect(Object.keys(workflow.on)).toEqual(["workflow_dispatch"]);
    expect(workflow.permissions).toEqual({ contents: "read" });
    const job = workflow.jobs.native;
    expect(job.strategy.matrix.os).toEqual([
      "macos-latest",
      "windows-latest",
      "ubuntu-24.04",
    ]);
    expect(job.strategy["fail-fast"]).toBe(false);
    const rustCache = job.steps.find(
      (step) => step.uses === "Swatinem/rust-cache@v2",
    );
    expect(rustCache.with["cache-on-failure"]).toBe(true);
    expect(rustCache.with["save-if"]).toContain(
      "github.event.repository.default_branch",
    );
    expect(job.steps[0].with.ref).toBe("${{ github.sha }}");
    expect(source).toContain("--locked --all-targets -- -D warnings");
    expect(source).toContain(
      "--locked --test native_preview_runtime -- --ignored",
    );
    expect(source).toContain("xvfb-run --auto-servernum");
    const nativeChecks = job.steps.filter((step) =>
      step.name.startsWith("Verify actual"),
    );
    expect(nativeChecks).toHaveLength(2);
    for (const step of nativeChecks) {
      expect(step.if).toContain("!cancelled()");
      expect(step.if).toContain("steps.adapters.outcome == 'success'");
      expect(step["continue-on-error"]).toBeUndefined();
    }
    const windowsClipboard = job.steps.find(
      (step) => step.name === "Check Windows file clipboard",
    );
    const linuxClipboard = job.steps.find(
      (step) => step.name === "Check Linux file clipboard",
    );
    const clipboardCheck = "--locked --test native_file_clipboard -- --ignored";
    expect(windowsClipboard.if).toContain("runner.os == 'Windows'");
    expect(windowsClipboard.run).toContain(clipboardCheck);
    expect(linuxClipboard.if).toContain("runner.os == 'Linux'");
    expect(linuxClipboard.env.GDK_BACKEND).toBe("x11");
    expect(linuxClipboard.run).toMatch(/^xvfb-run --auto-servernum /);
    expect(linuxClipboard.run).toContain(clipboardCheck);
    expect(source).not.toMatch(
      /contents: write|secrets\.|upload-artifact|release create/,
    );
  });
});
