// Which files Obsidian leaves out of view, and what kind each one is.
// No Obsidian imports here, so this file can be tested on its own.

export type Kind = "note" | "script" | "data" | "database" | "document" | "archive" | "media" | "other";

/** The kinds a user can choose to flag even when Obsidian is able to show them. */
export const FLAGGABLE_KINDS: readonly Kind[] = ["script", "data", "database", "document", "archive", "media"];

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

/** Flag anything Obsidian cannot show, plus any kind the user asked to be told about. */
export function shouldFlag(file: { kind: Kind; openable: boolean }, alsoFlag: readonly Kind[]): boolean {
  if (!file.openable) return true;
  if (file.kind === "note") return false;
  return alsoFlag.includes(file.kind);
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
export function matchMarkers(namesInFolder: ReadonlySet<string>, markers: readonly Marker[]): string[] {
  return markers
    .filter((marker) => marker.files.length > 0 && marker.files.every((file) => namesInFolder.has(file.toLowerCase())))
    .map((marker) => marker.label);
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
