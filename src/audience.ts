// The audience rules. No Obsidian imports here, so this file can be tested on its own.

export type Audience = "human" | "ai" | "both";

export const AUDIENCES: readonly Audience[] = ["human", "ai", "both"];

export interface FolderRule {
  /** A vault path ("Strudel/notes") when scope is "path"; a bare folder name when scope is "name". */
  folder: string;
  /** "path" matches that one folder and everything under it. "name" matches any folder with that name. */
  scope: "path" | "name";
  audience: Audience;
}

export interface Resolution {
  /** null means unsorted. */
  audience: Audience | null;
  source: "property" | "rule" | "none";
  rule?: FolderRule;
  /** The property was set, but to a value the standard does not define. */
  invalid?: string;
}

function parseOne(value: unknown): Audience | null {
  if (typeof value !== "string") return null;
  const cleaned = value.trim().toLowerCase();
  return (AUDIENCES as readonly string[]).includes(cleaned) ? (cleaned as Audience) : null;
}

/** Reads a frontmatter value. Accepts a single value or a list (`[human, ai]` means both). */
export function parseAudience(value: unknown): Audience | null {
  if (!Array.isArray(value)) return parseOne(value);

  const parsed = value.map(parseOne);
  if (parsed.length === 0 || parsed.includes(null)) return null;
  const unique = new Set(parsed);
  if (unique.has("both") || (unique.has("human") && unique.has("ai"))) return "both";
  return parsed[0] ?? null;
}

function trimSlashes(path: string): string {
  return path.trim().replace(/^\/+|\/+$/g, "");
}

/** The rule on the folder closest to the file wins. On a tie, a "path" rule beats a "name" rule. */
export function matchRule(filePath: string, rules: readonly FolderRule[]): FolderRule | null {
  const folders = filePath.split("/").slice(0, -1);
  let best: FolderRule | null = null;
  let bestDepth = 0;

  for (const rule of rules) {
    const target = trimSlashes(rule.folder);
    if (!target) continue;

    let depth = 0;
    if (rule.scope === "path") {
      const parts = target.split("/");
      const matches = parts.length <= folders.length && parts.every((part, i) => part === folders[i]);
      if (matches) depth = parts.length;
    } else {
      const wanted = target.toLowerCase();
      depth = folders.map((folder) => folder.toLowerCase()).lastIndexOf(wanted) + 1;
    }

    const beatsBest = depth > bestDepth || (depth === bestDepth && rule.scope === "path" && best?.scope === "name");
    if (depth > 0 && beatsBest) {
      best = rule;
      bestDepth = depth;
    }
  }
  return best;
}

/**
 * Works out who a file is for.
 * Order: the note's own property, then the closest folder rule, then unsorted.
 */
export function resolveAudience(raw: unknown, filePath: string, rules: readonly FolderRule[]): Resolution {
  const isSet = raw !== undefined && raw !== null && raw !== "";
  if (isSet) {
    const audience = parseAudience(raw);
    if (audience) return { audience, source: "property" };
  }

  const invalid = isSet ? { invalid: describeValue(raw) } : {};
  const rule = matchRule(filePath, rules);
  if (rule) return { audience: rule.audience, source: "rule", rule, ...invalid };
  return { audience: null, source: "none", ...invalid };
}

/** A property value as text, for saying what was not understood. Lists and objects are shown as JSON. */
function describeValue(raw: unknown): string {
  if (typeof raw === "string") return raw;
  if (typeof raw === "number" || typeof raw === "boolean") return String(raw);
  return JSON.stringify(raw) ?? "";
}
