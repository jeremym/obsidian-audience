// Which files Obsidian leaves out of view, and what kind each one is.
// No Obsidian imports here, so this file can be tested on its own.

export type Kind = "note" | "script" | "data" | "database" | "document" | "archive" | "media" | "other";

/** The kinds that have an on/off switch in the settings. */
export const FLAGGABLE_KINDS: readonly Kind[] = ["script", "data", "database", "document", "archive", "media"];

/** Switched off until the user asks for them: notes usually have many attachments. */
export const DEFAULT_OFF_KINDS: readonly Kind[] = ["media"];

const EXTENSIONS: Record<Exclude<Kind, "other">, readonly string[]> = {
  note: ["md", "canvas", "base"],
  script: [
    "py", "sh", "bash", "zsh", "fish", "command", "js", "mjs", "cjs", "ts", "tsx", "jsx", "rb", "pl", "php", "lua",
    "r", "go", "rs", "java", "kt", "swift", "c", "h", "cpp", "cs", "ps1", "bat", "cmd", "applescript", "sql", "ipynb",
  ],
  data: ["json", "jsonl", "yaml", "yml", "toml", "csv", "tsv", "xml", "ini", "conf", "cfg", "plist", "env", "lock"],
  database: ["db", "sqlite", "sqlite3", "duckdb", "mdb"],
  document: [
    "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "odp", "rtf", "pages", "numbers", "epub",
    "txt", "log", "html", "htm",
  ],
  archive: ["zip", "tar", "gz", "tgz", "bz2", "xz", "7z", "rar", "dmg"],
  media: [
    "png", "jpg", "jpeg", "gif", "svg", "webp", "avif", "bmp", "heic", "mp3", "wav", "m4a", "ogg", "flac", "mp4",
    "mov", "mkv", "webm",
  ],
};

const KIND_BY_EXTENSION = new Map<string, Kind>();
for (const [kind, extensions] of Object.entries(EXTENSIONS) as [Kind, readonly string[]][]) {
  for (const extension of extensions) KIND_BY_EXTENSION.set(extension, kind);
}

const OTHER_TEXT = ["css", "scss", "tex", "srt", "vtt", "rst", "adoc", "svg", "md"];
const TEXT_KINDS: readonly Kind[] = ["script", "data"];
const TEXT_DOCUMENTS = ["txt", "log", "html", "htm"];

/** Above this size a file opens in its own app instead of the built-in preview. */
export const PREVIEW_LIMIT_BYTES = 512 * 1024;

export const KIND_LABEL: Record<Kind, { one: string; many: string }> = {
  note: { one: "hidden note", many: "hidden notes" },
  script: { one: "script", many: "scripts" },
  data: { one: "data file", many: "data files" },
  database: { one: "database", many: "databases" },
  document: { one: "document", many: "documents" },
  archive: { one: "archive", many: "archives" },
  media: { one: "media file", many: "media files" },
  other: { one: "other file", many: "other files" },
};

export interface ExtraFile {
  /** Vault path, for example "Garden Site/bin/build.py". */
  path: string;
  name: string;
  /** Vault path of the folder holding it. "" is the vault root. */
  folder: string;
  kind: Kind;
  /** True when Obsidian can display the file itself. */
  openable: boolean;
  size: number;
  mtime: number;
}

export interface FolderSummary {
  /** Flagged files in this folder and every folder below it. */
  total: number;
  byKind: Partial<Record<Kind, number>>;
}

export interface Marker {
  label: string;
  /** Every one of these must be present in a folder for the label to apply. */
  files: string[];
  /** Plain-language explanation of what the label means. */
  help: string;
}

/** Lower-case extension without the dot. "" for names with none, including dotfiles such as ".env". */
export function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
}

export function kindOf(name: string): Kind {
  return KIND_BY_EXTENSION.get(extensionOf(name)) ?? "other";
}

export function baseName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

export function parentOf(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash === -1 ? "" : path.slice(0, slash);
}

/** A folder and each folder above it, ending with "" for the vault root. */
export function ancestorsOf(folder: string): string[] {
  const result: string[] = [];
  let current = folder;
  while (current !== "") {
    result.push(current);
    current = parentOf(current);
  }
  result.push("");
  return result;
}

/** True when a folder is the given folder or sits somewhere inside it. "" is the vault root and holds everything. */
export function isInside(folder: string, within: string): boolean {
  return within === "" || folder === within || folder.startsWith(`${within}/`);
}

export function hasDotSegment(path: string): boolean {
  return path.split("/").some((segment) => segment.startsWith("."));
}

/** An ignore entry is a file or folder name, or "*.ext" for every file with that extension. */
export function isIgnored(name: string, ignore: readonly string[]): boolean {
  const lower = name.toLowerCase();
  return ignore.some((entry) => {
    const wanted = entry.trim().toLowerCase();
    if (!wanted) return false;
    return wanted.startsWith("*.") ? lower.endsWith(wanted.slice(1)) : lower === wanted;
  });
}

/**
 * Whether a file that is not on the ignore list gets flagged.
 * Anything Obsidian cannot show is flagged. So is every script, document and so on,
 * because a kind is switched off by putting its extensions on the ignore list.
 */
export function shouldFlag(file: { kind: Kind; openable: boolean }): boolean {
  if (!file.openable) return true;
  return file.kind !== "note" && file.kind !== "other";
}

// --- Kinds and the ignore list ---------------------------------------------
// There is one list that decides what is skipped: the ignore list. The switch for
// a kind of file is a shortcut that adds or removes that kind's extensions in it.

/** The ignore entries that switch a kind off, for example "*.py". */
export function kindPatterns(kind: Kind): string[] {
  return kind === "other" ? [] : EXTENSIONS[kind].map((extension) => `*.${extension}`);
}

function normalised(entry: string): string {
  return entry.trim().toLowerCase();
}

export interface KindState {
  /** "on": none of its extensions are ignored. "off": all are. "partial": some are. */
  state: "on" | "off" | "partial";
  /** Which of the kind's extensions are on the ignore list. */
  ignored: string[];
}

export function kindState(kind: Kind, ignore: readonly string[]): KindState {
  const present = new Set(ignore.map(normalised));
  const patterns = kindPatterns(kind);
  const ignored = patterns.filter((pattern) => present.has(pattern));
  const state = ignored.length === 0 ? "on" : ignored.length === patterns.length ? "off" : "partial";
  return { state, ignored };
}

/** Switches a kind on or off by editing the ignore list. Entries the user typed themselves are left alone. */
export function setKindFlagged(ignore: readonly string[], kind: Kind, on: boolean): string[] {
  const patterns = kindPatterns(kind);
  if (on) {
    const remove = new Set(patterns);
    return ignore.filter((entry) => !remove.has(normalised(entry)));
  }
  const present = new Set(ignore.map(normalised));
  return [...ignore, ...patterns.filter((pattern) => !present.has(pattern))];
}

/**
 * The ignore list as text for editing: one entry per line, except that the extensions
 * of a kind that is switched off share one line, so the list stays short enough to read.
 */
export function formatIgnore(ignore: readonly string[]): string {
  const off = FLAGGABLE_KINDS.filter((kind) => kindState(kind, ignore).state === "off");
  const grouped = new Set(off.flatMap(kindPatterns));
  const single = ignore.filter((entry) => !grouped.has(normalised(entry)));
  return [...single, ...off.map((kind) => kindPatterns(kind).join(", "))].join("\n");
}

/** Reads the text back: entries are separated by new lines or commas. Repeats are dropped. */
export function parseIgnore(text: string): string[] {
  const seen = new Set<string>();
  const entries: string[] = [];
  for (const piece of text.split(/[\n,]/)) {
    const entry = piece.trim();
    if (!entry || seen.has(normalised(entry))) continue;
    seen.add(normalised(entry));
    entries.push(entry);
  }
  return entries;
}

/** A few of a kind's extensions, for explaining what a switch covers: ".py, .sh, .js and 29 more". */
export function sampleExtensions(kind: Kind, count = 5): string {
  const all = kind === "other" ? [] : EXTENSIONS[kind];
  const shown = all.slice(0, count).map((extension) => `.${extension}`);
  const rest = all.length - shown.length;
  return rest > 0 ? `${shown.join(", ")} and ${rest} more` : shown.join(", ");
}

/** True when the file is worth showing as plain text inside Obsidian. */
export function isTextLike(name: string): boolean {
  const extension = extensionOf(name);
  if (extension === "") return true;
  return TEXT_KINDS.includes(kindOf(name)) || TEXT_DOCUMENTS.includes(extension) || OTHER_TEXT.includes(extension);
}

/** Counts for every folder, where each folder includes everything beneath it. */
export function summarise(files: readonly ExtraFile[]): Map<string, FolderSummary> {
  const summaries = new Map<string, FolderSummary>();
  for (const file of files) {
    for (const folder of ancestorsOf(file.folder)) {
      const summary = summaries.get(folder) ?? { total: 0, byKind: {} };
      summary.total += 1;
      summary.byKind[file.kind] = (summary.byKind[file.kind] ?? 0) + 1;
      summaries.set(folder, summary);
    }
  }
  return summaries;
}

/** "2 scripts, 1 document" */
export function describeKinds(byKind: Partial<Record<Kind, number>>): string {
  return (Object.entries(byKind) as [Kind, number][])
    .sort((a, b) => b[1] - a[1])
    .map(([kind, count]) => `${count} ${count === 1 ? KIND_LABEL[kind].one : KIND_LABEL[kind].many}`)
    .join(", ");
}

/** Labels of the markers whose files are all present. Names are compared ignoring case. */
export function matchMarkers(
  namesInFolder: ReadonlySet<string>,
  markers: readonly Pick<Marker, "label" | "files">[],
): string[] {
  return markers
    .filter((marker) => marker.files.length > 0 && marker.files.every((file) => namesInFolder.has(file.toLowerCase())))
    .map((marker) => marker.label);
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
