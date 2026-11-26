import assert from "node:assert/strict";
import { test } from "node:test";
import { DARK_TEXT, LIGHT_TEXT, badgeBackground, cssVariableName, parseBadgeColor, parseRgb, readableOn, toHex } from "../src/color.ts";

test("parseBadgeColor accepts preset names and hex colours", () => {
  assert.equal(parseBadgeColor("Subtle"), "subtle");
  assert.equal(parseBadgeColor("#AABBCC"), "#aabbcc");
  assert.equal(parseBadgeColor("#abc"), "#aabbcc");
  assert.equal(parseBadgeColor("red; background: url(x)"), "orange");
  assert.equal(parseBadgeColor(undefined), "orange");
});

test("badgeBackground only ever produces a theme variable or a hex colour", () => {
  assert.equal(badgeBackground("orange"), "var(--color-orange)");
  assert.equal(badgeBackground("accent"), "var(--interactive-accent)");
  assert.equal(badgeBackground("subtle"), "var(--background-modifier-hover)");
  assert.equal(badgeBackground("#3366ff"), "#3366ff");
  assert.equal(badgeBackground("nonsense"), "var(--color-orange)");
});

test("parseRgb reads the forms a browser reports", () => {
  assert.deepEqual(parseRgb("rgb(233, 151, 63)"), [233, 151, 63]);
  assert.deepEqual(parseRgb("rgba(8, 109, 221, 0.5)"), [8, 109, 221]);
  assert.deepEqual(parseRgb("rgb(8 109 221 / 50%)"), [8, 109, 221]);
  assert.deepEqual(parseRgb("#0a0b0c"), [10, 11, 12]);
  assert.equal(parseRgb("transparent"), null);
  assert.equal(toHex([10, 11, 12]), "#0a0b0c");
});

test("readableOn picks dark text on light colours and white text on dark ones", () => {
  assert.equal(readableOn([233, 151, 63]), DARK_TEXT);
  assert.equal(readableOn([224, 222, 113]), DARK_TEXT);
  assert.equal(readableOn([255, 255, 255]), DARK_TEXT);
  assert.equal(readableOn([120, 82, 238]), LIGHT_TEXT);
  assert.equal(readableOn([20, 20, 20]), LIGHT_TEXT);
});

test("cssVariableName finds a single theme variable, and nothing else", () => {
  assert.equal(cssVariableName("var(--color-orange)"), "--color-orange");
  assert.equal(cssVariableName(" var( --interactive-accent ) "), "--interactive-accent");
  assert.equal(cssVariableName("#e9973f"), null);
  assert.equal(cssVariableName("var(--a, red)"), null);
});
