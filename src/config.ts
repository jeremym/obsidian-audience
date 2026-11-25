// The settings, their defaults, and the config note that holds them.
// No Obsidian imports here, so this file can be tested on its own.

import { AUDIENCES, type Audience, type FolderRule } from "./audience.ts";
import { FLAGGABLE_KINDS, KIND_LABEL, type Kind, type Marker } from "./files.ts";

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
  alsoFlag: Kind[];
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

export function defaultSettings(): AudienceSettings {
  return {
    property: DEFAULT_PROPERTY,
    rules: [{ folder: "for-the-human", scope: "name", audience: "human" }],
    alsoFlag: ["document"],
    ignore: [".git", ".trash", ".DS_Store", "node_modules", "__pycache__", ".venv", "venv", "*.pyc"],
    markers: [
      { label: "OKF bundle", files: ["index.md", "log.md"] },
      { label: "Agent playbook", files: ["agent-playbook.md"] },
    ],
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
  return label ? { label, files } : null;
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

function toKind(item: unknown): Kind | null {
  const kind = text(item).trim().toLowerCase() as Kind;
  return FLAGGABLE_KINDS.includes(kind) ? kind : null;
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
    alsoFlag: has("alsoFlag") ? [...new Set(listOf(raw.alsoFlag, toKind))] : defaults.alsoFlag,
    ignore: has("ignore") ? listOf(raw.ignore, (entry) => text(entry).trim() || null) : defaults.ignore,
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
  const flagged = settings.alsoFlag.map((kind) => KIND_LABEL[kind].many);
  const markers = settings.markers.map(
    (marker) => `**${marker.label}**: a folder that contains ${marker.files.map(code).join(" and ")}.`,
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
    "**Files that get a “!” badge:** anything Obsidian cannot show" +
      (flagged.length > 0 ? `, plus ${flagged.join(", ")}.` : "."),
    `Ignored names: ${settings.ignore.map(code).join(", ") || "none"}.`,
    "",
    `**Folder markers (${markers.length}):**`,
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
| \`alsoFlag\` | Kinds of file to flag even though Obsidian can show them. Allowed: \`script\`, \`data\`, \`database\`, \`document\`, \`archive\`, \`media\`. Files Obsidian cannot show are always flagged. |
| \`ignore\` | File and folder names to skip entirely. \`*.ext\` skips every file with that extension. |
| \`markers\` | Labels for folders. Each has a \`label\` and a list of \`files\`; a folder containing all of them gets the label. |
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
