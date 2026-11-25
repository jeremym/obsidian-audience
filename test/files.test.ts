import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ancestorsOf,
  describeKinds,
  extensionOf,
  isIgnored,
  isTextLike,
  kindOf,
  matchMarkers,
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
  assert.equal(shouldFlag({ kind: "script", openable: false }, []), true);
  assert.equal(shouldFlag({ kind: "other", openable: false }, []), true);
  assert.equal(shouldFlag({ kind: "note", openable: false }, []), true);
});

test("files Obsidian can show are flagged only for the kinds asked for", () => {
  assert.equal(shouldFlag({ kind: "document", openable: true }, ["document"]), true);
  assert.equal(shouldFlag({ kind: "media", openable: true }, ["document"]), false);
  assert.equal(shouldFlag({ kind: "note", openable: true }, ["document"]), false);
});

test("isIgnored matches whole names and *.ext patterns, ignoring case", () => {
  const ignore = [".git", "node_modules", "*.pyc", ""];
  assert.equal(isIgnored(".git", ignore), true);
  assert.equal(isIgnored("Node_Modules", ignore), true);
  assert.equal(isIgnored("build.cpython-313.pyc", ignore), true);
  assert.equal(isIgnored("build.py", ignore), false);
  assert.equal(isIgnored(".github", ignore), false);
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
