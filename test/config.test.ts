import assert from "node:assert/strict";
import { test } from "node:test";
import { kindState } from "../src/files.ts";
import {
  allSignatures,
  checkConfigPath,
  commandSignature,
  defaultIgnore,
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
    badgeColor: " Purple ",
    ignore: [" .git ", "", 7],
    markers: [{ label: "X", files: ["a.md", ""] }, { files: ["b.md"] }],
    projects: [{ folder: "/Strudel/", path: "~/code/strudel" }, { folder: "", path: "x" }],
    commands: [{ name: "Go", run: "claude", where: "elsewhere", help: 3 }, null],
    terminal: " open -a iTerm {{script}} ",
    worktreePath: "",
  });
  assert.equal(settings.property, "for");
  assert.deepEqual(settings.rules, [{ folder: "A", scope: "path", audience: "ai" }]);
  assert.equal(settings.badgeColor, "purple");
  assert.deepEqual(settings.ignore, [".git"]);
  assert.deepEqual(settings.markers, [{ label: "X", files: ["a.md"], help: "" }]);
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

test("media is switched off by default, through the ignore list", () => {
  const { ignore } = defaultSettings();
  assert.equal(kindState("media", ignore).state, "off");
  assert.equal(kindState("script", ignore).state, "on");
  assert.equal(kindState("document", ignore).state, "on");
  assert.ok(ignore.includes("node_modules"));
});

test("settings saved by version 0.2 keep media off when moved to the single ignore list", () => {
  const old = sanitizeSettings({ alsoFlag: ["document"], ignore: [".git", "*.pyc"] });
  assert.equal(kindState("media", old.ignore).state, "off");
  assert.deepEqual(old.ignore.slice(0, 2), [".git", "*.pyc"]);
  assert.equal("alsoFlag" in old, false);

  const wantedMedia = sanitizeSettings({ alsoFlag: ["document", "media"], ignore: [".git"] });
  assert.deepEqual(wantedMedia.ignore, [".git"]);

  // Once there is no alsoFlag key, the ignore list is taken exactly as written.
  assert.deepEqual(sanitizeSettings({ ignore: [".git"] }).ignore, [".git"]);
  assert.deepEqual(sanitizeSettings({}).ignore, defaultIgnore());
});

test("a built-in marker saved without an explanation gets the built-in one", () => {
  const settings = sanitizeSettings({
    markers: [
      { label: "OKF bundle", files: ["index.md", "log.md"] },
      { label: "Mine", files: ["a.md"] },
      { label: "Agent playbook", files: ["agent-playbook.md"], help: "" },
    ],
  });
  assert.match(settings.markers[0]?.help ?? "", /Open Knowledge Format/);
  assert.equal(settings.markers[1]?.help, "");
  assert.equal(settings.markers[2]?.help, "");
});

test("a badge colour that is not understood falls back to the default", () => {
  assert.equal(sanitizeSettings({ badgeColor: "sparkly" }).badgeColor, "orange");
  assert.equal(sanitizeSettings({ badgeColor: "#3366FF" }).badgeColor, "#3366ff");
  assert.equal(sanitizeSettings({}).badgeColor, "orange");
});

test("checkConfigPath tidies a typed path and adds .md", () => {
  assert.deepEqual(checkConfigPath("  Settings/Audience config ", ".obsidian"), { path: "Settings/Audience config.md" });
  assert.deepEqual(checkConfigPath("/Notes//Config.md", ".obsidian"), { path: "Notes/Config.md" });
  assert.deepEqual(checkConfigPath("Config.MD", ".obsidian"), { path: "Config.md" });
  assert.deepEqual(checkConfigPath("A\\B", ".obsidian"), { path: "A/B.md" });
});

test("checkConfigPath refuses paths that cannot hold a note", () => {
  for (const bad of ["", "   ", ".md", "Folder/", ".hidden/Config", "Folder/.config", ".obsidian/x", "What?", "a: b", "Folder / Note", "[x]"]) {
    assert.ok("error" in checkConfigPath(bad, ".obsidian"), `expected “${bad}” to be refused`);
  }
  assert.ok("error" in checkConfigPath("config/Note", "config"));
});

test("the config note explains the kinds, the badge colour and the markers", () => {
  const settings = defaultSettings();
  settings.ignore.push("*.lock");
  settings.badgeColor = "#3366ff";
  const note = renderConfigNote(settings, "property: audience");
  assert.match(note, /scripts, data files \(except \*\.lock\), databases, documents, archives/);
  assert.match(note, /Switched off: media files\./);
  assert.match(note, /Other ignored names: .*`node_modules`.*`\*\.lock`/);
  assert.doesNotMatch(note, /Other ignored names: .*\*\.png/);
  assert.match(note, /custom colour `#3366ff`/);
  assert.match(note, /\*\*OKF bundle\*\*: .*Open Knowledge Format/);
});
