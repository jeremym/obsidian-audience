import { TFile, type App } from "obsidian";
import type { AudienceSettings } from "./config.ts";
import {
  baseName,
  extensionOf,
  hasDotSegment,
  isIgnored,
  kindOf,
  matchMarkers,
  shouldFlag,
  summarise,
  type ExtraFile,
  type FolderSummary,
} from "./files.ts";

/** What Obsidian shows without any plugin. Used only if its own list of file types cannot be read. */
const NATIVE_EXTENSIONS = new Set([
  "md", "canvas", "base", "pdf", "avif", "bmp", "gif", "jpeg", "jpg", "png", "svg", "webp", "flac", "m4a", "mp3",
  "ogg", "wav", "webm", "3gp", "mkv", "mov", "mp4", "ogv",
]);

interface ViewRegistry {
  typeByExtension?: Record<string, string>;
}

/** Walks the vault on disk, including files and folders Obsidian leaves out of its file list. */
export class Scanner {
  files: ExtraFile[] = [];
  summaries = new Map<string, FolderSummary>();
  /** Marker labels by folder. "" is the vault root. */
  markers = new Map<string, string[]>();

  private running: Promise<void> | null = null;
  private queued = false;

  constructor(
    private readonly app: App,
    private readonly getSettings: () => AudienceSettings,
    private readonly onDone: () => void,
  ) {}

  /** Starts a scan. A request made while one is running is folded into a single follow-up scan. */
  scan(): Promise<void> {
    if (this.running) {
      this.queued = true;
      return this.running;
    }
    this.running = this.run()
      .catch((error: unknown) => console.error("Audience: scan failed", error))
      .finally(() => {
        this.running = null;
        this.onDone();
        if (this.queued) {
          this.queued = false;
          void this.scan();
        }
      });
    return this.running;
  }

  filesUnder(folder: string): ExtraFile[] {
    if (folder === "") return this.files;
    return this.files.filter((file) => file.folder === folder || file.folder.startsWith(`${folder}/`));
  }

  private async run(): Promise<void> {
    const settings = this.getSettings();
    const { adapter, configDir } = this.app.vault;
    const ignore = [...settings.ignore, configDir];
    const files: ExtraFile[] = [];
    const markers = new Map<string, string[]>();

    const walk = async (folder: string): Promise<void> => {
      let listing: { files: string[]; folders: string[] };
      try {
        listing = await adapter.list(folder === "" ? "/" : folder);
      } catch {
        return;
      }

      const names = new Set<string>();
      const subfolders: string[] = [];
      for (const path of listing.folders) {
        const name = baseName(path);
        names.add(name.toLowerCase());
        if (!isIgnored(name, ignore)) subfolders.push(path);
      }

      for (const path of listing.files) {
        const name = baseName(path);
        names.add(name.toLowerCase());
        if (isIgnored(name, ignore)) continue;

        const kind = kindOf(name);
        const openable = !hasDotSegment(path) && this.canShow(extensionOf(name));
        if (!shouldFlag({ kind, openable }, settings.alsoFlag)) continue;

        const stat = await this.stat(path);
        files.push({ path, name, folder, kind, openable, size: stat.size, mtime: stat.mtime });
      }

      const labels = matchMarkers(names, settings.markers);
      if (labels.length > 0) markers.set(folder, labels);
      await Promise.all(subfolders.map(walk));
    };

    await walk("");
    files.sort((a, b) => a.path.localeCompare(b.path));
    this.files = files;
    this.summaries = summarise(files);
    this.markers = markers;
  }

  private canShow(extension: string): boolean {
    const registry = (this.app as unknown as { viewRegistry?: ViewRegistry }).viewRegistry;
    const known = registry?.typeByExtension;
    return known ? extension in known : NATIVE_EXTENSIONS.has(extension);
  }

  private async stat(path: string): Promise<{ size: number; mtime: number }> {
    const indexed = this.app.vault.getAbstractFileByPath(path);
    if (indexed instanceof TFile) return indexed.stat;
    try {
      const stat = await this.app.vault.adapter.stat(path);
      if (stat) return { size: stat.size, mtime: stat.mtime };
    } catch {
      // Fall through: a file that vanished mid-scan is listed with no details.
    }
    return { size: 0, mtime: 0 };
  }
}
