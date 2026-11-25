// The settings, their defaults, and the config note that holds them.
// No Obsidian imports here, so this file can be tested on its own.

import { AUDIENCES, type Audience, type FolderRule } from "./audience.ts";
import { DEFAULT_BADGE_COLOR, isHexColor, parseBadgeColor } from "./color.ts";
import {
  DEFAULT_OFF_KINDS,
  FLAGGABLE_KINDS,
  KIND_LABEL,
  kindPatterns,
  kindState,
  setKindFlagged,
  type Marker,
} from "./files.ts";

export type Where = "vault" | "project" | "worktree";

export const WHERES: readonly Where[] = ["vault", "project", "worktree"];

export const WHERE_LABEL: Record<Where, string> = {
  vault: "In the vault folder",
  project: "In the linked project folder",
  worktree: "In a new worktree of the project",
};

export interface LaunchCommand {
  /** The text on the button. */
  name: string;
  /** The command line. May use {{folder}}, {{project}}, {{vault}} and {{file}}. */
  run: string;
  where: Where;
  /** Plain-language explanation shown to the user. */
  help: string;
}

export interface ProjectLink {
  /** Vault folder. It covers every folder beneath it too. */
  folder: string;
  /** Folder on disk. May start with "~". */
  path: string;
}

export interface AudienceSettings {
  property: string;
  rules: FolderRule[];
  /** Colour of the “!” badge: a preset name such as "orange", or "#rrggbb". */
  badgeColor: string;
  /**
   * Names and "*.ext" patterns to skip. This one list decides what is not flagged:
   * a kind of file is switched off by listing all of its extensions here.
   */
  ignore: string[];
  markers: Marker[];
  projects: ProjectLink[];
  projectsRoot: string;
  commands: LaunchCommand[];
  terminal: string;
  worktreePath: string;
  walkthrough: string;
}

export const DEFAULT_PROPERTY = "audience";
export const DEFAULT_CONFIG_PATH = "Audience config.md";

/** Names skipped out of the box: version control, rubbish bins and folders of downloaded code. */
const DEFAULT_IGNORED_NAMES = [".git", ".trash", ".DS_Store", "node_modules", "__pycache__", ".venv", "venv", "*.pyc"];

export function defaultIgnore(): string[] {
  return DEFAULT_OFF_KINDS.reduce<string[]>((list, kind) => setKindFlagged(list, kind, false), [...DEFAULT_IGNORED_NAMES]);
}

export function defaultMarkers(): Marker[] {
  return [
    {
      label: "OKF bundle",
      files: ["index.md", "log.md"],
      help:
        "This folder follows the Open Knowledge Format (OKF), a way of laying out notes so an AI can find its way " +
        "around: index.md is a map of the folder and log.md records what changed.",
    },
    {
      label: "Agent playbook",
      files: ["agent-playbook.md"],
      help: "This folder has an agent-playbook.md: a note that tells an AI how to work in this folder.",
    },
  ];
}

export function defaultSettings(): AudienceSettings {
  return {
    property: DEFAULT_PROPERTY,
    rules: [{ folder: "for-the-human", scope: "name", audience: "human" }],
    badgeColor: DEFAULT_BADGE_COLOR,
    ignore: defaultIgnore(),
    markers: defaultMarkers(),
    projects: [],
    projectsRoot: "",
    commands: [
      {
        name: "Claude here",
        run: "claude",
        where: "vault",
        help: "Starts Claude Code in this vault folder, so it can read and edit the notes and files stored here.",
      },
      {
        name: "Claude in project",
        run: "claude",
        where: "project",
        help: "Starts Claude Code in the project folder linked to this vault folder: the real code on disk.",
      },
      {
        name: "Claude in new worktree",
        run: "claude",
        where: "worktree",
        help:
          "Makes a new worktree (a separate working copy of the project on its own branch) and starts Claude Code " +
          "there, so its changes stay apart from your main copy until you merge them.",
      },
      {
        name: "Codex in project",
        run: "codex",
        where: "project",
        help: "Starts Codex in the project folder linked to this vault folder.",
      },
    ],
    terminal: "",
    worktreePath: "{{project}}.worktrees/{{branch}}",
    walkthrough: "claude {{prompt}}",
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function listOf<T>(value: unknown, convert: (item: unknown) => T | null): T[] {
  if (!Array.isArray(value)) return [];
  return value.map(convert).filter((item): item is T => item !== null);
}

function toRule(item: unknown): FolderRule | null {
  if (!isRecord(item)) return null;
  const audience = text(item.audience).trim().toLowerCase() as Audience;
  if (!AUDIENCES.includes(audience)) return null;
  return { folder: text(item.folder), scope: item.scope === "name" ? "name" : "path", audience };
}

function toMarker(item: unknown): Marker | null {
  if (!isRecord(item)) return null;
  const label = text(item.label).trim();
  const files = listOf(item.files, (file) => text(file).trim() || null);
  if (!label) return null;
  // A marker saved before explanations existed gets the built-in one, if it is a built-in marker.
  const builtIn = defaultMarkers().find((marker) => marker.label === label)?.help ?? "";
  return { label, files, help: "help" in item ? text(item.help) : builtIn };
}

function toProject(item: unknown): ProjectLink | null {
  if (!isRecord(item)) return null;
  const folder = text(item.folder).trim().replace(/^\/+|\/+$/g, "");
  const path = text(item.path).trim();
  return folder && path ? { folder, path } : null;
}

function toCommand(item: unknown): LaunchCommand | null {
  if (!isRecord(item)) return null;
  const where = WHERES.includes(item.where as Where) ? (item.where as Where) : "vault";
  return { name: text(item.name), run: text(item.run), where, help: text(item.help) };
}

function toIgnore(raw: Record<string, unknown>): string[] {
  if (!("ignore" in raw)) return defaultIgnore();
  let ignore = listOf(raw.ignore, (entry) => text(entry).trim() || null);
  // Up to version 0.2 a separate "alsoFlag" list said which kinds to flag, and media was left out of it by default.
  // Now a kind is off when its extensions are on this list, so carry that one choice across.
  if (Array.isArray(raw.alsoFlag)) {
    for (const kind of DEFAULT_OFF_KINDS) {
      if (!raw.alsoFlag.includes(kind)) ignore = setKindFlagged(ignore, kind, false);
    }
  }
  return ignore;
}

/**
 * Turns anything read from disk into valid settings.
 * A missing key gets its default. A present key is cleaned, with bad entries dropped.
 */
export function sanitizeSettings(raw: unknown): AudienceSettings {
  const defaults = defaultSettings();
  if (!isRecord(raw)) return defaults;
  const has = (key: string): boolean => key in raw;

  return {
    property: text(raw.property).trim() || defaults.property,
    rules: has("rules") ? listOf(raw.rules, toRule) : defaults.rules,
    badgeColor: parseBadgeColor(raw.badgeColor),
    ignore: toIgnore(raw),
    markers: has("markers") ? listOf(raw.markers, toMarker) : defaults.markers,
    projects: has("projects") ? listOf(raw.projects, toProject) : defaults.projects,
    projectsRoot: text(raw.projectsRoot).trim(),
    commands: has("commands") ? listOf(raw.commands, toCommand) : defaults.commands,
    terminal: text(raw.terminal).trim(),
    worktreePath: text(raw.worktreePath).trim() || defaults.worktreePath,
    walkthrough: text(raw.walkthrough).trim() || defaults.walkthrough,
  };
}

/** The project linked to a folder, or to the closest folder above it. */
export function findProject(folder: string, projects: readonly ProjectLink[]): ProjectLink | null {
  let best: ProjectLink | null = null;
  for (const link of projects) {
    const covers = folder === link.folder || folder.startsWith(`${link.folder}/`);
    if (covers && (!best || link.folder.length > best.folder.length)) best = link;
  }
  return best;
}

/**
 * Checks a path typed for the config note and tidies it.
 * Returns the vault path to use, or a plain message saying what is wrong.
 */
export function checkConfigPath(input: string, configDir = ".obsidian"): { path: string } | { error: string } {
  let path = input
    .trim()
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .replace(/^\//, "");
  if (path.toLowerCase().endsWith(".md")) path = path.slice(0, -3);
  path = path.trimEnd();
  if (!path) return { error: "Type a name for the note." };
  if (path.endsWith("/")) return { error: "That is a folder. Add a name for the note after it." };

  const segments = path.split("/");
  if (segments.some((segment) => segment.trim() !== segment || segment === "")) {
    return { error: "A folder or note name cannot start or end with a space." };
  }
  if (segments[0] === configDir || segments.some((segment) => segment.startsWith("."))) {
    return { error: "Obsidian hides names that start with a dot, so the note cannot go there." };
  }
  if (/[:*?"<>|#^[\]]/.test(path)) {
    return { error: 'A note name cannot contain any of these: : * ? " < > | # ^ [ ]' };
  }
  return { path: `${path}.md` };
}

// --- Approval -------------------------------------------------------------
// Anything that decides what gets run, and where, has a signature. The plugin
// only runs something whose signature the user has approved inside Obsidian.
// Approvals are stored outside the vault's notes, so editing the config note
// cannot approve anything.

export function commandSignature(command: Pick<LaunchCommand, "run" | "where">): string {
  return `command\n${command.where}\n${command.run}`;
}

export function projectSignature(link: ProjectLink): string {
  return `project\n${link.folder}\n${link.path}`;
}

export function environmentSignature(settings: Pick<AudienceSettings, "terminal" | "worktreePath">): string {
  return `environment\n${settings.terminal}\n${settings.worktreePath}`;
}

export function walkthroughSignature(settings: Pick<AudienceSettings, "walkthrough">): string {
  return commandSignature({ run: settings.walkthrough, where: "vault" });
}

export function allSignatures(settings: AudienceSettings): string[] {
  return [
    environmentSignature(settings),
    walkthroughSignature(settings),
    ...settings.commands.map(commandSignature),
    ...settings.projects.map(projectSignature),
  ];
}

// --- The config note ------------------------------------------------------

const SETTINGS_HEADING = "## Settings";

/** The YAML inside the first fenced block under "## Settings", or null if there is none. */
export function extractSettingsBlock(note: string): string | null {
  const heading = note.indexOf(`\n${SETTINGS_HEADING}`);
  if (heading === -1) return null;
  const match = /^```ya?ml[^\n]*\n([\s\S]*?)^```[ \t]*$/m.exec(note.slice(heading));
  return match?.[1] ?? null;
}

function code(value: string): string {
  return `\`${value.replace(/`/g, "'")}\``;
}

function bullets(lines: string[], empty: string): string {
  return lines.length > 0 ? lines.map((line) => `- ${line}`).join("\n") : `- ${empty}`;
}

const AUDIENCE_PHRASE: Record<Audience, string> = {
  human: "for the human",
  ai: "for the AI",
  both: "for both",
};

function describeSetup(settings: AudienceSettings): string {
  const rules = settings.rules.map((rule) =>
    rule.scope === "name"
      ? `Any folder named ${code(rule.folder)} is ${AUDIENCE_PHRASE[rule.audience]}.`
      : `The folder ${code(rule.folder)} is ${AUDIENCE_PHRASE[rule.audience]}.`,
  );
  const flagged: string[] = [];
  const notFlagged: string[] = [];
  const coveredByKinds = new Set<string>();
  for (const kind of FLAGGABLE_KINDS) {
    const { state, ignored } = kindState(kind, settings.ignore);
    if (state === "off") {
      notFlagged.push(KIND_LABEL[kind].many);
      for (const pattern of kindPatterns(kind)) coveredByKinds.add(pattern);
    } else {
      flagged.push(state === "on" ? KIND_LABEL[kind].many : `${KIND_LABEL[kind].many} (except ${ignored.join(", ")})`);
    }
  }
  const otherIgnored = settings.ignore.filter((entry) => !coveredByKinds.has(entry.trim().toLowerCase()));
  const badge = isHexColor(settings.badgeColor) ? `the custom colour ${code(settings.badgeColor)}` : code(settings.badgeColor);
  const markers = settings.markers.map((marker) =>
    `**${marker.label}**: a folder that contains ${marker.files.map(code).join(" and ") || "(no files listed yet)"}. ${marker.help}`.trim(),
  );
  const projects = settings.projects.map((link) => `${code(link.folder)} is linked to ${code(link.path)}.`);
  const commands = settings.commands.map(
    (command) =>
      `**${command.name || "(no name)"}** runs ${code(command.run)}. ${WHERE_LABEL[command.where]}. ${command.help}`.trim(),
  );

  return [
    `**Audience property:** ${code(settings.property)}. Its values are \`human\`, \`ai\` and \`both\`.`,
    "",
    `**Folder rules (${rules.length}):**`,
    bullets(rules, "None."),
    "",
    `**Files that get a “!” badge:** ${flagged.join(", ") || "none of the usual kinds"}, ` +
      "and any other file Obsidian cannot show.",
    `Switched off: ${notFlagged.join(", ") || "nothing"}.`,
    `Other ignored names: ${otherIgnored.map(code).join(", ") || "none"}.`,
    `The badge colour is ${badge}.`,
    "",
    `**Folder labels (${markers.length}):**`,
    bullets(markers, "None."),
    "",
    `**Linked projects (${projects.length}):**`,
    bullets(projects, "None yet."),
    settings.projectsRoot ? `New links are guessed from ${code(settings.projectsRoot)}.` : "",
    "",
    `**Commands (${commands.length}):**`,
    bullets(commands, "None."),
    "",
    `**Terminal:** ${settings.terminal ? code(settings.terminal) : "automatic (the system’s normal terminal app)"}.`,
    `**New worktrees go to:** ${code(settings.worktreePath)}.`,
    `**Walkthrough command:** ${code(settings.walkthrough)}.`,
  ]
    .filter((line, index, all) => !(line === "" && all[index - 1] === ""))
    .join("\n");
}

const REFERENCE = `| Setting | What it does |
|---|---|
| \`property\` | The name of the property at the top of a note that says who the note is for. |
| \`rules\` | Folder rules. Each has \`folder\`, \`scope\` (\`path\` for one exact folder, \`name\` for any folder with that name) and \`audience\` (\`human\`, \`ai\` or \`both\`). A note's own property always wins. |
| \`badgeColor\` | The colour of the “!” badge. One of \`orange\`, \`yellow\`, \`red\`, \`green\`, \`blue\`, \`purple\`, \`pink\`, \`accent\` (the theme's accent colour), \`subtle\` (grey), or a custom colour written as \`"#rrggbb"\`. |
| \`ignore\` | The one list that decides what is not flagged. A file or folder name skips everything with that name. \`*.ext\` skips every file with that extension. A whole kind of file (scripts, data files, databases, documents, archives, media) is switched off by listing all of its extensions here, which is what the switches in Settings → Audience do. |
| \`markers\` | Labels for folders. Each has a \`label\`, a list of \`files\` and a \`help\` sentence explaining the label; a folder containing all of the files gets the label. |
| \`projects\` | Links from a vault \`folder\` to a real project \`path\` on disk. A link covers the folders beneath it. |
| \`projectsRoot\` | Optional. The folder where projects usually live, used to guess the path when linking. |
| \`commands\` | The buttons that start an AI. Each has \`name\`, \`run\` (the command line), \`where\` (\`vault\`, \`project\` or \`worktree\`) and \`help\`. \`run\` may use \`{{folder}}\`, \`{{project}}\`, \`{{vault}}\` and \`{{file}}\`. |
| \`terminal\` | How to open a terminal window. Empty means automatic. \`{{script}}\` is the file to run. |
| \`worktreePath\` | Where a new worktree is created. May use \`{{project}}\`, \`{{projectName}}\` and \`{{branch}}\`. |
| \`walkthrough\` | The command behind “Walk me through my setup”. \`{{prompt}}\` is the request sent to the AI. |`;

/** The whole config note: instructions for an AI, a plain summary, a reference, then the settings. */
export function renderConfigNote(settings: AudienceSettings, yaml: string): string {
  return `---
audience: both
---
# Audience config

> [!info] This note is the live configuration for the Audience plugin
> Change the settings block at the bottom, or use Settings → Audience. Both edit the same thing.
> The plugin rewrites everything above the settings block, so only edit the block.

## If you are an AI agent reading this

You are helping the owner of this vault understand and change how the Audience plugin is set up.

1. Start by telling them, in short plain sentences, what is set up right now. Use the section below.
2. Ask what they want to change before changing anything.
3. To make a change, edit only the YAML block under “Settings”. Keep the keys and the structure.
4. Tell them this: any command, terminal line or project link you add or change **will not run until they approve it inside Obsidian**. That approval is theirs alone; you cannot give it.
5. Never put passwords, keys or other secrets in this note.
6. Explain any technical word the first time you use it.

## What is set up right now

${describeSetup(settings)}

## What each setting means

${REFERENCE}

${SETTINGS_HEADING}

\`\`\`yaml
${yaml.trimEnd()}
\`\`\`
`;
}
