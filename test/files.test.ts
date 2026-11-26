import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ancestorsOf,
  isInside,
  describeKinds,
  extensionOf,
  formatIgnore,
  isIgnored,
  isTextLike,
  kindOf,
  kindPatterns,
  kindState,
  matchMarkers,
  parseIgnore,
  setKindFlagged,
  shouldFlag,
  summarise,
  type ExtraFile,
} from "../src/files.ts";

const file = (path: string, kind: ExtraFile["kind"]): ExtraFile => ({
  path,
  name: path.slice(path.lastIndexOf("/") + 1),
  folder: path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "",
  kind,
  openable: false,
  size: 1,
  mtime: 1,
});

test("extensionOf lower-cases and treats dotfiles as having no extension", () => {
  assert.equal(extensionOf("Build.PY"), "py");
  assert.equal(extensionOf("archive.tar.gz"), "gz");
  assert.equal(extensionOf(".env"), "");
  assert.equal(extensionOf("Makefile"), "");
});

test("kindOf sorts files into kinds", () => {
  assert.equal(kindOf("build-resume.py"), "script");
  assert.equal(kindOf("archive.sh"), "script");
  assert.equal(kindOf("data.json"), "data");
  assert.equal(kindOf("notes.sqlite"), "database");
  assert.equal(kindOf("Portfolio.pdf"), "document");
  assert.equal(kindOf("photo.png"), "media");
  assert.equal(kindOf("note.md"), "note");
  assert.equal(kindOf("Certificates.p12"), "other");
});

test("anything Obsidian cannot show is flagged, even a note in a hidden folder", () => {
  assert.equal(shouldFlag({ kind: "script", openable: false }), true);
  assert.equal(shouldFlag({ kind: "other", openable: false }), true);
  assert.equal(shouldFlag({ kind: "note", openable: false }), true);
});

test("files Obsidian can show are flagged only for the kinds asked for", () => {
  assert.equal(shouldFlag({ kind: "document", openable: true }), true);
  assert.equal(shouldFlag({ kind: "media", openable: true }), true);
  assert.equal(shouldFlag({ kind: "note", openable: true }), false);
  assert.equal(shouldFlag({ kind: "other", openable: true }), false);
});

test("isIgnored matches whole names and *.ext patterns, ignoring case", () => {
  const ignore = [".git", "node_modules", "*.pyc", ""];
  assert.equal(isIgnored(".git", ignore), true);
  assert.equal(isIgnored("Node_Modules", ignore), true);
  assert.equal(isIgnored("build.cpython-313.pyc", ignore), true);
  assert.equal(isIgnored("build.py", ignore), false);
  assert.equal(isIgnored(".github", ignore), false);
});

test("isInside matches a folder and its sub-folders, not folders that only share a prefix", () => {
  assert.equal(isInside("Garden Site", "Garden Site"), true);
  assert.equal(isInside("Garden Site/bin", "Garden Site"), true);
  assert.equal(isInside("Garden Sites", "Garden Site"), false);
  assert.equal(isInside("Other", "Garden Site"), false);
  assert.equal(isInside("", "Garden Site"), false);
  assert.equal(isInside("Anything/at/all", ""), true);
});

test("ancestorsOf walks up to the vault root", () => {
  assert.deepEqual(ancestorsOf("Garden Site/bin"), ["Garden Site/bin", "Garden Site", ""]);
  assert.deepEqual(ancestorsOf(""), [""]);
});

test("summarise counts each file in its folder and every folder above", () => {
  const summaries = summarise([
    file("Garden Site/bin/build.py", "script"),
    file("Garden Site/bin/archive.sh", "script"),
    file("Garden Site/assets/cv.pdf", "document"),
    file("loose.json", "data"),
  ]);
  assert.equal(summaries.get("Garden Site/bin")?.total, 2);
  assert.equal(summaries.get("Garden Site")?.total, 3);
  assert.deepEqual(summaries.get("Garden Site")?.byKind, { script: 2, document: 1 });
  assert.equal(summaries.get("")?.total, 4);
  assert.equal(summaries.get("Strudel"), undefined);
});

test("describeKinds lists the biggest group first with the right plural", () => {
  assert.equal(describeKinds({ document: 1, script: 2 }), "2 scripts, 1 document");
});

test("matchMarkers needs every file, ignoring case", () => {
  const markers = [
    { label: "OKF bundle", files: ["index.md", "log.md"] },
    { label: "Playbook", files: ["agent-playbook.md"] },
    { label: "Empty", files: [] },
  ];
  assert.deepEqual(matchMarkers(new Set(["index.md", "log.md", "notes.md"]), markers), ["OKF bundle"]);
  assert.deepEqual(matchMarkers(new Set(["index.md"]), markers), []);
  assert.deepEqual(matchMarkers(new Set(["agent-playbook.md", "index.md", "log.md"]), markers), ["OKF bundle", "Playbook"]);
});

test("isTextLike covers scripts, data, plain text and names with no extension", () => {
  assert.equal(isTextLike("build.py"), true);
  assert.equal(isTextLike("data.json"), true);
  assert.equal(isTextLike("notes.txt"), true);
  assert.equal(isTextLike("Makefile"), true);
  assert.equal(isTextLike("cv.pdf"), false);
  assert.equal(isTextLike("notes.sqlite"), false);
  assert.equal(isTextLike("Certificates.p12"), false);
});

test("switching a kind off adds its extensions to the ignore list, and on removes them", () => {
  const start = ["node_modules", "*.pyc"];
  const off = setKindFlagged(start, "database", false);
  assert.deepEqual(off, ["node_modules", "*.pyc", ...kindPatterns("database")]);
  assert.equal(kindState("database", off).state, "off");
  assert.equal(isIgnored("notes.sqlite", off), true);

  const on = setKindFlagged(off, "database", true);
  assert.deepEqual(on, start);
  assert.equal(kindState("database", on).state, "on");
});

test("switching a kind leaves entries the user typed alone, and does not repeat any", () => {
  const typed = ["My Folder", "*.DB", "*.pyc"];
  const off = setKindFlagged(typed, "database", false);
  assert.equal(off.filter((entry) => entry.toLowerCase() === "*.db").length, 1);
  assert.equal(kindState("database", off).state, "off");
  assert.deepEqual(setKindFlagged(off, "database", true), ["My Folder", "*.pyc"]);
});

test("a kind is partly on when only some of its extensions are ignored", () => {
  const state = kindState("data", ["*.lock", "*.JSON", "*.pyc"]);
  assert.equal(state.state, "partial");
  assert.deepEqual(state.ignored, ["*.json", "*.lock"]);
  assert.equal(kindState("script", ["*.pyc"]).state, "on");
});

test("the ignore list is shown with a switched-off kind on one line, and reads back the same", () => {
  const ignore = setKindFlagged(["node_modules", "*.lock"], "archive", false);
  const text = formatIgnore(ignore);
  assert.deepEqual(text.split("\n"), ["node_modules", "*.lock", kindPatterns("archive").join(", ")]);
  assert.deepEqual(parseIgnore(text), ignore);
});

test("parseIgnore accepts lines and commas, and drops blanks and repeats", () => {
  assert.deepEqual(parseIgnore(" .git \n\n*.zip, *.ZIP ,, My Folder\n.git"), [".git", "*.zip", "My Folder"]);
  assert.deepEqual(parseIgnore(""), []);
});
