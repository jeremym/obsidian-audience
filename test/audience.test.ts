import assert from "node:assert/strict";
import { test } from "node:test";
import { matchRule, parseAudience, resolveAudience, type FolderRule } from "../src/audience.ts";

const rules: FolderRule[] = [
  { folder: "for-the-human", scope: "name", audience: "human" },
  { folder: "Strudel", scope: "path", audience: "ai" },
  { folder: "Strudel/shared", scope: "path", audience: "both" },
];

test("parseAudience reads the three values, ignoring case and spaces", () => {
  assert.equal(parseAudience("human"), "human");
  assert.equal(parseAudience(" AI "), "ai");
  assert.equal(parseAudience("Both"), "both");
});

test("parseAudience rejects anything else", () => {
  assert.equal(parseAudience("robot"), null);
  assert.equal(parseAudience(""), null);
  assert.equal(parseAudience(7), null);
  assert.equal(parseAudience(undefined), null);
  assert.equal(parseAudience([]), null);
  assert.equal(parseAudience(["human", "robot"]), null);
});

test("parseAudience treats a list of human and ai as both", () => {
  assert.equal(parseAudience(["human", "ai"]), "both");
  assert.equal(parseAudience(["ai"]), "ai");
});

test("a note's own property beats a folder rule", () => {
  const result = resolveAudience("human", "Strudel/log.md", rules);
  assert.equal(result.audience, "human");
  assert.equal(result.source, "property");
});

test("a folder rule applies when the property is missing", () => {
  const result = resolveAudience(undefined, "Strudel/log.md", rules);
  assert.equal(result.audience, "ai");
  assert.equal(result.source, "rule");
});

test("the closest folder wins", () => {
  assert.equal(matchRule("Strudel/shared/a.md", rules)?.audience, "both");
  assert.equal(matchRule("Strudel/for-the-human/recap.md", rules)?.audience, "human");
  assert.equal(matchRule("Strudel/deep/er/a.md", rules)?.audience, "ai");
});

test("a name rule matches that folder anywhere, in any case", () => {
  assert.equal(matchRule("Stillroom/For-The-Human/x.md", rules)?.audience, "human");
});

test("a path rule does not match a folder that only starts the same", () => {
  assert.equal(matchRule("Strudel Notes/a.md", rules), null);
  assert.equal(matchRule("Other/Strudel/a.md", rules), null);
});

test("on the same folder, a path rule beats a name rule", () => {
  const tied: FolderRule[] = [
    { folder: "inbox", scope: "name", audience: "human" },
    { folder: "inbox", scope: "path", audience: "ai" },
  ];
  assert.equal(matchRule("inbox/a.md", tied)?.audience, "ai");
  assert.equal(matchRule("inbox/a.md", [...tied].reverse())?.audience, "ai");
});

test("no property and no rule means unsorted", () => {
  const result = resolveAudience(undefined, "Garden Site/cv.md", rules);
  assert.equal(result.audience, null);
  assert.equal(result.source, "none");
});

test("an unrecognised value is reported and falls back to the rules", () => {
  const unsorted = resolveAudience("robot", "Garden Site/cv.md", rules);
  assert.equal(unsorted.audience, null);
  assert.equal(unsorted.invalid, "robot");

  const ruled = resolveAudience("robot", "Strudel/log.md", rules);
  assert.equal(ruled.audience, "ai");
  assert.equal(ruled.invalid, "robot");
});

test("files in the vault root have no folder to match", () => {
  assert.equal(matchRule("Welcome.md", rules), null);
});
