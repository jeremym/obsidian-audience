import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  abbreviateHome,
  buildScript,
  buildWindowsScript,
  defaultBranch,
  expandHome,
  fillTemplate,
  isGitFolder,
  matchPreset,
  presetsFor,
  powershellQuote,
  windowsPathQuote,
  TERMINAL_PRESETS,
  isValidBranch,
  kebab,
  shellQuote,
} from "../src/launch-core.ts";

/** Runs a generated script the way a terminal would, with a shell that exits at once in place of the user's. */
/**
 * Stands in for the user's shell: runs a command given with -lc, as the script asks it to,
 * and otherwise exits at once instead of leaving an interactive shell open.
 */
const FAKE_SHELL = (() => {
  const path = join(mkdtempSync(join(tmpdir(), "audience-shell-")), "fake-shell");
  writeFileSync(path, '#!/bin/sh\nif [ "$1" = "-lc" ]; then exec /bin/sh -c "$2"; fi\nexit 0\n', { mode: 0o700 });
  return path;
})();

function runScript(script: string): string {
  const path = join(mkdtempSync(join(tmpdir(), "audience-test-")), "launch.command");
  writeFileSync(path, script, { mode: 0o700 });
  const output = execFileSync(path, { encoding: "utf8", env: { ...process.env, SHELL: FAKE_SHELL } });
  assert.equal(existsSync(path), false, "the script should delete itself");
  return output;
}

test("shellQuote keeps awkward values as one literal word", () => {
  const awkward = "it's a $HOME `whoami` \"x\" ; rm -rf /";
  const output = execFileSync("/bin/sh", ["-c", `printf %s ${shellQuote(awkward)}`], { encoding: "utf8" });
  assert.equal(output, awkward);
});

test("fillTemplate fills known names, blanks unknown ones, and quotes when asked", () => {
  assert.equal(fillTemplate("claude {{ file }}", { file: "a b.py" }, true), "claude 'a b.py'");
  assert.equal(fillTemplate("{{project}}.worktrees/{{branch}}", { project: "/p/app", branch: "ai/x" }, false), "/p/app.worktrees/ai/x");
  assert.equal(fillTemplate("x {{nope}}", {}, true), "x ''");
});

test("home folder paths expand and shorten", () => {
  assert.equal(expandHome("~/code/app", "/Users/me"), "/Users/me/code/app");
  assert.equal(expandHome("/opt/app", "/Users/me"), "/opt/app");
  assert.equal(abbreviateHome("/Users/me/code/app", "/Users/me"), "~/code/app");
  assert.equal(abbreviateHome("/Users/meadow/app", "/Users/me"), "/Users/meadow/app");
});

test("branch names are checked before they reach git", () => {
  assert.equal(isValidBranch(defaultBranch(new Date(2026, 10, 25, 13, 5))), true);
  assert.equal(defaultBranch(new Date(2026, 10, 25, 13, 5)), "ai/2026-11-25-1305");
  assert.equal(isValidBranch("-b evil"), false);
  assert.equal(isValidBranch("--force"), false);
  assert.equal(isValidBranch("a..b"), false);
  assert.equal(isValidBranch("has space"), false);
  assert.equal(isValidBranch("x; rm -rf /"), false);
});

test("kebab turns a vault folder name into a likely project folder name", () => {
  assert.equal(kebab("Garden Site"), "garden-site");
  assert.equal(kebab("  Art With A History! "), "art-with-a-history");
});

test("the script runs the command in the chosen folder", () => {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "audience it's here ")));
  const output = runScript(buildScript({ cwd: folder, run: "pwd; echo ran-ok", title: "Test" }));
  assert.match(output, /Audience: Test/);
  assert.ok(output.includes(`${folder}\nran-ok`));
});

test("the script stops before running the command when the folder is missing", () => {
  const output = runScript(buildScript({ cwd: "/definitely/not/here", run: "echo SHOULD-NOT-RUN", title: "Test" }));
  assert.match(output, /could not open the folder/);
  assert.doesNotMatch(output, /SHOULD-NOT-RUN/);
});

test("the script makes a worktree on a new branch and runs the command inside it", () => {
  const project = realpathSync(mkdtempSync(join(tmpdir(), "audience-repo-")));
  const git = (...args: string[]): string => execFileSync("git", ["-C", project, ...args], { encoding: "utf8" });
  git("init", "-q", "-b", "main");
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-q", "--allow-empty", "-m", "start");

  const worktree = `${project}.worktrees/ai/try-1`;
  const output = runScript(
    buildScript({ cwd: project, run: "pwd; git branch --show-current", title: "Test", worktree: { project, path: worktree, branch: "ai/try-1" } }),
  );
  assert.ok(output.includes(`${worktree}\nai/try-1`), output);
  assert.match(git("worktree", "list"), /ai\/try-1/);
});

test("the script stops when the worktree cannot be made", () => {
  const notARepo = realpathSync(mkdtempSync(join(tmpdir(), "audience-plain-")));
  const output = runScript(
    buildScript({
      cwd: notARepo,
      run: "echo SHOULD-NOT-RUN",
      title: "Test",
      worktree: { project: notARepo, path: `${notARepo}.worktrees/x`, branch: "x" },
    }),
  );
  assert.match(output, /could not create the worktree/);
  assert.doesNotMatch(output, /SHOULD-NOT-RUN/);
});

test("isGitFolder finds .git in the folder or any folder above it", () => {
  const has = (...paths: string[]) => (path: string) => paths.includes(path);
  assert.equal(isGitFolder("/Users/me/code/app", has("/Users/me/code/app/.git")), true);
  assert.equal(isGitFolder("/Users/me/code/app/src", has("/Users/me/code/app/.git")), true);
  assert.equal(isGitFolder("/Users/me/code/app/", has("/Users/me/code/app/.git")), true);
  assert.equal(isGitFolder("/Users/me/garden-site", has("/Users/me/code/app/.git")), false);
  assert.equal(isGitFolder("/Users/me/garden-site", has()), false);
});

test("isGitFolder agrees with git on real folders", () => {
  const plain = realpathSync(mkdtempSync(join(tmpdir(), "audience-plain-")));
  assert.equal(isGitFolder(plain, existsSync), false);
  const repo = realpathSync(mkdtempSync(join(tmpdir(), "audience-repo-")));
  execFileSync("git", ["init", "-q", repo]);
  assert.equal(isGitFolder(repo, existsSync), true);
  assert.equal(isGitFolder(join(repo, "missing/child"), existsSync), true);
});

test("every terminal preset passes the script path, and names are unique per platform", () => {
  for (const preset of TERMINAL_PRESETS) {
    assert.ok(preset.template.includes("{{script}}"), preset.name);
    assert.ok(preset.platform === "darwin" ? preset.app : preset.binary, preset.name);
  }
  for (const platform of ["darwin", "linux"]) {
    const names = presetsFor(platform).map((preset) => preset.name);
    assert.equal(new Set(names).size, names.length);
  }
});

test("the default terminal is one of the presets, so an empty setting shows as picked", () => {
  assert.equal(matchPreset("", "darwin")?.name, "Terminal");
  assert.equal(matchPreset("", "linux")?.name, "Default terminal");
  assert.equal(matchPreset("open -a Ghostty {{script}}", "darwin")?.name, "Ghostty");
  assert.equal(matchPreset("my-own-terminal {{script}}", "darwin"), null);
});

test("powershellQuote doubles single quotes and leaves everything else literal", () => {
  assert.equal(powershellQuote("it's $HOME `x`"), "'it''s $HOME `x`'");
  assert.equal(windowsPathQuote("C:\\Users\\First Last\\a.ps1"), '"C:\\Users\\First Last\\a.ps1"');
});

test("the Windows script deletes itself, moves to the folder and runs the command", () => {
  const script = buildWindowsScript({ cwd: "C:\\Users\\me\\it's here", run: "claude", title: "Claude here" });
  assert.ok(script.startsWith("\uFEFF"), "starts with a byte order mark so PowerShell 5.1 reads UTF-8");
  const lines = script.slice(1).split("\r\n");
  assert.match(lines[1] ?? "", /^Remove-Item -LiteralPath \$PSCommandPath/);
  assert.ok(lines.some((line) => line.includes("Set-Location -LiteralPath 'C:\\Users\\me\\it''s here'")));
  assert.equal(lines.at(-2), "claude");
});

test("the Windows script makes the worktree before moving into it, and stops if git fails", () => {
  const script = buildWindowsScript({
    cwd: "C:\\code\\app",
    run: "claude",
    title: "Test",
    worktree: { project: "C:\\code\\app", path: "C:\\code\\app.worktrees/ai/x", branch: "ai/x" },
  });
  const add = script.indexOf("git worktree add -b 'ai/x' 'C:\\code\\app.worktrees/ai/x'");
  const check = script.indexOf("if ($LASTEXITCODE -ne 0)");
  const enter = script.indexOf("Set-Location -LiteralPath 'C:\\code\\app.worktrees/ai/x'");
  assert.ok(add > 0 && check > add && enter > check);
});

test("Windows presets run the script with PowerShell and keep the window open", () => {
  const presets = presetsFor("win32");
  assert.ok(presets.length >= 2);
  for (const preset of presets) assert.match(preset.template, /-NoExit .*-File \{\{script\}\}/);
  assert.equal(matchPreset("", "win32")?.name, "PowerShell window");
});

test("isGitFolder understands Windows paths", () => {
  const has = (...paths: string[]) => (path: string) => paths.includes(path);
  assert.equal(isGitFolder("C:\\code\\app\\src", has("C:/code/app/.git")), true);
  assert.equal(isGitFolder("C:\\notes\\job", has("C:/code/app/.git")), false);
});
