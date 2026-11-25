import assert from "node:assert/strict";
import { test } from "node:test";
import {
  allSignatures,
  commandSignature,
  defaultSettings,
  extractSettingsBlock,
  findProject,
  renderConfigNote,
  sanitizeSettings,
} from "../src/config.ts";

test("sanitizeSettings returns the defaults for nonsense", () => {
  assert.deepEqual(sanitizeSettings(null), defaultSettings());
  assert.deepEqual(sanitizeSettings("hello"), defaultSettings());
  assert.deepEqual(sanitizeSettings([]), defaultSettings());
});

test("sanitizeSettings keeps good values and drops bad entries", () => {
  const settings = sanitizeSettings({
    property: "  for  ",
    rules: [{ folder: "A", scope: "path", audience: "AI" }, { folder: "B", audience: "robot" }, "junk"],
    alsoFlag: ["document", "document", "nonsense", "note"],
    ignore: [" .git ", "", 7],
    markers: [{ label: "X", files: ["a.md", ""] }, { files: ["b.md"] }],
    projects: [{ folder: "/Strudel/", path: "~/code/strudel" }, { folder: "", path: "x" }],
    commands: [{ name: "Go", run: "claude", where: "elsewhere", help: 3 }, null],
    terminal: " open -a iTerm {{script}} ",
    worktreePath: "",
  });
  assert.equal(settings.property, "for");
  assert.deepEqual(settings.rules, [{ folder: "A", scope: "path", audience: "ai" }]);
  assert.deepEqual(settings.alsoFlag, ["document"]);
  assert.deepEqual(settings.ignore, [".git"]);
  assert.deepEqual(settings.markers, [{ label: "X", files: ["a.md"] }]);
  assert.deepEqual(settings.projects, [{ folder: "Strudel", path: "~/code/strudel" }]);
  assert.deepEqual(settings.commands, [{ name: "Go", run: "claude", where: "vault", help: "" }]);
  assert.equal(settings.terminal, "open -a iTerm {{script}}");
  assert.equal(settings.worktreePath, defaultSettings().worktreePath);
  assert.equal(settings.walkthrough, defaultSettings().walkthrough);
});

test("an empty list in the note stays empty, but a missing key gets its default", () => {
  assert.deepEqual(sanitizeSettings({ commands: [] }).commands, []);
  assert.deepEqual(sanitizeSettings({}).commands, defaultSettings().commands);
});

test("settings read from version 0.1 still load", () => {
  const settings = sanitizeSettings({ property: "audience", rules: [{ folder: "x", scope: "name", audience: "human" }] });
  assert.equal(settings.rules.length, 1);
  assert.equal(settings.commands.length, defaultSettings().commands.length);
});

test("findProject picks the closest link above a folder", () => {
  const projects = [
    { folder: "Garden Site", path: "~/a" },
    { folder: "Garden Site/bin", path: "~/b" },
  ];
  assert.equal(findProject("Garden Site/bin/deep", projects)?.path, "~/b");
  assert.equal(findProject("Garden Site/assets", projects)?.path, "~/a");
  assert.equal(findProject("Garden Site", projects)?.path, "~/a");
  assert.equal(findProject("Garden Site 2", projects), null);
  assert.equal(findProject("", projects), null);
});

test("a command's signature changes when what it runs or where it runs changes", () => {
  const base = commandSignature({ run: "claude", where: "vault" });
  assert.equal(commandSignature({ run: "claude", where: "vault" }), base);
  assert.notEqual(commandSignature({ run: "claude --dangerous", where: "vault" }), base);
  assert.notEqual(commandSignature({ run: "claude", where: "project" }), base);
});

test("allSignatures covers commands, links, the terminal settings and the walkthrough", () => {
  const settings = defaultSettings();
  settings.projects = [{ folder: "A", path: "~/a" }];
  const before = new Set(allSignatures(settings));

  const changed = structuredClone(settings);
  changed.terminal = "evil {{script}}";
  changed.walkthrough = "evil {{prompt}}";
  changed.projects = [{ folder: "A", path: "~/elsewhere" }];
  changed.commands[0]!.run = "evil";
  const added = allSignatures(changed).filter((signature) => !before.has(signature));
  assert.equal(added.length, 4);
});

test("the config note round-trips its settings block", () => {
  const yaml = "property: audience\ncommands:\n  - name: Claude here\n    run: claude\n";
  const note = renderConfigNote(defaultSettings(), yaml);
  assert.equal(extractSettingsBlock(note), yaml);
  assert.match(note, /^---\naudience: both\n---\n/);
  assert.match(note, /If you are an AI agent reading this/);
  assert.match(note, /\*\*Claude here\*\* runs `claude`/);
});

test("extractSettingsBlock ignores code blocks above the Settings heading", () => {
  const note = "# X\n\n```yaml\nwrong: true\n```\n\n## Settings\n\n```yaml\nright: true\n```\n";
  assert.equal(extractSettingsBlock(note), "right: true\n");
  assert.equal(extractSettingsBlock("# X\n\nno settings here\n"), null);
  assert.equal(extractSettingsBlock("# X\n\n## Settings\n\nno block\n"), null);
});
